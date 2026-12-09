import { objectId } from "../identity/validation.js";
import { scopeQuery } from "../inventory/queries.js";

/** @typedef {import("./store.js").Store} Store */
/** @typedef {import("../identity/commands.js").Actor} Actor */
/** @typedef {import("../identity/permissions.js").Grant} Grant */
/** @typedef {import("mongodb").Document} Stage */

/** @param {Store} store @param {Grant} grant @param {string|undefined} lineId @param {string} [stationId] @returns {Stage[]} */
export function queueStages(store, grant, lineId, stationId) {
  return [
    { $match: { status: "received", ...(lineId ? { lineId } : {}) } },
    {
      $set: {
        unitKey: { $toObjectId: "$unitId" },
        routeKey: { $toObjectId: "$routingVersionId" },
      },
    },
    {
      $lookup: {
        from: store.imei.units.collectionName,
        localField: "unitKey",
        foreignField: "_id",
        as: "unit",
      },
    },
    { $unwind: "$unit" },
    {
      $match: {
        "unit.state": "allocated",
        "unit.imeiError": { $exists: false },
        $expr: { $eq: ["$unit.pairId", "$confirmedPairId"] },
      },
    },
    {
      $lookup: {
        from: store.catalog.versions.collectionName,
        localField: "routeKey",
        foreignField: "_id",
        as: "route",
      },
    },
    { $unwind: "$route" },
    {
      $lookup: {
        from: store.positions.collectionName,
        localField: "unitKey",
        foreignField: "_id",
        as: "position",
      },
    },
    { $unwind: { path: "$position", preserveNullAndEmptyArrays: true } },
    { $set: { routeIndex: { $ifNull: ["$position.next", 0] } } },
    { $set: { step: { $arrayElemAt: ["$route.steps", "$routeIndex"] } } },
    { $match: { "step.stationId": stationId ?? { $exists: true } } },
    { $set: { "scope.stationId": "$step.stationId" } },
    { $match: scopeQuery(grant) },
  ];
}

/** @param {Store} store @returns {Stage[]} */
export function queueRows(store) {
  return [
    {
      $lookup: {
        from: store.visits.collectionName,
        localField: "position.visitId",
        foreignField: "_id",
        as: "visit",
      },
    },
    { $unwind: { path: "$visit", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        id: { $toString: "$_id" },
        code: 1,
        unitCode: 1,
        modelId: 1,
        modelName: 1,
        orderCode: 1,
        imei: { $arrayElemAt: ["$unit.numbers", 0] },
        receivedAt: 1,
        status: { $ifNull: ["$visit.status", "queued"] },
        visitId: { $toString: "$visit._id" },
        stationId: "$step.stationId",
        stationCode: "$step.stationCode",
        stationName: "$step.configuration.stationName",
        maxRetests: { $ifNull: ["$step.configuration.maxRetests", 0] },
        routeLength: { $size: "$route.steps" },
        routeIndex: 1,
      },
    },
  ];
}

/** @param {Store} store @param {Actor} actor @param {string} lineId @param {import("../catalog/store.js").Entry[]} stations */
export async function lineBoard(store, actor, lineId, stations) {
  const allowed = new Set(stations.map((station) => String(station._id)));
  /** @type {Stage[]} */
  const pipeline = [
    ...queueStages(store, actor.grant, lineId),
    { $match: { "step.stationId": { $in: [...allowed] } } },
    {
      $group: {
        _id: { modelId: "$modelId", stationId: "$step.stationId" },
        modelName: { $first: "$modelName" },
        routeStations: { $first: "$route.steps.stationId" },
        count: { $sum: 1 },
      },
    },
  ];
  const [queues, versions] = await Promise.all([
    store.baskets.aggregate(pipeline).toArray(),
    store.catalog.versions
      .aggregate([
        { $match: { type: "routing", lineId } },
        { $sort: { revision: -1 } },
        { $group: { _id: "$modelId", steps: { $first: "$steps" } } },
      ])
      .toArray(),
  ]);
  const models = await store.catalog.records
    .find({
      kind: "models",
      active: true,
      _id: { $in: versions.map((row) => objectId(row._id)) },
    })
    .sort({ code: 1 })
    .toArray();
  /** @type {Map<string,{id:string,name:string,stationIds:string[]}>} */
  const options = new Map();
  for (const model of models) {
    const id = String(model._id);
    const steps = versions.find((row) => row._id === id)?.steps ?? [];
    const stationIds = steps
      .map(
        (/** @type {import("../catalog/store.js").RouteStep} */ step) =>
          step.stationId,
      )
      .filter((/** @type {string} */ stationId) => allowed.has(stationId));
    if (stationIds.length)
      options.set(id, { id, name: model.name, stationIds });
  }
  for (const row of queues) {
    const { modelId, stationId } = row._id;
    const model = options.get(modelId);
    if (model) {
      if (!model.stationIds.includes(stationId))
        model.stationIds.push(stationId);
    } else {
      options.set(modelId, {
        id: modelId,
        name: row.modelName,
        stationIds: row.routeStations.filter((/** @type {string} */ id) =>
          allowed.has(id),
        ),
      });
    }
  }
  return {
    models: [...options.values()],
    counts: queues.map((row) => ({ ...row._id, count: row.count })),
  };
}
