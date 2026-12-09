import { objectId } from "../identity/validation.js";

/** @typedef {import("./store.js").Store} Store */
/** @typedef {import("./store.js").Pair} Pair */

export const hamtaStates = /** @type {const} */ ([
  "pending",
  "submitted",
  "activated",
  "error",
]);

/** @type {Record<string, import("mongodb").Filter<Pair>>} */
export const poolFilters = {
  free: { status: "free" },
  allocated: {
    status: "allocated",
    hamtaStatus: { $nin: hamtaStates.slice() },
    hasError: { $ne: true },
  },
  void: { status: "void" },
  pending: { status: "allocated", hamtaStatus: "pending" },
  submitted: { status: "allocated", hamtaStatus: "submitted" },
  activated: { status: "allocated", hamtaStatus: "activated" },
  error: {
    status: "allocated",
    $or: [
      { hamtaStatus: "error" },
      { hamtaStatus: { $nin: hamtaStates.slice() }, hasError: true },
    ],
  },
};

/** @param {Store} store @param {import("mongodb").Document} scope */
export async function overview(store, scope) {
  const facets = Object.fromEntries(
    Object.entries(poolFilters).map(([key, filter]) => [
      key,
      [{ $match: filter }, { $count: "count" }],
    ]),
  );
  const [[counts], hamta, orders] = await Promise.all([
    store.pairs
      .aggregate([
        { $match: scope },
        {
          $facet: {
            ...facets,
            pool: [{ $count: "count" }],
          },
        },
      ])
      .toArray(),
    store.units.countDocuments({
      $and: [scope, { hamtaStatus: { $in: hamtaStates.slice() } }],
    }),
    store.orders.countDocuments(scope),
  ]);
  return {
    ...Object.fromEntries(
      Object.keys({ ...facets, pool: [] }).map((key) => [
        key,
        counts?.[key]?.[0]?.count ?? 0,
      ]),
    ),
    hamta,
    orders,
  };
}

/** @param {Store} store @param {string[]} orderIds */
export async function completionCounts(store, orderIds) {
  if (!orderIds.length) return new Map();
  const rows = await store.units
    .aggregate(
      /** @type {import("mongodb").Document[]} */ ([
        {
          $match: {
            orderId: { $in: orderIds },
            state: "allocated",
            qcPassedAt: { $type: "date" },
          },
        },
        { $group: { _id: "$orderId", completed: { $sum: 1 } } },
      ]),
    )
    .toArray();
  return new Map(rows.map((row) => [row._id, row.completed]));
}

/** @param {Store} store @param {import("mongodb").Collection<import("../identity/store.js").User>} users @param {import("mongodb").Document} scope @param {{id:string,unitId?:string,importId:string,at:Date}[]} pairs */
export async function poolDetails(store, users, scope, pairs) {
  const unitIds = pairs.flatMap(({ unitId }) =>
    unitId ? [objectId(unitId)] : [],
  );
  const importIds = pairs.map(({ importId }) => objectId(importId));
  const [units, imports, events] = await Promise.all([
    unitIds.length
      ? store.units
          .find(
            { $and: [scope, { _id: { $in: unitIds } }] },
            {
              projection: {
                code: 1,
                pairId: 1,
                trackingCode: 1,
                hamtaAt: 1,
                qcPassedAt: 1,
                printedAt: 1,
                at: 1,
              },
            },
          )
          .toArray()
      : [],
    importIds.length
      ? store.imports
          .find({ _id: { $in: importIds } }, { projection: { actorId: 1 } })
          .toArray()
      : [],
    unitIds.length
      ? store.history
          .aggregate([
            { $match: { entityId: { $in: unitIds.map(String) } } },
            { $sort: { entityId: 1, _id: -1 } },
            {
              $group: {
                _id: "$entityId",
                actorId: { $first: "$actorId" },
                at: { $first: "$at" },
              },
            },
          ])
          .toArray()
      : [],
  ]);
  const byPair = new Map(units.map((unit) => [unit.pairId, unit]));
  const byImport = new Map(
    imports.map((report) => [String(report._id), report.actorId]),
  );
  const byUnit = new Map(events.map((event) => [event._id, event]));
  const eventByPair = pairs.map((pair) => {
    const unit = byPair.get(pair.id);
    const event = unit && byUnit.get(String(unit._id));
    return {
      unit,
      actorId: event?.actorId ?? (unit ? null : byImport.get(pair.importId)),
      at:
        event?.at ??
        unit?.hamtaAt ??
        unit?.qcPassedAt ??
        unit?.printedAt ??
        unit?.at ??
        pair.at,
    };
  });
  const actorIds = [
    ...new Set(
      eventByPair.flatMap(({ actorId }) =>
        typeof actorId === "string" && /^[a-f\d]{24}$/i.test(actorId)
          ? [actorId]
          : [],
      ),
    ),
  ];
  const actors = actorIds.length
    ? await users
        .find(
          { _id: { $in: actorIds.map(objectId) } },
          { projection: { name: 1 } },
        )
        .toArray()
    : [];
  const names = new Map(actors.map((actor) => [String(actor._id), actor.name]));
  return eventByPair.map(({ unit, actorId, at }) => ({
    unitCode: unit?.code ?? null,
    unitId: unit ? String(unit._id) : null,
    trackingCode: unit?.trackingCode ?? null,
    latestMilestoneAt: at,
    latestActorName: names.get(actorId) ?? null,
  }));
}
