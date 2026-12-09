import { Decimal128 } from "mongodb";
import { queueStages } from "../assembly/queue.js";
import { scopeQuery } from "../inventory/queries.js";

/** @typedef {import("../assembly/store.js").Store} Store */
/** @typedef {import("../identity/permissions.js").Grant} Grant */
/** @typedef {import("mongodb").Document} Doc */
const zero = Decimal128.fromString("0");

/** @param {Store} store @param {Grant} grant @param {string|null} lineId @param {ReturnType<typeof import("./calendar.js").dayWindow>} window */
export async function dashboardDetails(store, grant, lineId, window) {
  const scope = scopeQuery(grant);
  const line = lineId ? { "scope.lineId": lineId } : {};
  const scoped = { $and: [scope, line] };
  const can = (/** @type {string} */ permission) =>
    grant.permissions.includes(permission);
  const assembly = can("assembly:view");
  const finished = can("finished:view");
  const finalView = can("finalQc:view");
  const stageView = can("stageQc:view") || can("defects:view");
  const showShipments = can("shipments:view");
  const lineScope = lineId ? { "lineScope.lineId": lineId } : {};
  /** @type {Doc[]} */
  const finalJoin = [
    {
      $lookup: {
        from: store.imei.units.collectionName,
        localField: "_id",
        foreignField: "_id",
        as: "unit",
      },
    },
    { $unwind: "$unit" },
    {
      $match: {
        $and: [
          scopeQuery(grant, ["unit.scope"]),
          lineId ? { "unit.scope.lineId": lineId } : {},
        ],
      },
    },
  ];
  const [
    queues,
    stations,
    reviews,
    finals,
    shipments,
    readyToShip,
    lineStock,
    handovers,
    imeiPending,
    imeiErrors,
    freePairs,
    newDefects,
    pendingCartons,
    defectiveParts,
    lowStock,
  ] = await Promise.all([
    assembly
      ? store.baskets
          .aggregate([
            ...queueStages(store, grant, lineId ?? undefined),
            {
              $group: {
                _id: {
                  station: {
                    $ifNull: [
                      "$step.configuration.stationName",
                      "$step.stationCode",
                    ],
                  },
                  code: "$step.stationCode",
                  line: "$lineName",
                },
                count: { $sum: 1 },
              },
            },
            { $sort: { "_id.code": 1, "_id.line": 1 } },
          ])
          .toArray()
      : [],
    assembly
      ? store.catalog.records
          .find({ kind: "stations", active: true, ...scope, ...line })
          .sort({ "data.order": 1, code: 1 })
          .project({ code: 1, name: 1 })
          .toArray()
      : [],
    stageView
      ? store.defects
          .aggregate([
            {
              $match: {
                ...scoped,
                status: { $in: ["technical", "escalated"] },
              },
            },
            { $sort: { at: -1, _id: -1 } },
            {
              $group: {
                _id: "$unitCode",
                issueId: { $first: "$_id" },
                test: { $first: "$testName" },
                at: { $first: "$at" },
              },
            },
            { $sort: { at: -1 } },
            {
              $facet: {
                items: [
                  { $limit: 6 },
                  {
                    $lookup: {
                      from: store.imei.units.collectionName,
                      localField: "_id",
                      foreignField: "code",
                      as: "unit",
                    },
                  },
                  {
                    $set: {
                      imei: { $arrayElemAt: [{ $first: "$unit.numbers" }, 0] },
                    },
                  },
                  { $unset: "unit" },
                ],
                totals: [{ $count: "count" }],
              },
            },
          ])
          .toArray()
      : [],
    finalView || finished
      ? store.final
          .aggregate([
            { $match: { status: { $in: ["passed", "rework", "packed"] } } },
            ...finalJoin,
            {
              $facet: {
                totals: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
                waitingCarton: [
                  {
                    $match: { status: "packed", cartonId: { $exists: false } },
                  },
                  { $count: "count" },
                ],
                rework: [
                  { $match: { status: "rework" } },
                  { $sort: { _id: -1 } },
                  { $limit: 6 },
                  {
                    $project: {
                      _id: 0,
                      code: "$unit.code",
                      imei: { $first: "$unit.numbers" },
                      lineId: "$unit.scope.lineId",
                    },
                  },
                ],
              },
            },
          ])
          .toArray()
      : [],
    showShipments
      ? store.shipments
          .aggregate([
            { $match: scope },
            {
              $facet: {
                issues: [
                  { $match: { status: "discrepancy" } },
                  { $sort: { createdAt: -1 } },
                  { $limit: 6 },
                  { $project: { code: 1, discrepancy: 1 } },
                ],
                received: [
                  {
                    $match: { createdAt: window, status: { $ne: "receiving" } },
                  },
                  { $count: "count" },
                ],
                open: [
                  { $match: { status: "discrepancy" } },
                  { $count: "count" },
                ],
              },
            },
          ])
          .toArray()
      : [],
    finished
      ? store.distributionOrders
          .aggregate([
            { $match: { ...scope, status: "allocated" } },
            { $unwind: "$members" },
            ...(lineId
              ? [
                  { $set: { phoneKey: { $toObjectId: "$members.unitId" } } },
                  {
                    $lookup: {
                      from: store.imei.units.collectionName,
                      localField: "phoneKey",
                      foreignField: "_id",
                      as: "memberUnit",
                    },
                  },
                  { $match: { "memberUnit.scope.lineId": lineId } },
                ]
              : []),
            { $group: { _id: "$members.unitId" } },
            { $count: "count" },
          ])
          .toArray()
      : [],
    can("handover:view")
      ? store.custody
          .aggregate([
            {
              $match: {
                ...scopeQuery(grant, ["warehouseScope", "lineScope"]),
                ...lineScope,
                line: { $gt: zero },
              },
            },
            { $group: { _id: "$cartonId" } },
            { $count: "count" },
          ])
          .toArray()
      : [],
    can("handover:view")
      ? store.requests
          .aggregate([
            {
              $match: {
                ...scopeQuery(grant, [
                  "warehouseScope",
                  "lineScope",
                  "combinedScope",
                ]),
                ...lineScope,
              },
            },
            { $set: { requestId: { $toString: "$_id" } } },
            {
              $lookup: {
                from: store.deliveries.collectionName,
                localField: "requestId",
                foreignField: "requestId",
                pipeline: [
                  { $match: { status: "issued" } },
                  { $count: "count" },
                ],
                as: "deliveries",
              },
            },
            {
              $group: {
                _id: null,
                count: {
                  $sum: { $ifNull: [{ $first: "$deliveries.count" }, 0] },
                },
              },
            },
          ])
          .toArray()
      : [],
    can("imei:view")
      ? store.imei.units.countDocuments({ ...scoped, hamtaStatus: "pending" })
      : 0,
    can("imei:view")
      ? store.imei.units.countDocuments({
          ...scoped,
          $or: [{ hamtaStatus: "error" }, { imeiError: { $exists: true } }],
        })
      : 0,
    can("imei:view") && !lineId
      ? store.imei.pairs.countDocuments({ ...scope, status: "free" })
      : null,
    stageView ? store.defects.countDocuments({ ...scoped, at: window }) : 0,
    finished && !lineId
      ? store.finishedCartons.countDocuments({ ...scope, status: "closed" })
      : 0,
    can("defects:view")
      ? store.parts.countDocuments({ ...scoped, state: "defective" })
      : 0,
    can("handover:view") ? lowLineStock(store, grant, lineId) : [],
  ]);
  const finalCount = (/** @type {string} */ status) =>
    finals[0]?.totals.find((/** @type {Doc} */ row) => row._id === status)
      ?.count ?? 0;
  return {
    queues,
    stationKeys: [
      ...new Map(
        stations.map((station) => [station.code, String(station.name)]),
      ).entries(),
    ].map(([code, name]) => ({ code, name })),
    technical: stageView
      ? (reviews[0]?.items ?? []).map((/** @type {Doc} */ row) => ({
          code: row._id,
          imei: row.imei,
          id: String(row.issueId),
          test: row.test,
        }))
      : [],
    technicalCount: stageView ? (reviews[0]?.totals[0]?.count ?? 0) : 0,
    rework: finalView ? (finals[0]?.rework ?? []) : [],
    reworkCount: finalView ? finalCount("rework") : 0,
    waitingPack: finalView ? finalCount("passed") : 0,
    waitingCarton: finished ? (finals[0]?.waitingCarton[0]?.count ?? 0) : 0,
    stockToShip: readyToShip[0]?.count ?? 0,
    waitingPlacement: pendingCartons,
    shipmentsReceived: showShipments
      ? (shipments[0]?.received[0]?.count ?? 0)
      : undefined,
    shipmentDiscrepancyCount: shipments[0]?.open[0]?.count ?? 0,
    shipmentDiscrepancies: (shipments[0]?.issues ?? []).map(
      (/** @type {Doc} */ row) => ({
        id: String(row._id),
        code: row.code,
        reason: row.discrepancy?.reason,
      }),
    ),
    lineCartons: lineStock[0]?.count ?? 0,
    waitingHandovers: handovers[0]?.count ?? 0,
    imeiPending,
    imeiErrors,
    freePairs,
    newDefects,
    defectiveParts,
    lowStock,
  };
}

/** @param {Store} store @param {Grant} grant @param {string|null} lineId */
function lowLineStock(store, grant, lineId) {
  const scoped = {
    $and: [scopeQuery(grant), lineId ? { lineId } : {}],
    $expr: {
      $lt: [
        { $add: ["$allocated", { $ifNull: ["$replacementDue", 0] }] },
        "$count",
      ],
    },
  };
  return store.imei.orders
    .aggregate([
      { $match: scoped },
      {
        $group: {
          _id: {
            lineId: "$lineId",
            lineName: "$lineName",
            versionId: { $toObjectId: "$bomVersionId" },
          },
        },
      },
      {
        $lookup: {
          from: store.catalog.versions.collectionName,
          localField: "_id.versionId",
          foreignField: "_id",
          as: "bom",
        },
      },
      { $unwind: "$bom" },
      { $unwind: "$bom.lines" },
      { $set: { skuKey: { $toObjectId: "$bom.lines.skuId" } } },
      {
        $lookup: {
          from: store.catalog.records.collectionName,
          localField: "skuKey",
          foreignField: "_id",
          as: "sku",
        },
      },
      { $unwind: "$sku" },
      {
        $group: {
          _id: {
            lineId: "$_id.lineId",
            lineName: "$_id.lineName",
            typeKey: { $toObjectId: "$sku.data.partTypeId" },
          },
          skus: { $addToSet: "$bom.lines.skuId" },
        },
      },
      {
        $lookup: {
          from: store.catalog.records.collectionName,
          localField: "_id.typeKey",
          foreignField: "_id",
          as: "type",
        },
      },
      { $unwind: "$type" },
      { $match: { "type.data.minLineStock": { $gt: 0 } } },
      {
        $lookup: {
          from: store.custody.collectionName,
          localField: "_id.lineId",
          foreignField: "lineId",
          let: { selectedSkus: "$skus" },
          pipeline: [
            {
              $match: {
                ...scopeQuery(grant, ["lineScope"]),
                $expr: { $in: ["$skuId", "$$selectedSkus"] },
              },
            },
            { $group: { _id: null, balance: { $sum: "$line" } } },
          ],
          as: "stock",
        },
      },
      { $set: { balance: { $ifNull: [{ $first: "$stock.balance" }, 0] } } },
      { $match: { $expr: { $lt: ["$balance", "$type.data.minLineStock"] } } },
      { $sort: { "type.name": 1 } },
      {
        $group: {
          _id: "$_id.lineId",
          line: { $first: "$_id.lineName" },
          items: {
            $push: { name: "$type.name", balance: { $toString: "$balance" } },
          },
        },
      },
      { $project: { _id: 0, id: "$_id", line: 1, items: 1 } },
      { $sort: { line: 1 } },
    ])
    .toArray();
}
