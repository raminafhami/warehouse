import { ObjectId } from "mongodb";
import { conflict, missing } from "../assembly/workflow.js";
import { scanCode } from "../basket/workflow.js";
import { activeReference } from "../catalog/records.js";
import { nextCode } from "../handover/requests.js";
import { requirePermission } from "../identity/permissions.js";
import {
  badInput,
  objectId,
  text,
  versionInput,
} from "../identity/validation.js";
import { distributionStatuses } from "./store.js";

/** @typedef {import("../assembly/store.js").Store} Store */
/** @typedef {import("../identity/commands.js").Actor} Actor */
/** @typedef {import("mongodb").ClientSession} Session */
/** @typedef {import("./store.js").DistributionOrder} Order */
/** @typedef {Record<string, unknown>} Body */

/** @param {Store} store @param {Actor} actor @param {unknown} id @param {Session} session */
async function warehouseForRequest(store, actor, id, session) {
  const warehouse = await activeReference(
    store.catalog,
    "warehouses",
    String(objectId(id)),
    session,
  );
  requirePermission(actor.grant, "distribution:create", warehouse.scope);
  if (warehouse.data.purpose !== "finished")
    throw conflict("انبار محصول را انتخاب کنید.");
  return warehouse;
}

/** @param {Store} store @param {Actor} actor @param {Body} body @param {Session} session */
export async function createDealer(store, actor, body, session) {
  const warehouse = await warehouseForRequest(
    store,
    actor,
    body.warehouseId,
    session,
  );
  const row = {
    _id: new ObjectId(),
    code: await nextCode(store, "distribution-dealer", "DLR", session),
    name: text(body.name, 100),
    phone: text(body.phone, 40, true),
    address: text(body.address, 400, true),
    note: text(body.note, 400, true),
    scope: warehouse.scope,
    active: true,
    version: 1,
    at: new Date(),
  };
  await store.dealers.insertOne(row, { session });
  return row;
}

/** @param {Store} store @param {Actor} actor @param {unknown} id @param {Body} body @param {Session} session */
export async function changeDealer(store, actor, id, body, session) {
  const dealer = await store.dealers.findOne(
    { _id: objectId(id) },
    { session },
  );
  if (!dealer) throw missing();
  requirePermission(actor.grant, "distribution:edit", dealer.scope);
  if (dealer.version !== versionInput(body.version))
    throw conflict("نسخهٔ فروشنده تغییر کرده است.");
  if (typeof body.active !== "boolean") throw badInput();
  const row = await store.dealers.findOneAndUpdate(
    { _id: dealer._id, version: dealer.version },
    { $set: { active: body.active }, $inc: { version: 1 } },
    { session, returnDocument: "after" },
  );
  if (!row) throw conflict("نسخهٔ فروشنده تغییر کرده است.");
  return row;
}

/** @param {Store} store @param {Actor} actor @param {Body} body @param {Session} session */
export async function createOrder(store, actor, body, session) {
  const quantity = body.quantity;
  if (
    typeof quantity !== "number" ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1
  )
    throw badInput();
  const warehouse = await warehouseForRequest(
    store,
    actor,
    body.warehouseId,
    session,
  );
  const dealer = await store.dealers.findOneAndUpdate(
    {
      _id: objectId(body.dealerId),
      active: true,
      "scope.warehouseId": String(warehouse._id),
    },
    { $inc: { version: 1 } },
    { session },
  );
  if (!dealer) throw conflict("فروشندهٔ فعال این انبار را انتخاب کنید.");
  const model = await activeReference(
    store.catalog,
    "models",
    String(objectId(body.modelId)),
    session,
  );
  /** @type {Order} */
  const order = {
    _id: new ObjectId(),
    code: await nextCode(store, "distribution-order", "DST", session),
    scope: warehouse.scope,
    dealerId: String(dealer._id),
    dealerName: dealer.name,
    modelId: String(model._id),
    modelName: model.name,
    quantity,
    note: text(body.note, 400, true),
    status: "requested",
    version: 1,
    at: new Date(),
    members: [],
    scans: [],
  };
  await store.distributionOrders.insertOne(order, { session });
  return order;
}

/** @param {Store} store @param {unknown} id @param {Session} [session] */
export async function loadOrder(store, id, session) {
  const order = await store.distributionOrders.findOne(
    { _id: objectId(id), status: { $in: distributionStatuses } },
    { session },
  );
  if (!order) throw missing();
  return order;
}

/** @param {Store} store @param {Order} order @param {ObjectId[]} [ids] */
export function availablePhones(store, order, ids) {
  return [
    {
      $match: {
        "scope.warehouseId": order.scope.warehouseId,
        status: "placed",
        modelId: order.modelId,
      },
    },
    { $unwind: "$members" },
    { $set: { unitKey: { $toObjectId: "$members.unitId" } } },
    ...(ids ? [{ $match: { unitKey: { $in: ids } } }] : []),
    {
      $lookup: {
        from: store.final.collectionName,
        localField: "unitKey",
        foreignField: "_id",
        as: "final",
      },
    },
    { $unwind: "$final" },
    {
      $match: {
        "final.status": "packed",
        "final.distributionOrderId": { $exists: false },
        $expr: { $eq: ["$final.cartonId", { $toString: "$_id" }] },
      },
    },
    {
      $project: {
        _id: 0,
        unitId: "$members.unitId",
        unitCode: "$members.unitCode",
        numbers: "$members.numbers",
        cartonId: { $toString: "$_id" },
        cartonCode: "$code",
      },
    },
  ];
}

export const orderActions = {
  allocate: "distribution:transfer",
  scan: "distribution:scan",
  deliver: "distribution:approve",
};

/** @param {Store} store @param {Order} order @param {Actor} actor @param {keyof typeof orderActions} action @param {Body} body @param {Session} session */
export async function changeOrder(store, order, actor, action, body, session) {
  requirePermission(actor.grant, orderActions[action], order.scope);
  if (order.version !== versionInput(body.version))
    throw conflict("نسخهٔ سفارش تغییر کرده است.");
  const orderId = String(order._id);
  const at = new Date();
  const actorId = String(actor.user._id);
  /** @type {Partial<Order>} */
  const update = {};
  if (action === "allocate") {
    if (order.status !== "requested")
      throw conflict("سفارش قبلاً تخصیص یافته است.");
    if (!Array.isArray(body.unitIds) || body.unitIds.length !== order.quantity)
      throw conflict("تعداد گوشی انتخاب‌شده باید برابر تعداد سفارش باشد.");
    const ids = body.unitIds.map(objectId);
    if (new Set(ids.map(String)).size !== ids.length) throw badInput();
    const phones = await store.finishedCartons
      .aggregate(availablePhones(store, order, ids), { session })
      .toArray();
    if (phones.length !== order.quantity)
      throw conflict(
        "همهٔ گوشی‌ها باید آزاد، هم‌مدل و در انبار همین سفارش باشند.",
      );
    const locked = await store.final.updateMany(
      { _id: { $in: ids }, distributionOrderId: { $exists: false } },
      { $set: { distributionOrderId: orderId }, $inc: { version: 1 } },
      { session },
    );
    if (locked.modifiedCount !== order.quantity)
      throw conflict("موجودی آزاد تغییر کرده است.");
    update.members = /** @type {Order["members"]} */ (phones);
    update.status = "allocated";
  } else if (action === "scan") {
    if (order.status !== "allocated") throw conflict("سفارش آمادهٔ خروج نیست.");
    const code = scanCode(text(body.code, 80));
    const prior = new Set(order.scans.flatMap((scan) => scan.unitIds));
    const candidates = order.members.filter(
      (phone) =>
        scanCode(phone.cartonCode) === code || phone.numbers.includes(code),
    );
    const unitIds = candidates
      .filter((phone) => !prior.has(phone.unitId))
      .map((phone) => phone.unitId);
    if (!unitIds.length)
      throw conflict("بارکد به این سفارش تعلق ندارد یا قبلاً اسکن شده است.");
    update.scans = [...order.scans, { unitIds, code, actorId, at }];
    if (prior.size + unitIds.length === order.quantity) {
      update.exitCode = await nextCode(
        store,
        "distribution-exit",
        "EXT",
        session,
      );
      update.status = "shipped";
      update.shippedAt = at;
      for (const cartonId of new Set(
        order.members.map((member) => member.cartonId),
      )) {
        const ids = order.members
          .filter((member) => member.cartonId === cartonId)
          .map((member) => member.unitId);
        const result = await store.finishedCartons.updateOne(
          {
            _id: objectId(cartonId),
            status: "placed",
            dispatchedUnitIds: { $nin: ids },
          },
          {
            $addToSet: { dispatchedUnitIds: { $each: ids } },
            $inc: { version: 1 },
          },
          { session },
        );
        if (!result.modifiedCount)
          throw conflict("موجودی کارتن تغییر کرده است.");
      }
      await store.final.updateMany(
        { distributionOrderId: orderId },
        { $set: { shippedAt: at }, $inc: { version: 1 } },
        { session },
      );
    }
  } else {
    if (order.status !== "shipped")
      throw conflict("ابتدا خروج سفارش را کامل کنید.");
    update.status = "delivered";
    update.delivery = {
      receiver: text(body.receiver, 100),
      carrier: text(body.carrier, 100, true),
      actorId,
      at,
    };
    await store.final.updateMany(
      { distributionOrderId: orderId },
      { $set: { deliveredAt: at }, $inc: { version: 1 } },
      { session },
    );
  }
  const row = await store.distributionOrders.findOneAndUpdate(
    { _id: order._id, version: order.version },
    { $set: update, $inc: { version: 1 } },
    { session, returnDocument: "after" },
  );
  if (!row) throw conflict("نسخهٔ سفارش تغییر کرده است.");
  return row;
}
