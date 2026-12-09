import { queueStages } from "../assembly/queue.js";
import { scopeQuery } from "../inventory/queries.js";

/** @typedef {import("../assembly/store.js").Store} Store */
/** @typedef {import("../identity/permissions.js").Grant} Grant */
/** @typedef {import("mongodb").Document} Doc */
/** @typedef {import("./report.js").Filters} Filters */
/** @typedef {{collection:import("mongodb").Collection<any>,pipeline:Doc[],date:string|null,columns:Record<string,string>,search:string[],total?:string|null}} Source */

/** @type {Record<string,{base:string,match?:Doc,date?:string|null}>} */
export const reportVariants = {
  "receipt-issues": { base: "shipments", match: { status: "discrepancy" } },
  "inventory-locations": {
    base: "balances",
    match: { locationId: { $type: "string" } },
  },
  "inventory-moves": {
    base: "ledger",
    match: { documentType: "inventory.move" },
  },
  "warehouse-flow": {
    base: "ledger",
    match: {
      documentType: {
        $in: [
          "shipment.receipt",
          "inventory.adjustment",
          "handover.issue",
          "handover.return",
        ],
      },
    },
  },
  "inventory-adjustments": {
    base: "ledger",
    match: { documentType: "inventory.adjustment" },
  },
  "basket-open": {
    base: "baskets",
    match: { status: "preparing" },
    date: null,
  },
  "assembly-transferred": {
    base: "assembly",
    match: { status: "transferred" },
    date: "exitAt",
  },
  "stage-pass": { base: "stage", match: { outcome: "pass" } },
  "stage-fail": { base: "stage", match: { outcome: "fail" } },
  "stage-review": { base: "stage", match: { outcome: "review" } },
  "stage-retest": { base: "stage", match: { attempt: { $gt: 1 } } },
  "supplier-returns-sent": {
    base: "returns",
    match: { status: { $in: ["dispatched", "delivered"] } },
    date: null,
  },
  "supplier-returns-open": {
    base: "returns",
    match: { status: "prepared" },
    date: null,
  },
};

/** @type {Record<string,Record<string,string>>} */
export const dimensions = {
  shipments: { supplier: "supplierId", actor: "createdBy" },
  pallets: { supplier: "shipment.supplierId", actor: "shipment.createdBy" },
  material: { supplier: "shipment.supplierId", actor: "shipment.createdBy" },
  balances: { supplier: "shipment.supplierId" },
  ledger: { actor: "actorId" },
  handover: { model: "modelId", actor: "actorId" },
  baskets: { model: "modelId", actor: "operatorId" },
  "basket-ready": { actor: "operatorId" },
  "basket-duration": { actor: "operatorId" },
  "assembly-delays": { station: "scope.stationId" },
  "assembly-station-time": { station: "stationId" },
  "assembly-station-count": { station: "stationId" },
  assembly: {
    station: "scope.stationId",
    actor: "enteredBy",
    model: "unit.modelId",
  },
  stage: {
    station: "scope.stationId",
    actor: "actorId",
    model: "unit.modelId",
  },
  final: { model: "unit.modelId", actor: "actorId" },
  defects: {
    station: "scope.stationId",
    actor: "actorId",
    model: "unit.modelId",
  },
  finished: { model: "modelId" },
  returns: { supplier: "supplierId" },
  distribution: { model: "modelId" },
  "distribution-imei": { model: "modelId" },
  "distribution-history": { actor: "reportActor", model: "modelId" },
  "handover-deliveries": { model: "modelId", actor: "delivery.issuerId" },
  "handover-cartons": { model: "request.modelId" },
  "line-stock": { supplier: "shipment.supplierId" },
  "basket-parts": {
    model: "modelId",
    actor: "printedBy",
    supplier: "shipment.supplierId",
  },
  "assembly-queue": { model: "modelId", station: "step.stationId" },
  "production-completed": { model: "modelId" },
  "defective-parts": { model: "modelId", supplier: "shipment.supplierId" },
  "finished-imei": { model: "modelId" },
  "finished-stock": { model: "modelId" },
  "finished-ready": { model: "modelId" },
  audit: { actor: "actorId" },
};

export const extraReportIds = [
  "handover-deliveries",
  "handover-cartons",
  "line-stock",
  "basket-parts",
  "basket-ready",
  "basket-duration",
  "basket-operators",
  "assembly-queue",
  "assembly-delays",
  "assembly-station-time",
  "assembly-station-count",
  "assembly-operators",
  "production-completed",
  "defective-parts",
  "finished-imei",
  "finished-stock",
  "finished-ready",
  "audit",
  "audit-changes",
  "audit-rejected",
];

/** @param {Store} store @param {string} [path] @returns {Doc[]} */
export function reportUnit(store, path = "unitId") {
  const isCode = path === "unitCode";
  return [
    {
      $set: {
        reportUnit: isCode
          ? "$unitCode"
          : { $convert: { input: "$" + path, to: "objectId", onError: null } },
      },
    },
    {
      $lookup: {
        from: store.imei.units.collectionName,
        localField: "reportUnit",
        foreignField: isCode ? "code" : "_id",
        pipeline: [{ $project: { numbers: 1, modelId: 1 } }],
        as: "unit",
      },
    },
    {
      $set: {
        unit: { $first: "$unit" },
        imei: { $arrayElemAt: [{ $first: "$unit.numbers" }, 0] },
      },
    },
  ];
}

/** @param {Store} store @returns {Doc[]} */
function fromCarton(store) {
  return [
    { $set: { reportCarton: { $toObjectId: "$cartonId" } } },
    {
      $lookup: {
        from: store.cartons.collectionName,
        localField: "reportCarton",
        foreignField: "_id",
        as: "carton",
      },
    },
    { $set: { carton: { $first: "$carton" } } },
    { $set: { reportShipment: { $toObjectId: "$carton.shipmentId" } } },
    {
      $lookup: {
        from: store.shipments.collectionName,
        localField: "reportShipment",
        foreignField: "_id",
        as: "shipment",
      },
    },
    { $set: { shipment: { $first: "$shipment" } } },
  ];
}

/** @param {Doc|string} expression */
function roundMinutes(expression) {
  return { $floor: { $add: [expression, 0.5] } };
}

/** @param {string} start @param {string} end */
function minutes(start, end) {
  return roundMinutes({ $divide: [{ $subtract: [end, start] }, 60000] });
}

/** @param {Store} store @param {Grant} grant @param {Filters} filter @param {string} kind @returns {Source|undefined} */
export function extraSource(store, grant, filter, kind) {
  const { lineId, window } = filter;
  const scoped = {
    $and: [scopeQuery(grant), lineId ? { "scope.lineId": lineId } : {}],
  };
  const line = lineId ? { lineId } : {};
  const custodyScope = {
    $and: [scopeQuery(grant, ["lineScope", "warehouseScope"]), line],
  };
  switch (kind) {
    case "basket-ready":
    case "basket-duration": {
      const completed = kind === "basket-ready";
      return {
        collection: store.baskets,
        pipeline: [
          { $match: { ...scoped, completedAt: { $type: "date" } } },
          ...reportUnit(store),
          {
            $lookup: {
              from: "reval_users",
              let: {
                operator: {
                  $convert: {
                    input: "$operatorId",
                    to: "objectId",
                    onError: null,
                  },
                },
              },
              pipeline: [
                { $match: { $expr: { $eq: ["$_id", "$$operator"] } } },
                { $project: { name: 1 } },
              ],
              as: "operators",
            },
          },
          {
            $set: {
              duration: minutes("$at", "$completedAt"),
              operatorName: { $first: "$operators.name" },
            },
          },
        ],
        date: completed ? "completedAt" : "at",
        columns: completed
          ? {
              code: "سبد",
              imei: "IMEI",
              completedAt: "تکمیل",
              duration: "مدت (دقیقه)",
            }
          : {
              code: "سبد",
              operatorName: "اپراتور",
              at: "شروع",
              duration: "مدت (دقیقه)",
            },
        search: ["code", "imei", "operatorName"],
      };
    }
    case "basket-operators":
      return {
        collection: store.baskets,
        pipeline: [
          {
            $match: {
              ...scoped,
              operatorId: { $type: "string" },
              completedAt: window ?? { $type: "date" },
            },
          },
          {
            $group: {
              _id: "$operatorId",
              completedAt: { $max: "$completedAt" },
              baskets: { $sum: 1 },
              average: { $avg: minutes("$at", "$completedAt") },
            },
          },
          {
            $set: {
              operatorKey: {
                $convert: { input: "$_id", to: "objectId", onError: null },
              },
            },
          },
          {
            $lookup: {
              from: "reval_users",
              localField: "operatorKey",
              foreignField: "_id",
              pipeline: [{ $project: { name: 1 } }],
              as: "operators",
            },
          },
          {
            $lookup: {
              from: "reval_audit",
              localField: "operatorKey",
              foreignField: "actorId",
              pipeline: [
                {
                  $match: {
                    ...scoped,
                    module: "basket",
                    action: { $in: ["basket.imei.scan", "basket.part.scan"] },
                    ...(window ? { at: window } : {}),
                  },
                },
                {
                  $group: {
                    _id: null,
                    scans: { $sum: 1 },
                    errors: {
                      $sum: { $cond: [{ $eq: ["$result", "rejected"] }, 1, 0] },
                    },
                  },
                },
              ],
              as: "scanStats",
            },
          },
          {
            $set: {
              operatorName: {
                $ifNull: [{ $first: "$operators.name" }, "$_id"],
              },
              average: roundMinutes("$average"),
              errors: { $ifNull: [{ $first: "$scanStats.errors" }, 0] },
              scans: { $ifNull: [{ $first: "$scanStats.scans" }, 0] },
            },
          },
          {
            $set: {
              errorRate: {
                $concat: [
                  {
                    $toString: {
                      $round: [
                        {
                          $divide: [
                            { $multiply: ["$errors", 100] },
                            { $max: ["$scans", 1] },
                          ],
                        },
                        1,
                      ],
                    },
                  },
                  "٪",
                ],
              },
            },
          },
        ],
        date: "completedAt",
        columns: {
          operatorName: "اپراتور",
          baskets: "سبد تکمیل‌شده",
          average: "میانگین زمان (دقیقه)",
          errors: "خطای اسکن",
          errorRate: "نرخ خطا",
        },
        search: ["operatorName"],
      };
    case "assembly-delays":
      return {
        collection: store.defects,
        pipeline: [
          { $match: scoped },
          ...reportUnit(store, "unitCode"),
          {
            $lookup: {
              from: store.visits.collectionName,
              let: {
                visit: {
                  $convert: {
                    input: "$visitId",
                    to: "objectId",
                    onError: null,
                  },
                },
              },
              pipeline: [
                { $match: { $expr: { $eq: ["$_id", "$$visit"] } } },
                { $project: { stationName: 1, stationCode: 1 } },
              ],
              as: "visits",
            },
          },
          {
            $set: {
              stationName: { $first: "$visits.stationName" },
              stationCode: { $first: "$visits.stationCode" },
              delayStatus: {
                $switch: {
                  branches: [
                    {
                      case: {
                        $in: [
                          "$status",
                          ["technical", "escalated", "retest_failed"],
                        ],
                      },
                      then: "ارجاع فنی",
                    },
                    {
                      case: { $eq: ["$status", "resolved"] },
                      then: "تعیین تکلیف شده",
                    },
                    {
                      case: { $in: ["$status", ["retest", "rework"]] },
                      then: "آزمون مجدد",
                    },
                  ],
                  default: "تعویض قطعه",
                },
              },
            },
          },
        ],
        date: "at",
        columns: {
          at: "زمان",
          imei: "IMEI",
          stationName: "ایستگاه",
          reason: "علت",
          delayStatus: "وضعیت",
        },
        search: ["imei", "unitCode", "stationName", "stationCode", "reason"],
      };
    case "assembly-operators":
      return {
        collection: store.visits,
        pipeline: [
          {
            $match: {
              ...scoped,
              status: "transferred",
              exitAt: window ?? { $type: "date" },
              enteredBy: { $type: "string" },
            },
          },
          {
            $group: {
              _id: "$enteredBy",
              name: { $first: "$enteredName" },
              exitAt: { $max: "$exitAt" },
              stages: { $sum: 1 },
              average: { $avg: minutes("$entryAt", "$exitAt") },
            },
          },
          {
            $lookup: {
              from: store.defects.collectionName,
              localField: "_id",
              foreignField: "actorId",
              pipeline: [
                { $match: { ...scoped, ...(window ? { at: window } : {}) } },
                { $count: "count" },
              ],
              as: "defectCounts",
            },
          },
          {
            $set: {
              operatorName: { $ifNull: ["$name", "$_id"] },
              average: roundMinutes("$average"),
              defects: { $ifNull: [{ $first: "$defectCounts.count" }, 0] },
            },
          },
        ],
        date: "exitAt",
        columns: {
          operatorName: "اپراتور",
          stages: "مرحله تأییدشده",
          average: "میانگین زمان (دقیقه)",
          defects: "عیب ثبت‌شده",
        },
        search: ["operatorName"],
      };
    case "assembly-station-count":
    case "assembly-station-time":
      return {
        collection: store.visits,
        pipeline: [
          {
            $match: {
              ...scoped,
              exitAt: window ?? { $type: "date" },
              entryAt: { $type: "date" },
              ...(kind === "assembly-station-count"
                ? { status: "transferred" }
                : {}),
            },
          },
          {
            $group: {
              _id: "$scope.stationId",
              stationName: { $first: "$stationName" },
              stationCode: { $first: "$stationCode" },
              exitAt: { $max: "$exitAt" },
              count: { $sum: 1 },
              average: { $avg: minutes("$entryAt", "$exitAt") },
              longest: { $max: minutes("$entryAt", "$exitAt") },
            },
          },
          {
            $set: {
              stationId: "$_id",
              title: { $concat: ["$stationCode", " ", "$stationName"] },
              average: roundMinutes("$average"),
            },
          },
        ],
        date: "exitAt",
        columns:
          kind === "assembly-station-count"
            ? { title: "ایستگاه", count: "تأییدشده" }
            : {
                title: "ایستگاه",
                count: "تعداد",
                average: "میانگین (دقیقه)",
                longest: "بیشینه (دقیقه)",
              },
        search: ["title"],
      };
    case "handover-deliveries":
      return {
        collection: store.requests,
        pipeline: [
          {
            $match: {
              $and: [
                scopeQuery(grant, [
                  "lineScope",
                  "warehouseScope",
                  "combinedScope",
                ]),
                line,
              ],
            },
          },
          { $set: { reportRequest: { $toString: "$_id" } } },
          {
            $lookup: {
              from: store.deliveries.collectionName,
              localField: "reportRequest",
              foreignField: "requestId",
              as: "delivery",
            },
          },
          { $unwind: "$delivery" },
        ],
        date: "delivery.at",
        columns: {
          "delivery.code": "حواله",
          code: "درخواست",
          modelName: "مدل",
          lineName: "خط",
          warehouseName: "انبار",
          "delivery.status": "وضعیت",
          "delivery.at": "تاریخ",
        },
        search: [
          "delivery.code",
          "code",
          "modelName",
          "lineName",
          "warehouseName",
        ],
      };
    case "handover-cartons":
      return {
        collection: store.custody,
        pipeline: [
          { $match: custodyScope },
          {
            $set: {
              deliveryKey: { $toObjectId: "$deliveryId" },
              requestKey: { $toObjectId: "$requestId" },
            },
          },
          {
            $lookup: {
              from: store.deliveries.collectionName,
              localField: "deliveryKey",
              foreignField: "_id",
              as: "delivery",
            },
          },
          { $unwind: "$delivery" },
          {
            $lookup: {
              from: store.requests.collectionName,
              localField: "requestKey",
              foreignField: "_id",
              as: "request",
            },
          },
          { $unwind: "$request" },
        ],
        date: "delivery.at",
        columns: {
          cartonCode: "کارتن",
          skuCode: "قطعه",
          "delivery.code": "حواله",
          "request.lineName": "خط",
          issued: "تعداد",
          "delivery.at": "زمان",
        },
        search: ["cartonCode", "skuCode", "delivery.code", "request.lineName"],
        total: "issued",
      };
    case "line-stock":
      return {
        collection: store.custody,
        pipeline: [
          { $match: { ...custodyScope, line: { $gt: 0 } } },
          ...fromCarton(store),
        ],
        date: null,
        columns: {
          cartonCode: "کارتن",
          skuCode: "قطعه",
          "shipment.supplierName": "تأمین‌کننده",
          line: "مانده کنار خط",
        },
        search: ["cartonCode", "skuCode", "shipment.supplierName"],
        total: "line",
      };
    case "basket-parts":
    case "defective-parts":
      return {
        collection: store.parts,
        pipeline: [
          {
            $match: {
              ...scoped,
              state:
                kind === "defective-parts"
                  ? { $in: ["defective", "defect_store", "supplier_return"] }
                  : { $in: ["allocated", "installed"] },
            },
          },
          ...fromCarton(store),
          ...reportUnit(store),
        ],
        date: "printedAt",
        columns: {
          code: "برچسب قطعه",
          skuCode: "قطعه",
          cartonCode: "کارتن مبدأ",
          "shipment.supplierName": "تأمین‌کننده",
          imei: "IMEI",
          state: "وضعیت",
          printedAt: "زمان",
        },
        search: [
          "code",
          "skuCode",
          "cartonCode",
          "unit.numbers",
          "shipment.supplierName",
        ],
      };
    case "assembly-queue":
      return {
        collection: store.baskets,
        pipeline: [
          ...queueStages(store, grant, lineId ?? undefined),
          { $set: { imei: { $first: "$unit.numbers" } } },
        ],
        date: null,
        columns: {
          imei: "IMEI",
          unitCode: "گوشی",
          modelName: "مدل",
          lineName: "خط",
          "step.stationCode": "ایستگاه",
        },
        search: [
          "unit.numbers",
          "unitCode",
          "modelName",
          "lineName",
          "step.stationCode",
        ],
      };
    case "production-completed":
      return {
        collection: store.imei.units,
        pipeline: [
          {
            $match: {
              ...scoped,
              state: "allocated",
              qcPassedAt: { $type: "date" },
            },
          },
          { $set: { imei: { $first: "$numbers" } } },
        ],
        date: "qcPassedAt",
        columns: {
          imei: "IMEI",
          code: "گوشی",
          modelName: "مدل",
          lineName: "خط",
          orderCode: "دستور",
          qcPassedAt: "تکمیل",
        },
        search: ["numbers", "code", "modelName", "lineName", "orderCode"],
      };
    case "finished-imei":
    case "finished-stock":
      return {
        collection: store.finishedCartons,
        pipeline: [
          { $match: { ...scopeQuery(grant), status: "placed" } },
          { $unwind: "$members" },
          {
            $match: {
              $expr: {
                $not: [
                  {
                    $in: [
                      "$members.unitId",
                      { $ifNull: ["$dispatchedUnitIds", []] },
                    ],
                  },
                ],
              },
            },
          },
          ...(lineId
            ? [
                { $set: { memberKey: { $toObjectId: "$members.unitId" } } },
                {
                  $lookup: {
                    from: store.imei.units.collectionName,
                    localField: "memberKey",
                    foreignField: "_id",
                    as: "member",
                  },
                },
                { $match: { "member.scope.lineId": lineId } },
              ]
            : []),
          { $set: { imei: { $first: "$members.numbers" } } },
          ...(kind === "finished-stock"
            ? [
                {
                  $group: {
                    _id: "$modelId",
                    modelName: { $first: "$modelName" },
                    quantity: { $sum: 1 },
                  },
                },
                { $set: { modelId: "$_id" } },
              ]
            : []),
        ],
        date: null,
        columns:
          kind === "finished-stock"
            ? { modelName: "مدل", quantity: "تعداد در انبار" }
            : {
                imei: "IMEI",
                modelName: "مدل",
                code: "کارتن",
                locationName: "موقعیت",
              },
        search:
          kind === "finished-stock"
            ? ["modelName"]
            : ["members.numbers", "code", "modelName", "locationName"],
      };
    case "finished-ready":
      return {
        collection: store.distributionOrders,
        pipeline: [
          {
            $match: {
              ...scopeQuery(grant),
              status: "allocated",
              ...(lineId ? { _id: { $exists: false } } : {}),
            },
          },
          { $unwind: "$members" },
          { $set: { imei: { $first: "$members.numbers" } } },
        ],
        date: null,
        columns: {
          imei: "IMEI",
          modelName: "مدل",
          code: "سفارش ارسال",
          dealerName: "فروشنده",
        },
        search: ["members.numbers", "code", "modelName", "dealerName"],
      };
    case "audit":
    case "audit-changes":
    case "audit-rejected": {
      const collection = store.database.db?.collection("reval_audit");
      if (!collection) throw new Error("Audit database is unavailable.");
      return {
        collection,
        pipeline: [
          {
            $match: {
              ...(lineId ? { _id: { $exists: false } } : {}),
              ...(kind === "audit-changes"
                ? {
                    module: { $in: ["master", "users"] },
                    action: /(?:create|update|publish|status)$/,
                  }
                : {}),
              ...(kind === "audit-rejected" ? { result: "rejected" } : {}),
            },
          },
        ],
        date: "at",
        columns: {
          at: "زمان",
          actorName: "کاربر",
          module: "ماژول",
          action: "عملیات",
          entityId: "شناسه",
          result: "نتیجه",
        },
        search: ["actorName", "module", "action", "entityId"],
      };
    }
  }
}
