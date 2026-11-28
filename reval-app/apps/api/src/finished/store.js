/** @typedef {import("mongodb").ObjectId} Id */
/** @typedef {import("../identity/permissions.js").Scope} Scope */
/** @typedef {{_id:Id,round:number,version:number,status:"testing"|"rework"|"passed"|"packed",labelPairId?:string,labelAt?:Date,labelBy?:string,packingItems?:string[],packedAt?:Date,packedBy?:string,cartonId?:string,distributionOrderId?:string,shippedAt?:Date,deliveredAt?:Date}} FinalRecord */
/** @typedef {{_id:Id,unitId:string,round:number,item:string,outcome:"pass"|"fail",at:Date,actorId:string}} Check */
/** @typedef {{_id:Id,unitId:string,round:number,stationId:string,reason:string,at:Date,actorId:string}} Rejection */
/** @typedef {{_id:Id,code:string,scope:Scope,modelId:string,colorId:string,modelName:string,colorName:string,capacity:number,status:"open"|"closed"|"placed",version:number,members:{unitId:string,unitCode:string,numbers:string[]}[],at:Date,labelVersion?:number,labelAt?:Date,closedAt?:Date,locationId?:string,locationName?:string,placedAt?:Date,dispatchedUnitIds?:string[]}} Carton */
/** @typedef {{_id:Id,code:string,name:string,phone:string,address:string,note:string,scope:Scope,active:boolean,version:number,at:Date}} Dealer */
/** @typedef {{unitId:string,unitCode:string,numbers:string[],cartonId:string,cartonCode:string}} DistributionMember */
/** @typedef {{_id:Id,code:string,scope:Scope,dealerId:string,dealerName:string,modelId:string,modelName:string,quantity:number,note:string,status:"requested"|"allocated"|"shipped"|"delivered",version:number,at:Date,members:DistributionMember[],scans:{unitIds:string[],code:string,actorId:string,at:Date}[],exitCode?:string,shippedAt?:Date,delivery?:{receiver:string,carrier:string,actorId:string,at:Date}}} DistributionOrder */

export const remainingMembers = {
  $setDifference: ["$members.unitId", { $ifNull: ["$dispatchedUnitIds", []] }],
};
export const stockMembers = {
  $filter: {
    input: "$members",
    cond: { $in: ["$$this.unitId", remainingMembers] },
  },
};
/** @type {DistributionOrder["status"][]} */
export const distributionStatuses = [
  "requested",
  "allocated",
  "shipped",
  "delivered",
];

/** @param {import("mongoose").Connection} database */
export function finishedCollections(database) {
  const db = database.db;
  if (!db) throw Error("Finished goods database is unavailable.");
  return {
    final: /** @type {import("mongodb").Collection<FinalRecord>} */ (
      db.collection("reval_final_records")
    ),
    finalChecks: /** @type {import("mongodb").Collection<Check>} */ (
      db.collection("reval_final_checks")
    ),
    finalRejections: /** @type {import("mongodb").Collection<Rejection>} */ (
      db.collection("reval_final_rejections")
    ),
    finishedCartons: /** @type {import("mongodb").Collection<Carton>} */ (
      db.collection("reval_finished_cartons")
    ),
    dealers: /** @type {import("mongodb").Collection<Dealer>} */ (
      db.collection("reval_distribution_dealers")
    ),
    distributionOrders:
      /** @type {import("mongodb").Collection<DistributionOrder>} */ (
        db.collection("reval_distribution_orders")
      ),
  };
}
/** @param {ReturnType<typeof finishedCollections> & Pick<import("../assembly/store.js").Store,"counters">} store */
export async function initializeFinished(store) {
  await store.final.createIndex({ status: 1, cartonId: 1 });
  await store.finalChecks.createIndex(
    { unitId: 1, round: 1, item: 1 },
    { unique: true },
  );
  await store.finalRejections.createIndex(
    { unitId: 1, round: 1 },
    { unique: true },
  );
  await store.finishedCartons.createIndex({ code: 1 }, { unique: true });
  await store.finishedCartons.createIndex({ "members.unitId": 1, status: 1 });
  await store.finishedCartons.createIndex({
    "scope.warehouseId": 1,
    status: 1,
    _id: -1,
  });
  await store.dealers.createIndex({ code: 1 }, { unique: true });
  await store.distributionOrders.createIndex({ code: 1 }, { unique: true });
  await store.distributionOrders.createIndex({
    "scope.warehouseId": 1,
    _id: -1,
  });
  await store.distributionOrders.createIndex({ "members.unitId": 1 });
  await store.counters.updateOne(
    { _id: "finished-carton" },
    { $setOnInsert: { value: 0 } },
    { upsert: true },
  );
  for (const id of [
    "distribution-dealer",
    "distribution-order",
    "distribution-exit",
  ]) {
    await store.counters.updateOne(
      { _id: id },
      { $setOnInsert: { value: 0 } },
      { upsert: true },
    );
  }
}
