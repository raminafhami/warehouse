import { ObjectId } from "mongodb";
import { catalogStore } from "../catalog/store.js";
import { lookup } from "../catalog/records.js";
import { nextCode } from "../handover/requests.js";
import { fields, objectId, text } from "../identity/validation.js";
import {
  amountText,
  commandAmount,
  decimal,
  minor,
} from "../inventory/amounts.js";
import { publicRow } from "../imei/store.js";
import {
  conflict,
  lockUnit,
  missing,
  requireConfirmed,
  scanCode,
  unitForBasket,
  updateBasket,
} from "./workflow.js";

/** @typedef {import("./store.js").Store} Store */
/** @typedef {import("./store.js").Basket} Basket */
/** @typedef {import("./store.js").Part} Part */
/** @typedef {import("./store.js").LabelDraft} LabelDraft */
/** @typedef {import("./store.js").Need} Need */
/** @typedef {import("../inventory/store.js").Custody} Custody */
/** @typedef {import("mongodb").ClientSession} Session */

const zero = decimal(0n);

/** @param {Part} row */
export function publicPart(row) {
  return {
    ...publicRow(row),
    quantity: amountText(minor(row.quantity.toString())),
  };
}

/** @param {LabelDraft} row */
export function publicDraft(row) {
  const { id, code, skuId, skuCode, quantity } = publicRow(row);
  return {
    id,
    code,
    skuId,
    skuCode,
    quantity: amountText(minor(quantity.toString())),
    printed: Boolean(row.printedAt),
  };
}

/** @param {Store} store @param {Basket} basket @param {Session} session */
export async function planPartLabels(store, basket, session) {
  const unit = await unitForBasket(store, basket, session);
  const basketId = String(basket._id);
  const parts = await store.parts
    .find({ basketId, state: { $in: ["allocated", "printed"] } }, { session })
    .toArray();
  const existing = await store.labelDrafts
    .find({ basketId, pairId: unit.pairId }, { session })
    .sort({ _id: 1 })
    .toArray();
  const catalog = catalogStore(store.imei.database);
  /** @type {{need:Need,quantity:bigint,typeCode:string}[]} */
  const pending = [];
  const piece = minor("1");

  for (const need of basket.needs) {
    const reserved = [...parts, ...existing].filter(
      (label) => label.skuId === need.skuId,
    );
    const remaining = reserved.reduce(
      (sum, label) => sum - minor(label.quantity.toString()),
      minor(need.quantity),
    );
    if (remaining <= 0n) continue;
    const measure = await lookup(catalog, "units", need.unitId, session);
    const sku = await lookup(catalog, "skus", need.skuId, session);
    if (!measure || !sku) throw missing();
    const type = await lookup(
      catalog,
      "partTypes",
      String(sku.data.partTypeId),
      session,
    );
    const typeCode =
      (type?.code ?? need.skuCode)
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 20) || "PRT";
    const discrete =
      Number(measure.data.scale) === 0 && String(measure.data.step) === "1";
    const count = discrete ? remaining / piece : 1n;
    if (count + BigInt(pending.length) + BigInt(existing.length) > 2000n)
      throw conflict(
        "تعداد برچسب‌های این سبد بیش از حد قابل چاپ در یک نوبت است.",
      );
    for (let index = 0n; index < count; index += 1n)
      pending.push({ need, quantity: discrete ? piece : remaining, typeCode });
  }

  if (!pending.length) return { parts, labels: existing };
  const counter = await store.counters.findOneAndUpdate(
    { _id: "basket-part" },
    { $inc: { value: pending.length } },
    { session, returnDocument: "after" },
  );
  if (!counter) throw new Error("Basket label sequence is unavailable.");
  const first = counter.value - pending.length + 1;
  /** @type {LabelDraft[]} */
  const added = pending.map(({ need, quantity, typeCode }, index) => ({
    _id: new ObjectId(),
    code:
      unit.numbers[0] +
      "-" +
      typeCode +
      "-" +
      String(first + index).padStart(2, "0"),
    basketId,
    pairId: unit.pairId,
    skuId: need.skuId,
    skuCode: need.skuCode,
    quantity: decimal(quantity),
  }));
  await store.labelDrafts.insertMany(added, { session });
  return { parts, labels: [...existing, ...added] };
}

/** @param {Store} store @param {Basket} basket @param {unknown} input @param {Session} session */
export async function printPartLabels(store, basket, input, session) {
  const unit = await unitForBasket(store, basket, session);
  requireConfirmed(basket, unit);
  const body = fields(input);
  const skuId =
    body.skuId === undefined ? undefined : objectId(body.skuId).toHexString();
  const labelId =
    body.labelId === undefined
      ? undefined
      : objectId(body.labelId).toHexString();
  if (skuId && !basket.needs.some((need) => need.skuId === skuId))
    throw conflict("این قطعه در BOM گوشی تعریف نشده است.");

  await lockUnit(store, unit, session);
  const { parts, labels } = await planPartLabels(store, basket, session);
  const matching = [
    ...parts.filter((part) => part.state === "printed"),
    ...labels,
  ].filter(
    (label) =>
      (!skuId || label.skuId === skuId) &&
      (!labelId || String(label._id) === labelId),
  );
  const selected = skuId ? matching.slice(0, 1) : matching;
  if (!selected.length)
    throw conflict("برچسب قابل چاپ برای این قطعه وجود ندارد.");
  const printable = selected.filter((label) => !label.printedAt);
  const printedAt = new Date();
  if (printable.length) {
    await store.labelDrafts.updateMany(
      { _id: { $in: printable.map((label) => label._id) } },
      { $set: { printedAt } },
      { session },
    );
  }
  const next = await updateBasket(store, basket, {}, session);
  return {
    basket: publicRow(next),
    labels: selected.map((label) =>
      "cartonId" in label
        ? publicPart(label)
        : publicDraft({ ...label, printedAt }),
    ),
  };
}

/** @param {Store} store @param {Basket} basket @param {Record<string,unknown>} filter @param {Session} [session] */
export function matchingStock(store, basket, filter, session) {
  return store.custody.aggregate(
    /** @type {import("mongodb").Document[]} */ ([
      {
        $match: {
          lineId: basket.lineId,
          skuId: { $in: basket.needs.map((need) => need.skuId) },
          line: { $gt: zero },
          ...filter,
        },
      },
      { $set: { requestKey: { $toObjectId: "$requestId" } } },
      {
        $lookup: {
          from: store.requests.collectionName,
          localField: "requestKey",
          foreignField: "_id",
          as: "request",
        },
      },
      { $match: { "request.modelId": basket.modelId } },
      { $project: { request: 0, requestKey: 0 } },
      { $sort: { cartonCode: 1, _id: 1 } },
      { $limit: 100 },
    ]),
    { session },
  );
}

/** @param {Store} store @param {Basket} basket @param {unknown} input @param {Session} session */
export async function createPartLabel(store, basket, input, session) {
  const body = fields(input);
  const unit = await unitForBasket(store, basket, session);
  requireConfirmed(basket, unit);
  const skuId = objectId(body.skuId).toHexString();
  const need = basket.needs.find((row) => row.skuId === skuId);
  if (!need) throw conflict("این قطعه در BOM گوشی تعریف نشده است.");
  const unitOfMeasure = await lookup(
    catalogStore(store.imei.database),
    "units",
    need.unitId,
    session,
  );
  if (!unitOfMeasure) throw missing();
  const quantity = commandAmount(body.quantity, {
    scale: Number(unitOfMeasure.data.scale),
    step: String(unitOfMeasure.data.step),
  });
  if (quantity <= 0n) throw conflict("مقدار برچسب باید مثبت باشد.");
  const basketId = String(basket._id);
  const active = await store.parts
    .find(
      { basketId, skuId, state: { $in: ["allocated", "printed"] } },
      { session },
    )
    .toArray();
  const drafts = await store.labelDrafts
    .find(
      { basketId, skuId, pairId: unit.pairId, printedAt: { $exists: true } },
      { session },
    )
    .toArray();
  if (
    [...active, ...drafts].reduce(
      (sum, row) => sum + minor(row.quantity.toString()),
      quantity,
    ) > minor(need.quantity)
  )
    throw conflict("مقدار برچسب از نیاز باقیماندهٔ BOM بیشتر است.");
  const source = /** @type {Custody|null} */ (
    await matchingStock(
      store,
      basket,
      { _id: objectId(body.custodyId), skuId },
      session,
    ).next()
  );
  if (!source || minor(source.line.toString()) < quantity)
    throw conflict(
      "برای این قطعه و مدل، موجودی قابل تخصیص در کارتن خط کافی نیست.",
    );
  await lockUnit(store, unit, session);
  /** @type {Part} */
  const part = {
    _id: new ObjectId(),
    code: await nextCode(store, "basket-part", "PRT", session),
    basketId,
    unitId: basket.unitId,
    modelId: basket.modelId,
    bomVersionId: basket.bomVersionId,
    skuId,
    skuCode: need.skuCode,
    stationCode: need.stationCode,
    custodyId: String(source._id),
    cartonId: source.cartonId,
    cartonCode: source.cartonCode,
    warehouseId: source.warehouseId,
    lineId: basket.lineId,
    scope: basket.scope,
    quantity: decimal(quantity),
    state: "printed",
    printedAt: new Date(),
  };
  await store.parts.insertOne(part, { session });
  await store.labelDrafts.deleteMany(
    { basketId, skuId, pairId: unit.pairId, printedAt: { $exists: false } },
    { session },
  );
  const next = await updateBasket(store, basket, {}, session);
  return { basket: publicRow(next), part: publicPart(part) };
}

/** @param {Store} store @param {Basket} basket @param {Part} part @param {boolean} returning @param {string} actorId @param {string} reason @param {Session} session */
async function movePart(
  store,
  basket,
  part,
  returning,
  actorId,
  reason,
  session,
) {
  const amount = minor(part.quantity.toString());
  const source = await store.custody.findOne(
    {
      _id: objectId(part.custodyId),
      cartonId: part.cartonId,
      lineId: basket.lineId,
      skuId: part.skuId,
    },
    { session },
  );
  if (!source) throw missing();
  const line = minor(source.line.toString());
  const inBasket = minor(source.basket?.toString() ?? "0");
  if (returning ? inBasket < amount : line < amount)
    throw conflict("ماندهٔ این کارتن برای گردش قطعه کافی نیست.");
  const delta = returning ? -amount : amount;
  await store.custody.updateOne(
    { _id: source._id },
    {
      $set: { line: decimal(line - delta), basket: decimal(inBasket + delta) },
    },
    { session },
  );
  const documentId = new ObjectId().toHexString();
  await store.ledger.insertOne(
    {
      _id: documentId,
      documentType: returning ? "basket.part.return" : "basket.part.allocate",
      documentId,
      skuId: part.skuId,
      cartonId: part.cartonId,
      warehouseId: part.warehouseId,
      scope: part.scope,
      fromScope: source.warehouseScope,
      lineId: part.lineId,
      basketId: part.basketId,
      partId: String(part._id),
      from: returning ? "basket" : "line",
      to: returning ? "line" : "basket",
      quantity: part.quantity,
      actorId,
      at: new Date(),
      ...(reason ? { reason } : {}),
    },
    { session },
  );
}

/** @param {Store} store @param {Basket} basket @param {unknown} input @param {string} actorId @param {Session} session */
export async function scanPart(store, basket, input, actorId, session) {
  const body = fields(input);
  const unit = await unitForBasket(store, basket, session);
  requireConfirmed(basket, unit);
  const skuId = objectId(body.skuId).toHexString();
  if (!basket.needs.some((need) => need.skuId === skuId))
    throw conflict("ردیف قطعه در سبد نامعتبر است.");
  const code = scanCode(text(body.code, 80));
  let part = await store.parts.findOne({ code }, { session });
  if (!part) {
    const draft = await store.labelDrafts.findOne({ code }, { session });
    if (!draft) {
      const imei = /^([0-9]{15})-/.exec(code)?.[1];
      if (imei && !unit.numbers.includes(imei))
        throw conflict("برچسب به سبد گوشی دیگری تعلق دارد.");
      if (imei)
        throw conflict("برچسب برای این ردیف چاپ نشده یا نوع قطعه اشتباه است.");
      throw missing();
    }
    if (draft.basketId !== String(basket._id))
      throw conflict("برچسب به سبد گوشی دیگری تعلق دارد.");
    if (draft.pairId !== unit.pairId)
      throw conflict("برچسب برای IMEI فعلی این گوشی معتبر نیست.");
    if (draft.skuId !== skuId)
      throw conflict("برچسب با مدل یا ردیف BOM این گوشی سازگار نیست.");
    if (!draft.printedAt) throw conflict("ابتدا برچسب قطعه را چاپ کنید.");
    if (
      body.labelId !== undefined &&
      String(draft._id) !== objectId(body.labelId).toHexString()
    )
      throw conflict("برچسب متعلق به ردیف انتخاب‌شده نیست.");
    if (!body.custodyId)
      throw conflict("ابتدا کارتن مبدأ قطعه را انتخاب کنید.");
    const source = /** @type {Custody|null} */ (
      await matchingStock(
        store,
        basket,
        { _id: objectId(body.custodyId), skuId },
        session,
      ).next()
    );
    if (!source)
      throw conflict(
        "کارتن انتخاب‌شده برای این قطعه و مدل موجودی قابل برداشت ندارد.",
      );
    const available = minor(source.line.toString());
    const planned = minor(draft.quantity.toString());
    const need = basket.needs.find((row) => row.skuId === skuId);
    if (!need) throw missing();
    const measure = await lookup(
      catalogStore(store.imei.database),
      "units",
      need.unitId,
      session,
    );
    if (!measure) throw missing();
    const step = minor(String(measure.data.step));
    const quantity =
      ((available < planned ? available : planned) / step) * step;
    if (quantity <= 0n)
      throw conflict("ماندهٔ کارتن از کوچک‌ترین مقدار قابل برداشت کمتر است.");
    const active = await store.parts
      .find(
        {
          basketId: draft.basketId,
          skuId,
          state: { $in: ["allocated", "printed"] },
        },
        { session },
      )
      .toArray();
    if (
      active.reduce(
        (sum, row) => sum + minor(row.quantity.toString()),
        quantity,
      ) > minor(need.quantity)
    )
      throw conflict("مقدار اسکن از نیاز باقیماندهٔ BOM بیشتر است.");
    part = {
      _id: draft._id,
      code: draft.code,
      basketId: draft.basketId,
      unitId: basket.unitId,
      modelId: basket.modelId,
      bomVersionId: basket.bomVersionId,
      skuId,
      skuCode: need.skuCode,
      stationCode: need.stationCode,
      custodyId: String(source._id),
      cartonId: source.cartonId,
      cartonCode: source.cartonCode,
      warehouseId: source.warehouseId,
      lineId: basket.lineId,
      scope: basket.scope,
      quantity: decimal(quantity),
      state: "printed",
      printedAt: draft.printedAt,
    };
    await store.parts.insertOne(part, { session });
    await store.labelDrafts.deleteOne({ _id: draft._id }, { session });
  }
  if (part.basketId !== String(basket._id))
    throw conflict("برچسب به سبد گوشی دیگری تعلق دارد.");
  if (
    part.skuId !== skuId ||
    part.modelId !== basket.modelId ||
    part.bomVersionId !== basket.bomVersionId
  )
    throw conflict("برچسب با مدل یا ردیف BOM این گوشی سازگار نیست.");
  if (part.state !== "printed")
    throw conflict("این برچسب قبلاً اسکن شده یا از اعتبار افتاده است.");
  if (
    body.labelId !== undefined &&
    String(part._id) !== objectId(body.labelId).toHexString()
  )
    throw conflict("برچسب متعلق به ردیف انتخاب‌شده نیست.");
  const picked = await store.parts
    .find({ basketId: part.basketId, skuId, state: "allocated" }, { session })
    .toArray();
  const need = basket.needs.find((row) => row.skuId === skuId);
  if (
    !need ||
    picked.reduce(
      (sum, row) => sum + minor(row.quantity.toString()),
      minor(part.quantity.toString()),
    ) > minor(need.quantity)
  )
    throw conflict("مقدار اسکن از نیاز باقیماندهٔ BOM بیشتر است.");
  await lockUnit(store, unit, session);
  await movePart(store, basket, part, false, actorId, "", session);
  const updated = await store.parts.findOneAndUpdate(
    { _id: part._id, state: "printed" },
    { $set: { state: "allocated", scannedAt: new Date() } },
    { session, returnDocument: "after" },
  );
  if (!updated) throw conflict("این برچسب قبلاً اسکن شده است.");
  await planPartLabels(store, basket, session);
  const next = await updateBasket(store, basket, {}, session);
  const source = await store.custody.findOne(
    { _id: objectId(part.custodyId) },
    { session },
  );
  return {
    basket: publicRow(next),
    part: publicPart(updated),
    remaining: source?.line.toString(),
  };
}

/** @param {Store} store @param {Basket} basket @param {unknown} id @param {unknown} input @param {string} actorId @param {Session} session */
export async function removePart(store, basket, id, input, actorId, session) {
  const part = await store.parts.findOne(
    { _id: objectId(id), basketId: String(basket._id) },
    { session },
  );
  if (!part) throw missing();
  if (part.state !== "printed" && part.state !== "allocated")
    throw conflict("این برچسب پیش‌تر بسته شده است.");
  const reason = text(fields(input).reason, 500);
  const returning = part.state === "allocated";
  if (returning)
    await movePart(store, basket, part, true, actorId, reason, session);
  const updated = await store.parts.findOneAndUpdate(
    { _id: part._id, state: part.state },
    {
      $set: {
        state: returning ? "returned" : "void",
        reason,
        closedAt: new Date(),
      },
    },
    { session, returnDocument: "after" },
  );
  if (!updated) throw conflict("وضعیت قطعه تغییر کرده است.");
  const next = await updateBasket(store, basket, {}, session);
  return { basket: publicRow(next), part: publicPart(updated) };
}
