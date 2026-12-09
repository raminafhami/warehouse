import express from "express";
import { ObjectId } from "mongodb";
import bwip from "@bwip-js/node";
import { catalogStore } from "../catalog/store.js";
import { ApiError } from "../http-error.js";
import { appendAudit } from "../identity/audit.js";
import { transactionCommands } from "../identity/commands.js";
import { hasPermission, requirePermission } from "../identity/permissions.js";
import {
  badInput,
  fields,
  objectId,
  pageInput,
} from "../identity/validation.js";
import { amountText, minor } from "../inventory/amounts.js";
import { filterSearch, scopeQuery } from "../inventory/queries.js";
import { publicCustody } from "../handover/store.js";
import { publicRow } from "../imei/store.js";
import { normalizeImei } from "../imei/imports.js";
import { lineOptions } from "../insights/report.js";
import { basketStore } from "./store.js";
import {
  createPartLabel,
  matchingStock,
  planPartLabels,
  printPartLabels,
  publicDraft,
  publicPart,
  removePart,
  scanPart,
} from "./parts.js";
import {
  advance,
  assertVersion,
  confirmImei,
  conflict,
  missing,
  prepareBasket,
  printImei,
  unitForBasket,
} from "./workflow.js";

/** @typedef {Awaited<ReturnType<typeof import("../identity/sessions.js").identify>>} Actor */
/** @typedef {ReturnType<typeof import("../identity/store.js").identityStore>} Identity */
/** @typedef {import("express").Request} Request */
/** @typedef {import("express").Response} Response */
/** @typedef {import("mongodb").ClientSession} Session */
/** @typedef {import("./store.js").Basket} Basket */
/** @typedef {import("./store.js").BasketStatus} BasketStatus */
/** @typedef {{actor:import("../identity/store.js").User|null,module:string,action:string,correlationId:string}} AuditContext */

const states = /** @type {const} */ ([
  "preparing",
  "ready",
  "handed_over",
  "received",
  "cancelled",
]);
const printStates = /** @type {BasketStatus[]} */ ([
  "preparing",
  "ready",
  "handed_over",
  "received",
]);

/** @param {Response} response @param {unknown} output */
function reply(response, output) {
  response.json({ statusCode: 200, message: "موفق", result: output });
}
/** @param {Actor} actor @param {string} permission */
function hasAction(actor, permission) {
  if (!actor.grant.permissions.includes(permission))
    throw new ApiError(403, "FORBIDDEN", "دسترسی به این بخش مجاز نیست.");
}
/** @param {Actor} actor @param {Basket} basket */
function requireView(actor, basket) {
  if (
    (basket.status === "handed_over" || basket.status === "received") &&
    hasPermission(actor.grant, "assembly:approve", basket.scope)
  )
    return;
  requirePermission(actor.grant, "basket:view", basket.scope);
}
/** @param {Response} response @param {string} value */
async function barcode(response, value) {
  const png = await bwip.toBuffer({
    bcid: "code128",
    text: value,
    scale: 3,
    height: 12,
    includetext: false,
  });
  response
    .type("png")
    .set("Cache-Control", "private, no-store")
    .set("X-Content-Type-Options", "nosniff")
    .send(png);
}

/** @param {Identity} identity @param {(request:Request,response:Response)=>Promise<Actor>} authenticate @param {(response:Response,module:string,action:string)=>AuditContext} event @param {boolean} demo */
export function basketRouter(identity, authenticate, event, demo) {
  const store = basketStore(identity.database);
  const router = express.Router();
  const command = transactionCommands(
    identity,
    store.basketCommands,
    authenticate,
    event,
    "basket",
    conflict,
  );
  /** @param {unknown} id @param {Session} [session] */
  async function load(id, session) {
    const basket = await store.baskets.findOne(
      { _id: objectId(id) },
      { session },
    );
    if (!basket) throw missing();
    return basket;
  }

  router.get("/options", async (request, response) => {
    const actor = await authenticate(request, response);
    hasAction(actor, "basket:create");
    const search = request.query.q ? filterSearch(request.query.q) : undefined;
    const lineId = request.query.lineId
      ? objectId(request.query.lineId).toHexString()
      : undefined;
    const orders = await store.imei.orders
      .aggregate([
        {
          $match: {
            $and: [
              scopeQuery(actor.grant),
              lineId ? { lineId } : {},
              search
                ? {
                    $or: [
                      { code: search },
                      { modelName: search },
                      { lineName: search },
                    ],
                  }
                : {},
            ],
          },
        },
        {
          $lookup: {
            from: store.imei.units.collectionName,
            let: { orderId: { $toString: "$_id" } },
            pipeline: [
              {
                $match: {
                  state: "allocated",
                  basketId: { $exists: false },
                  imeiError: { $exists: false },
                  hamtaStatus: { $exists: false },
                  $expr: { $eq: ["$orderId", "$$orderId"] },
                },
              },
              { $limit: 1 },
            ],
            as: "availableUnits",
          },
        },
        {
          $match: {
            $or: [
              { "availableUnits.0": { $exists: true } },
              {
                $expr: {
                  $lt: [{ $add: ["$allocated", "$replacementDue"] }, "$count"],
                },
              },
            ],
          },
        },
        { $sort: { _id: -1 } },
        { $limit: 50 },
        {
          $lookup: {
            from: store.imei.pairs.collectionName,
            localField: "modelId",
            foreignField: "modelId",
            pipeline: [{ $match: { status: "free" } }, { $count: "count" }],
            as: "free",
          },
        },
        {
          $project: {
            code: 1,
            modelName: 1,
            lineName: 1,
            colorName: 1,
            count: 1,
            free: 1,
          },
        },
      ])
      .toArray();
    reply(
      response,
      orders.map((row) => ({
        id: String(row._id),
        code: row.code,
        modelName: row.modelName,
        lineName: row.lineName,
        colorName: row.colorName,
        count: row.count,
        free: row.free[0]?.count ?? 0,
      })),
    );
  });
  router.get("/options/:id/bom", async (request, response) => {
    const actor = await authenticate(request, response);
    const order = await store.imei.orders.findOne({
      _id: objectId(request.params.id),
    });
    if (!order) throw missing();
    requirePermission(actor.grant, "basket:create", order.scope);
    const catalog = catalogStore(identity.database);
    const bom = await catalog.versions.findOne({
      _id: objectId(order.bomVersionId),
      type: "bom",
      modelId: order.modelId,
    });
    if (!bom?.lines?.length)
      throw conflict("فهرست قطعات این دستور در دسترس نیست.");
    const names = await catalog.records
      .find(
        {
          kind: "skus",
          _id: { $in: bom.lines.map((row) => objectId(row.skuId)) },
        },
        { projection: { name: 1 } },
      )
      .toArray();
    const byId = new Map(names.map((row) => [String(row._id), row.name]));
    reply(
      response,
      bom.lines.map((row) => ({
        ...row,
        skuName: byId.get(row.skuId) ?? row.skuCode,
      })),
    );
  });
  router.get("/lines", async (request, response) => {
    const actor = await authenticate(request, response);
    if (!actor.grant.permissions.includes("assembly:approve"))
      hasAction(actor, "basket:view");
    reply(
      response,
      await lineOptions(
        { catalog: catalogStore(identity.database) },
        actor.grant,
      ),
    );
  });

  router.get("/", async (request, response) => {
    const actor = await authenticate(request, response);
    const incoming = request.query.mode === "incoming";
    hasAction(actor, incoming ? "assembly:approve" : "basket:view");
    const search = request.query.q ? filterSearch(request.query.q) : undefined;
    const status = states.find((value) => value === request.query.status);
    const active = request.query.active === "true" && !incoming;
    if (request.query.status && !status) throw badInput();
    const lineId = request.query.lineId
      ? objectId(request.query.lineId).toHexString()
      : undefined;
    /** @type {import('mongodb').Filter<Basket>} */
    const filter = {
      $and: [
        scopeQuery(actor.grant),
        lineId ? { lineId } : {},
        incoming ? { status: { $in: ["handed_over", "received"] } } : {},
        active
          ? { status: { $in: ["preparing", "ready"] } }
          : status
            ? { status }
            : {},
        search
          ? {
              $or: [
                { code: search },
                { unitCode: search },
                { modelName: search },
                { lineName: search },
              ],
            }
          : {},
      ],
    };
    const { skip, size } = pageInput(request.query);
    const [rows, count] = await Promise.all([
      store.baskets
        .find(filter)
        .sort({ _id: -1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.baskets.countDocuments(filter),
    ]);
    if (request.query.workspace !== "true" || !rows.length) {
      reply(response, { data: rows.map(publicRow), count });
      return;
    }
    const operatorIds = [
      ...new Set(
        rows.flatMap((row) => (row.operatorId ? [row.operatorId] : [])),
      ),
    ];
    const [units, operators, parts, measures] = await Promise.all([
      store.imei.units
        .find(
          { _id: { $in: rows.map((row) => objectId(row.unitId)) } },
          { projection: { numbers: 1 } },
        )
        .toArray(),
      identity.users
        .find(
          { _id: { $in: operatorIds.map(objectId) } },
          { projection: { name: 1 } },
        )
        .toArray(),
      active
        ? store.parts
            .aggregate([
              {
                $match: {
                  basketId: { $in: rows.map((row) => String(row._id)) },
                  state: { $in: ["allocated", "installed"] },
                },
              },
              {
                $group: {
                  _id: { basket: "$basketId", sku: "$skuId" },
                  quantity: { $sum: "$quantity" },
                },
              },
            ])
            .toArray()
        : [],
      active
        ? catalogStore(identity.database)
            .records.find(
              {
                kind: "units",
                _id: {
                  $in: rows.flatMap((row) =>
                    row.needs.map((need) => objectId(need.unitId)),
                  ),
                },
              },
              { projection: { "data.scale": 1, "data.step": 1 } },
            )
            .toArray()
        : [],
    ]);
    const phones = new Map(
      units.map((row) => [String(row._id), row.numbers[0]]),
    );
    const names = new Map(operators.map((row) => [String(row._id), row.name]));
    const amounts = new Map(
      parts.map((row) => [
        row._id.basket + ":" + row._id.sku,
        row.quantity.toString(),
      ]),
    );
    const discreteUnits = new Set(
      measures
        .filter(
          (row) =>
            Number(row.data.scale) === 0 && String(row.data.step) === "1",
        )
        .map((row) => String(row._id)),
    );
    reply(response, {
      data: rows.map((row) => ({
        ...publicRow(row),
        imei: phones.get(row.unitId),
        operatorName: row.operatorId ? names.get(row.operatorId) : undefined,
        completedNeeds: active
          ? row.needs.reduce((sum, need) => {
              const allocated =
                amounts.get(String(row._id) + ":" + need.skuId) ?? "0";
              return (
                sum +
                (discreteUnits.has(need.unitId)
                  ? Number(allocated)
                  : Number(minor(allocated) >= minor(need.quantity)))
              );
            }, 0)
          : undefined,
        totalNeeds: active
          ? row.needs.reduce(
              (sum, need) =>
                sum +
                (discreteUnits.has(need.unitId) ? Number(need.quantity) : 1),
              0,
            )
          : undefined,
      })),
      count,
    });
  });

  router.get("/:id", async (request, response) => {
    const actor = await authenticate(request, response);
    const basket = await load(request.params.id);
    requireView(actor, basket);
    const unit = await unitForBasket(store, basket);
    const can = (/** @type {string} */ name) =>
      hasPermission(actor.grant, name, basket.scope);
    const partRows = await store.parts
      .find({ basketId: String(basket._id) })
      .sort({ _id: 1 })
      .toArray();
    const drafts = await store.labelDrafts
      .find({ basketId: String(basket._id), pairId: unit.pairId })
      .sort({ _id: 1 })
      .toArray();
    const pair = await store.imei.pairs.findOne(
      { _id: objectId(unit.pairId) },
      { projection: { unitId: 1, status: 1, numbers: 1, hasError: 1 } },
    );
    const records = catalogStore(identity.database).records;
    const [skus, measures] = await Promise.all([
      records
        .find(
          {
            kind: "skus",
            _id: { $in: basket.needs.map((item) => objectId(item.skuId)) },
          },
          { projection: { name: 1, "data.specification": 1 } },
        )
        .toArray(),
      records
        .find(
          {
            kind: "units",
            _id: { $in: basket.needs.map((need) => objectId(need.unitId)) },
          },
          { projection: { "data.scale": 1, "data.step": 1 } },
        )
        .toArray(),
    ]);
    const names = new Map(skus.map((row) => [String(row._id), row]));
    const discreteUnits = new Set(
      measures
        .filter(
          (row) =>
            Number(row.data.scale) === 0 && String(row.data.step) === "1",
        )
        .map((row) => String(row._id)),
    );
    reply(response, {
      basket: {
        ...publicRow(basket),
        needs: basket.needs.map((item) => ({
          ...item,
          discrete: discreteUnits.has(item.unitId),
          skuName: names.get(item.skuId)?.name,
          specification: names.get(item.skuId)?.data.specification,
        })),
      },
      coverage: Object.fromEntries(
        basket.needs.map((need) => {
          const rows = partRows.filter((part) => part.skuId === need.skuId);
          const allocated = rows
            .filter(
              (part) =>
                part.state === "allocated" || part.state === "installed",
            )
            .reduce((sum, part) => sum + minor(part.quantity.toString()), 0n);
          const printed = rows
            .filter((part) => part.state === "printed")
            .reduce((sum, part) => sum + minor(part.quantity.toString()), 0n);
          return [
            need.skuId,
            {
              allocated: amountText(allocated),
              remaining: amountText(minor(need.quantity) - allocated - printed),
            },
          ];
        }),
      ),
      unit: {
        id: String(unit._id),
        numbers: unit.numbers,
        labelVersion: unit.pairId,
        printed: Boolean(unit.printedAt),
        state: unit.state,
        imeiError: unit.imeiError,
        checks: {
          format:
            unit.numbers.length > 0 &&
            unit.numbers.every((number) => /^\d{15}$/.test(number)),
          checksum:
            unit.numbers.length > 0 &&
            unit.numbers.every((number) => normalizeImei(number) === number),
          listed: Boolean(
            pair &&
            pair.status === "allocated" &&
            !pair.hasError &&
            pair.numbers.length === unit.numbers.length &&
            pair.numbers.every(
              (number, index) => number === unit.numbers[index],
            ),
          ),
          unused:
            pair?.unitId === basket.unitId &&
            unit.state === "allocated" &&
            !unit.imeiError,
        },
        confirmed:
          unit.state === "allocated" &&
          !unit.imeiError &&
          basket.confirmedPairId === unit.pairId,
      },
      parts: partRows.map(publicPart),
      drafts: drafts.map(publicDraft),
      access: {
        create: can("basket:create"),
        scan: can("basket:scan"),
        edit: can("basket:edit"),
        approve: can("basket:approve"),
        transfer: can("basket:transfer"),
        receive:
          can("assembly:approve") && basket.handedBy !== String(actor.user._id),
        pdf: can("basket:pdf"),
        demo: demo && can("basket:scan"),
      },
    });
  });
  router.get("/:id/stock", async (request, response) => {
    const actor = await authenticate(request, response);
    const basket = await load(request.params.id);
    if (!hasPermission(actor.grant, "basket:scan", basket.scope))
      requirePermission(actor.grant, "basket:create", basket.scope);
    const skuId = objectId(request.query.skuId).toHexString();
    const search = request.query.q ? filterSearch(request.query.q) : undefined;
    const rows = await matchingStock(store, basket, {
      skuId,
      ...(search ? { cartonCode: search } : {}),
    }).toArray();
    reply(
      response,
      rows.map((row) =>
        publicCustody(
          /** @type {import("../inventory/store.js").Custody} */ (row),
        ),
      ),
    );
  });
  router.get("/:id/export", async (request, response) => {
    const actor = await authenticate(request, response);
    const basket = await load(request.params.id);
    requirePermission(actor.grant, "basket:view", basket.scope);
    requirePermission(actor.grant, "basket:pdf", basket.scope);
    await appendAudit(identity, event(response, "basket", "basket.export"), {
      result: "success",
      entityId: String(basket._id),
    });
    reply(response, { id: String(basket._id) });
  });
  router.get("/:id/labels/imei/:slot", async (request, response) => {
    const actor = await authenticate(request, response);
    const basket = await load(request.params.id);
    const preview = request.query.preview === "1";
    if (preview) requireView(actor, basket);
    else requirePermission(actor.grant, "basket:create", basket.scope);
    const unit = await unitForBasket(store, basket);
    const slot = request.params.slot;
    const number =
      slot === "1"
        ? unit.numbers[0]
        : slot === "2"
          ? unit.numbers[1]
          : undefined;
    if (
      !number ||
      (request.query.pair !== undefined &&
        unit.pairId !== request.query.pair) ||
      (!preview && !unit.printedAt) ||
      unit.state !== "allocated" ||
      unit.imeiError ||
      basket.status === "cancelled"
    )
      throw missing();
    await barcode(response, number);
  });
  router.get("/:id/labels/parts/:partId", async (request, response) => {
    const actor = await authenticate(request, response);
    const basket = await load(request.params.id);
    requirePermission(actor.grant, "basket:create", basket.scope);
    const filter = {
      _id: objectId(request.params.partId),
      basketId: String(basket._id),
    };
    const part = await store.parts.findOne({
      ...filter,
      state: { $in: ["printed", "allocated"] },
    });
    const unit = await unitForBasket(store, basket);
    const draft =
      !part &&
      basket.status === "preparing" &&
      unit.state === "allocated" &&
      !unit.imeiError &&
      basket.confirmedPairId === unit.pairId
        ? await store.labelDrafts.findOne({
            ...filter,
            pairId: unit.pairId,
            printedAt: { $exists: true },
          })
        : null;
    const label = part || draft;
    if (!label) throw missing();
    await barcode(response, label.code);
  });

  router.post(
    "/",
    command(
      "basket.prepare",
      "basket:create",
      async (actor, request, session) => {
        const body = fields(request.body);
        const order = await store.imei.orders.findOne(
          { _id: objectId(body.orderId) },
          { session },
        );
        if (!order) throw missing();
        requirePermission(actor.grant, "basket:create", order.scope);
        const raw = typeof body.imei === "string" ? body.imei.trim() : "";
        const imei = normalizeImei(raw);
        const pair = imei
          ? await store.imei.pairs.findOne({ numbers: imei }, { session })
          : null;
        const unit =
          pair?.status === "allocated" && pair.unitId
            ? await store.imei.units.findOne(
                { _id: objectId(pair.unitId) },
                { session },
              )
            : null;
        const reason = !imei
          ? "INVALID_IMEI"
          : !pair
            ? "NOT_IN_BANK"
            : pair.modelId !== order.modelId
              ? "MODEL_MISMATCH"
              : !pair.hamtaCodes?.[imei]
                ? "MISSING_HAMTA"
                : pair.status === "void" || pair.hasError
                  ? "BLOCKED_IMEI"
                  : pair.status === "allocated" &&
                      (!unit ||
                        unit.orderId !== String(order._id) ||
                        unit.basketId ||
                        unit.imeiError ||
                        unit.hamtaStatus)
                    ? "IMEI_ALREADY_USED"
                    : "";
        if (reason || !imei) {
          const entry = {
            _id: new ObjectId(),
            imei: imei ?? raw.slice(0, 40),
            reason,
            modelName: order.modelName,
            lineName: order.lineName,
            scope: order.scope,
            actorId: String(actor.user._id),
            at: new Date(),
          };
          await store.imei.mismatches.insertOne(entry, { session });
          return {
            id: String(entry._id),
            output: { mismatch: reason },
            scopes: [order.scope],
            audit: { reason, orderId: String(order._id) },
          };
        }
        const output = await prepareBasket(
          store,
          order,
          String(actor.user._id),
          session,
          imei,
        );
        return {
          id: output.id,
          output,
          scopes: [order.scope],
          audit: {
            orderId: output.orderId,
            unitId: output.unitId,
            bomVersionId: output.bomVersionId,
          },
        };
      },
    ),
  );

  /** @param {string} action @param {string} permission @param {BasketStatus[]} before @param {(basket:Basket,request:Request,actorId:string,session:Session)=>Promise<object>} perform */
  function change(action, permission, before, perform) {
    return command(action, permission, async (actor, request, session) => {
      const basket = await load(request.params.id, session);
      requirePermission(actor.grant, permission, basket.scope);
      if (request.res && permission === "basket:scan")
        request.res.locals.auditScope = basket.scope;
      assertVersion(basket, request.body, before);
      const output = await perform(
        basket,
        request,
        String(actor.user._id),
        session,
      );
      return {
        id: String(basket._id),
        output,
        scopes: [basket.scope],
        audit: {
          orderId: basket.orderId,
          unitId: basket.unitId,
          ...("part" in output ? { part: output.part } : {}),
          ...("labels" in output && Array.isArray(output.labels)
            ? { labelCount: output.labels.length }
            : {}),
        },
      };
    });
  }
  router.post(
    "/:id/imei/print",
    change(
      "basket.imei.print",
      "basket:create",
      printStates,
      (basket, _request, actor, session) =>
        printImei(store, basket, actor, session),
    ),
  );
  router.post(
    "/:id/imei/scan",
    change(
      "basket.imei.scan",
      "basket:scan",
      printStates,
      async (basket, request, actor, session) => {
        const output = await confirmImei(
          store,
          basket,
          request.body,
          actor,
          session,
        );
        if (basket.status === "preparing")
          await planPartLabels(store, basket, session);
        return output;
      },
    ),
  );
  router.post(
    "/:id/parts",
    change(
      "basket.part.print",
      "basket:create",
      ["preparing"],
      (basket, request, _actor, session) =>
        createPartLabel(store, basket, request.body, session),
    ),
  );
  router.post(
    "/:id/parts/print",
    change(
      "basket.part.print-labels",
      "basket:create",
      ["preparing"],
      (basket, request, _actor, session) =>
        printPartLabels(store, basket, request.body, session),
    ),
  );
  router.post(
    "/:id/parts/scan",
    change(
      "basket.part.scan",
      "basket:scan",
      ["preparing"],
      (basket, request, actor, session) =>
        scanPart(store, basket, request.body, actor, session),
    ),
  );
  router.post(
    "/:id/parts/:partId/remove",
    change(
      "basket.part.remove",
      "basket:edit",
      ["preparing"],
      (basket, request, actor, session) =>
        removePart(
          store,
          basket,
          request.params.partId,
          request.body,
          actor,
          session,
        ),
    ),
  );
  router.post(
    "/:id/ready",
    change(
      "basket.ready",
      "basket:approve",
      ["preparing"],
      (basket, _request, actor, session) =>
        advance(store, basket, "ready", actor, session),
    ),
  );
  router.post(
    "/:id/handover",
    change(
      "basket.handover",
      "basket:transfer",
      ["ready"],
      (basket, _request, actor, session) =>
        advance(store, basket, "handed_over", actor, session),
    ),
  );
  router.post(
    "/:id/receive",
    change(
      "basket.receive",
      "assembly:approve",
      ["handed_over"],
      (basket, _request, actor, session) =>
        advance(store, basket, "received", actor, session),
    ),
  );
  return router;
}
