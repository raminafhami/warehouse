import { Decimal128 } from "mongodb";
import { checks } from "../finished/quality.js";
import { stockMembers } from "../finished/store.js";
import { scopeQuery } from "../inventory/queries.js";
import { scopedKinds } from "./validation.js";

/** @typedef {import("../assembly/store.js").Store} Store */
/** @typedef {import("../identity/permissions.js").Grant} Grant */
/** @typedef {import("./store.js").Entry} Entry */
/** @typedef {import("mongodb").Document} Doc */
const zero = Decimal128.fromString("0");

/** @param {Store} store @param {Grant} grant */
export async function masterOverview(store, grant) {
  const kinds = /** @type {const} */ ([
    "models",
    "skus",
    "partTypes",
    "stations",
    "tests",
    "warehouses",
    "suppliers",
  ]);
  const counts = await Promise.all(
    kinds.map((kind) =>
      store.catalog.records.countDocuments({
        kind,
        ...(scopedKinds.has(kind) ? scopeQuery(grant) : {}),
      }),
    ),
  );
  return {
    counts: Object.fromEntries(
      kinds.map((kind, index) => [
        kind,
        counts[index] + (kind === "tests" ? Object.keys(checks).length : 0),
      ]),
    ),
    finalChecks: Object.entries(checks).map(([code, name]) => ({ code, name })),
  };
}

/** @param {Store} store @param {Grant} grant @param {Entry[]} rows */
export async function workspaceRows(store, grant, rows) {
  const kind = rows[0]?.kind;
  const ids = rows.map((row) => String(row._id));
  const scope = scopeQuery(grant);
  const can = (/** @type {string} */ permission) =>
    grant.permissions.includes(permission);
  /** @type {Record<string,Doc>} */
  const details = {};
  for (const id of ids) details[id] = {};
  if (kind === "skus") {
    const [versions, warehouse, line] = await Promise.all([
      store.catalog.versions
        .aggregate([
          { $match: { type: "bom" } },
          { $sort: { revision: -1 } },
          { $group: { _id: "$modelId", lines: { $first: "$lines" } } },
          { $unwind: "$lines" },
          { $match: { "lines.skuId": { $in: ids } } },
          { $group: { _id: "$lines.skuId", models: { $addToSet: "$_id" } } },
        ])
        .toArray(),
      can("inventory:view")
        ? store.balances
            .aggregate([
              {
                $match: {
                  ...scope,
                  skuId: { $in: ids },
                  account: { $in: ["receiving", "storage"] },
                },
              },
              { $group: { _id: "$skuId", value: { $sum: "$quantity" } } },
            ])
            .toArray()
        : [],
      can("inventory:view")
        ? store.custody
            .aggregate([
              {
                $match: {
                  ...scopeQuery(grant, ["warehouseScope", "lineScope"]),
                  skuId: { $in: ids },
                },
              },
              { $group: { _id: "$skuId", value: { $sum: "$line" } } },
            ])
            .toArray()
        : [],
    ]);
    for (const row of versions) details[row._id].modelIds = row.models;
    if (can("inventory:view")) {
      for (const id of ids) {
        details[id].warehouseStock =
          warehouse.find((row) => row._id === id)?.value?.toString() ?? "0";
        details[id].lineStock =
          line.find((row) => row._id === id)?.value?.toString() ?? "0";
      }
    }
  } else if (kind === "suppliers") {
    const [skus, shipments, parts] = await Promise.all([
      store.catalog.records
        .aggregate([
          { $match: { kind: "skus", "data.supplierId": { $in: ids } } },
          { $group: { _id: "$data.supplierId", value: { $sum: 1 } } },
        ])
        .toArray(),
      can("shipments:view")
        ? store.shipments
            .aggregate([
              { $match: { ...scope, supplierId: { $in: ids } } },
              { $group: { _id: "$supplierId", value: { $sum: 1 } } },
            ])
            .toArray()
        : [],
      can("defects:view")
        ? store.parts
            .aggregate([
              { $match: { ...scope, state: { $nin: ["printed", "void"] } } },
              { $set: { cartonKey: { $toObjectId: "$cartonId" } } },
              {
                $lookup: {
                  from: store.cartons.collectionName,
                  localField: "cartonKey",
                  foreignField: "_id",
                  as: "carton",
                },
              },
              {
                $set: {
                  shipmentKey: {
                    $toObjectId: { $first: "$carton.shipmentId" },
                  },
                },
              },
              {
                $lookup: {
                  from: store.shipments.collectionName,
                  localField: "shipmentKey",
                  foreignField: "_id",
                  as: "shipment",
                },
              },
              { $unwind: "$shipment" },
              { $match: { "shipment.supplierId": { $in: ids } } },
              {
                $group: {
                  _id: "$shipment.supplierId",
                  total: { $sum: 1 },
                  defects: {
                    $sum: {
                      $cond: [
                        {
                          $in: [
                            "$state",
                            ["defective", "defect_store", "supplier_return"],
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ])
            .toArray()
        : [],
    ]);
    for (const id of ids) {
      const part = parts.find((row) => row._id === id);
      details[id] = {
        skuCount: skus.find((row) => row._id === id)?.value ?? 0,
        shipmentCount: can("shipments:view")
          ? (shipments.find((row) => row._id === id)?.value ?? 0)
          : undefined,
        partTotal: part?.total,
        defectCount: part?.defects,
      };
    }
  } else if (kind === "warehouses" || kind === "locations") {
    if (kind === "warehouses") {
      const counts = await store.catalog.records
        .aggregate([
          { $match: { ...scope, kind: "locations", parentId: { $in: ids } } },
          { $group: { _id: "$parentId", value: { $sum: 1 } } },
        ])
        .toArray();
      for (const id of ids)
        details[id].locationCount =
          counts.find((row) => row._id === id)?.value ?? 0;
    } else {
      const [raw, finished] = await Promise.all([
        can("inventory:view")
          ? store.balances
              .aggregate([
                {
                  $match: {
                    ...scope,
                    locationId: { $in: ids },
                    quantity: { $gt: zero },
                  },
                },
                { $group: { _id: "$locationId", value: { $sum: 1 } } },
              ])
              .toArray()
          : [],
        can("finished:view")
          ? store.finishedCartons
              .aggregate([
                {
                  $match: {
                    ...scope,
                    locationId: { $in: ids },
                    status: "placed",
                  },
                },
                {
                  $group: {
                    _id: "$locationId",
                    value: { $sum: { $size: stockMembers } },
                  },
                },
              ])
              .toArray()
          : [],
      ]);
      for (const id of ids) {
        details[id].materialCartons = can("inventory:view")
          ? (raw.find((row) => row._id === id)?.value ?? 0)
          : undefined;
        details[id].phones = can("finished:view")
          ? (finished.find((row) => row._id === id)?.value ?? 0)
          : undefined;
      }
    }
  }
  return details;
}

/** @param {Store} store @param {Grant} grant @param {string[]} ids */
export async function versionUsage(store, grant, ids) {
  if (!ids.length || !grant.permissions.includes("imei:view")) return new Map();
  const result = await store.imei.orders
    .aggregate([
      { $match: { ...scopeQuery(grant), bomVersionId: { $in: ids } } },
      { $set: { orderId: { $toString: "$_id" } } },
      {
        $lookup: {
          from: store.imei.units.collectionName,
          localField: "orderId",
          foreignField: "orderId",
          pipeline: [
            { $match: { state: "allocated", qcPassedAt: { $type: "date" } } },
            { $count: "value" },
          ],
          as: "built",
        },
      },
      {
        $group: {
          _id: "$bomVersionId",
          count: { $sum: { $ifNull: [{ $first: "$built.value" }, 0] } },
        },
      },
    ])
    .toArray();
  return new Map(
    ids.map((id) => [id, result.find((row) => row._id === id)?.count ?? 0]),
  );
}
