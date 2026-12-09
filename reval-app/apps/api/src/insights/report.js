import { Decimal128 } from "mongodb";
import { badInput, objectId } from "../identity/validation.js";
import { filterSearch, scopeQuery } from "../inventory/queries.js";
import { amountText, minor } from "../inventory/amounts.js";
import { dayBucket, dayKeys, dayWindow } from "./calendar.js";
import { dashboardDetails } from "./dashboardDetails.js";
import { distributionStatuses, stockMembers } from "../finished/store.js";
import {
  dimensions,
  extraReportIds,
  extraSource,
  reportUnit,
  reportVariants,
} from "./sources.js";

/** @typedef {ReturnType<typeof import("../assembly/store.js").assemblyStore>} Store */
/** @typedef {import("../identity/permissions.js").Grant} Grant */
/** @typedef {import("mongodb").Document} Doc */
/** @typedef {import("express").Request["query"]} Query */

const zero = Decimal128.fromString("0");
/** @param {Query} query */
export function filters(query) {
  const period = query.period ?? "all";
  if (period !== "all" && period !== "1" && period !== "7" && period !== "30")
    throw badInput();
  return {
    period,
    window: period === "all" ? null : dayWindow(Number(period)),
    lineId: query.lineId ? String(objectId(query.lineId)) : null,
    q: query.q ? filterSearch(query.q) : null,
  };
}
/** @typedef {ReturnType<typeof filters>} Filters */

/** @param {Pick<Store,"catalog">} store @param {Grant} grant */
export async function lineOptions(store, grant) {
  const scoped = store.catalog.records.aggregate([
    { $match: { kind: { $in: ["lines", "stations"] }, ...scopeQuery(grant) } },
    { $group: { _id: { $toObjectId: "$scope.lineId" } } },
    {
      $lookup: {
        from: store.catalog.records.collectionName,
        localField: "_id",
        foreignField: "_id",
        as: "line",
      },
    },
    { $unwind: "$line" },
    { $sort: { "line.name": 1 } },
    { $project: { _id: 0, id: { $toString: "$_id" }, name: "$line.name" } },
  ]);
  return scoped.toArray();
}

/** @param {Store} store @param {Grant} grant @param {Filters} filter */
function views(store, grant, filter) {
  const scope = scopeQuery(grant);
  const line = filter.lineId ? { "scope.lineId": filter.lineId } : {};
  const unsupportedLine = filter.lineId ? { _id: { $exists: false } } : {};
  const unitScope = { $and: [scope, line] };
  const distributionScope = {
    $match: {
      $and: [scope, unsupportedLine],
      status: { $in: distributionStatuses },
    },
  };
  const deliveredScope = { $match: { status: "delivered" } };
  const unitJoin = [
    { $set: { unitKey: { $toObjectId: "$unitId" } } },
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
        $and: [
          scopeQuery(grant, ["unit.scope"]),
          ...(filter.lineId ? [{ "unit.scope.lineId": filter.lineId }] : []),
        ],
      },
    },
  ];
  return {
    shipments: {
      collection: store.shipments,
      pipeline: [{ $match: { $and: [scope, unsupportedLine] } }],
      date: "createdAt",
      columns: {
        code: "محموله",
        supplierName: "تأمین‌کننده",
        waybillNumber: "بارنامه",
        palletCount: "پالت",
        receivedCartons: "کارتن دریافتی",
        status: "وضعیت",
        createdAt: "تاریخ",
      },
      search: ["code", "supplierName", "waybillNumber"],
    },
    pallets: {
      collection: store.pallets,
      pipeline: shipmentJoin(store, grant, unsupportedLine),
      date: "at",
      columns: {
        code: "پالت",
        "shipment.code": "محموله",
        "shipment.supplierName": "تأمین‌کننده",
        at: "تاریخ",
      },
      search: ["code", "shipment.code", "shipment.supplierName"],
    },
    material: {
      collection: store.cartons,
      pipeline: shipmentJoin(store, grant, unsupportedLine),
      date: "at",
      columns: {
        code: "کارتن",
        skuCode: "کالا",
        lot: "بچ",
        quantity: "مقدار",
        "shipment.supplierName": "تأمین‌کننده",
        condition: "وضعیت",
        at: "تاریخ",
      },
      search: ["code", "skuCode", "lot", "shipment.supplierName"],
      total: "quantity",
    },
    balances: {
      collection: store.balances,
      pipeline: [
        { $match: { $and: [scope, unsupportedLine] } },
        { $set: { cartonKey: { $toObjectId: "$cartonId" } } },
        {
          $lookup: {
            from: store.cartons.collectionName,
            localField: "cartonKey",
            foreignField: "_id",
            as: "carton",
          },
        },
        { $unwind: "$carton" },
        ...shipmentJoin(store, grant, {}, "carton.shipmentId"),
      ],
      date: null,
      columns: {
        "carton.code": "کارتن",
        "carton.skuCode": "کالا",
        locationCode: "موقعیت",
        account: "حساب",
        quantity: "مانده",
        reserved: "رزرو",
        "shipment.supplierName": "تأمین‌کننده",
      },
      search: [
        "carton.code",
        "carton.skuCode",
        "locationCode",
        "shipment.supplierName",
      ],
      total: "quantity",
    },
    ledger: {
      collection: store.ledger,
      pipeline: [
        {
          $match: {
            $and: [
              scopeQuery(grant, ["scope", "fromScope"]),
              ...(filter.lineId ? [{ lineId: filter.lineId }] : []),
            ],
          },
        },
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
            cartonCode: { $first: "$carton.code" },
            skuCode: { $first: "$carton.skuCode" },
          },
        },
      ],
      date: "at",
      columns: {
        documentType: "گردش",
        cartonCode: "کارتن",
        skuCode: "کالا",
        from: "مبدأ",
        to: "مقصد",
        quantity: "مقدار",
        at: "تاریخ",
      },
      search: ["cartonCode", "skuCode", "documentId", "documentType"],
      total: "quantity",
    },
    handover: {
      collection: store.requests,
      pipeline: [
        {
          $match: {
            $and: [
              scopeQuery(grant, ["lineScope", "warehouseScope"]),
              ...(filter.lineId ? [{ lineId: filter.lineId }] : []),
            ],
          },
        },
      ],
      date: "at",
      columns: {
        code: "درخواست",
        modelName: "مدل",
        lineName: "خط",
        warehouseName: "انبار",
        count: "گوشی",
        status: "وضعیت",
        at: "تاریخ",
      },
      search: ["code", "modelName", "lineName", "warehouseName"],
    },
    baskets: {
      collection: store.baskets,
      pipeline: [{ $match: unitScope }],
      date: "at",
      columns: {
        code: "سبد",
        unitCode: "گوشی",
        modelName: "مدل",
        lineName: "خط",
        status: "وضعیت",
        receivedAt: "دریافت",
        at: "تاریخ",
      },
      search: ["code", "unitCode", "modelName", "lineName"],
    },
    assembly: {
      collection: store.visits,
      pipeline: [{ $match: unitScope }],
      date: "entryAt",
      columns: {
        unitCode: "گوشی",
        stationName: "ایستگاه",
        lineName: "خط",
        enteredName: "اپراتور",
        status: "وضعیت",
        entryAt: "ورود",
        exitAt: "خروج",
      },
      search: ["unitCode", "stationName", "enteredName", "lineName"],
    },
    stage: {
      collection: store.results,
      pipeline: [{ $match: unitScope }],
      date: "at",
      columns: {
        unitCode: "گوشی",
        stationName: "ایستگاه",
        testName: "تست",
        outcome: "نتیجه",
        attempt: "تلاش",
        revision: "نسخه",
        at: "تاریخ",
      },
      search: ["unitCode", "stationName", "testName", "answer"],
    },
    final: {
      collection: store.finalChecks,
      pipeline: unitJoin,
      date: "at",
      columns: {
        "unit.code": "گوشی",
        "unit.lineName": "خط",
        item: "تست",
        round: "تلاش",
        outcome: "نتیجه",
        at: "تاریخ",
      },
      search: ["unit.code", "unit.numbers", "item"],
    },
    defects: {
      collection: store.defects,
      pipeline: [{ $match: unitScope }],
      date: "at",
      columns: {
        unitCode: "گوشی",
        testName: "تست",
        status: "وضعیت",
        reason: "شرح",
        at: "تاریخ",
      },
      search: ["unitCode", "testName", "reason"],
    },
    finished: {
      collection: store.finishedCartons,
      pipeline: [
        { $match: { $and: [scope, unsupportedLine] } },
        { $set: { members: stockMembers } },
        { $set: { units: { $size: "$members" } } },
      ],
      date: "at",
      columns: {
        code: "کارتن محصول",
        modelName: "مدل",
        colorName: "رنگ",
        units: "تعداد گوشی",
        status: "وضعیت",
        locationName: "موقعیت",
        placedAt: "جانمایی",
        at: "تاریخ",
      },
      search: ["code", "modelName", "members.numbers", "locationName"],
    },
    distribution: {
      collection: store.distributionOrders,
      pipeline: [distributionScope],
      date: "at",
      columns: {
        code: "سفارش",
        dealerName: "فروشنده",
        modelName: "مدل",
        quantity: "تعداد",
        status: "وضعیت",
        exitCode: "سند خروج",
        shippedAt: "ارسال",
        "delivery.receiver": "تحویل‌گیرنده",
        "delivery.at": "تحویل",
      },
      search: [
        "code",
        "dealerName",
        "modelName",
        "exitCode",
        "members.numbers",
        "delivery.receiver",
      ],
    },
    "distribution-delivered": {
      collection: store.distributionOrders,
      pipeline: [
        distributionScope,
        deliveredScope,
        ...(filter.window
          ? [{ $match: { "delivery.at": filter.window } }]
          : []),
        {
          $group: {
            _id: { id: "$dealerId", name: "$dealerName" },
            quantity: { $sum: "$quantity" },
          },
        },
        { $set: { dealerName: "$_id.name" } },
      ],
      date: null,
      columns: { dealerName: "فروشنده", quantity: "تعداد" },
      search: ["dealerName"],
    },
    "distribution-imei": {
      collection: store.distributionOrders,
      pipeline: [
        distributionScope,
        deliveredScope,
        { $unwind: "$members" },
        { $set: { imei: { $first: "$members.numbers" } } },
      ],
      date: "delivery.at",
      columns: {
        dealerName: "فروشنده",
        imei: "IMEI",
        code: "سفارش",
        "delivery.at": "تحویل",
      },
      search: ["dealerName", "members.numbers", "code"],
    },
    "distribution-history": {
      collection: store.distributionOrders,
      pipeline: [
        distributionScope,
        { $match: { shippedAt: { $exists: true } } },
        { $set: { actorKey: { $toObjectId: { $last: "$scans.actorId" } } } },
        {
          $lookup: {
            from: "reval_users",
            localField: "actorKey",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1 } }],
            as: "actor",
          },
        },
        { $unwind: "$members" },
        {
          $set: {
            actorName: { $first: "$actor.name" },
            imei: { $first: "$members.numbers" },
          },
        },
      ],
      date: "shippedAt",
      columns: {
        shippedAt: "زمان",
        imei: "IMEI",
        exitCode: "سند",
        dealerName: "مقصد",
        actorName: "کاربر",
      },
      search: ["exitCode", "members.numbers", "dealerName", "actorName"],
    },
    "distribution-status": {
      collection: store.distributionOrders,
      pipeline: [
        distributionScope,
        { $group: { _id: "$status", quantity: { $sum: 1 } } },
        { $set: { status: "$_id" } },
      ],
      date: null,
      columns: { status: "وضعیت", quantity: "تعداد سفارش" },
      search: ["status"],
    },
    returns: {
      collection: store.returns,
      pipeline: [
        { $match: unitScope },
        { $set: { items: { $size: "$parts" } } },
      ],
      date: "at",
      columns: {
        code: "سند مرجوعی",
        supplierName: "تأمین‌کننده",
        items: "اقلام",
        status: "وضعیت",
        at: "تاریخ",
      },
      search: ["code", "supplierName", "parts.code"],
    },
  };
}
/** @param {Store} store @param {Grant} grant @param {Doc} additional @param {string} [shipmentField] */
function shipmentJoin(store, grant, additional, shipmentField = "shipmentId") {
  return [
    { $set: { shipmentKey: { $toObjectId: "$" + shipmentField } } },
    {
      $lookup: {
        from: store.shipments.collectionName,
        localField: "shipmentKey",
        foreignField: "_id",
        as: "shipment",
      },
    },
    { $unwind: "$shipment" },
    { $match: { $and: [scopeQuery(grant, ["shipment.scope"]), additional] } },
  ];
}
/** @type {string[]} */
export const reportIds = [
  "shipments",
  "pallets",
  "material",
  "balances",
  "ledger",
  "handover",
  "baskets",
  "assembly",
  "stage",
  "final",
  "defects",
  "returns",
  "finished",
  "distribution",
  "distribution-delivered",
  "distribution-imei",
  "distribution-history",
  "distribution-status",
  ...Object.keys(reportVariants),
  ...extraReportIds,
];
/** @param {Store} store @param {Grant} grant @param {Filters} filter @param {string} kind @param {number} skip @param {number} size @param {Record<string,string>} [selection] */
export function reportCursor(
  store,
  grant,
  filter,
  kind,
  skip,
  size,
  selection = {},
) {
  const all = views(store, grant, filter),
    variant = Object.hasOwn(reportVariants, kind)
      ? reportVariants[kind]
      : undefined,
    base = variant?.base ?? kind,
    source =
      extraSource(store, grant, filter, kind) ??
      all[/** @type {keyof typeof all} */ (base)];
  const dimensionFields =
    dimensions[kind.startsWith("audit") ? "audit" : base] ?? {};
  const date = variant?.date === undefined ? source.date : variant.date;
  const includePhone = ["assembly", "stage", "defects"].includes(base);
  const mappedColumns = includePhone
    ? { imei: "IMEI", ...source.columns }
    : source.columns;
  const columns = Object.entries(mappedColumns).map(([key, label]) => ({
    key,
    label,
  }));
  /** @type {Doc[]} */
  const pipeline = [...source.pipeline];
  if (variant?.match) pipeline.push({ $match: variant.match });
  if (date && filter.window)
    pipeline.push({ $match: { [date]: filter.window } });
  if (includePhone)
    pipeline.push(
      ...reportUnit(store, base === "defects" ? "unitCode" : "unitId"),
    );
  if (base === "distribution-history")
    pipeline.push({ $set: { reportActor: { $last: "$scans.actorId" } } });
  for (const [key, path] of Object.entries(dimensionFields)) {
    if (selection[key])
      pipeline.push({
        $match: {
          $expr: {
            $eq: [
              { $convert: { input: "$" + path, to: "string", onError: null } },
              selection[key],
            ],
          },
        },
      });
  }
  if (filter.q)
    pipeline.push({
      $match: {
        $or: [...source.search, ...(includePhone ? ["unit.numbers"] : [])].map(
          (key) => ({ [key]: filter.q }),
        ),
      },
    });
  const projection = Object.fromEntries(
    columns.map(({ key }, index) => ["f" + index, "$" + key]),
  );
  const order = date ? { [date]: -1, _id: -1 } : { _id: -1 };
  const collection = source.collection;
  return {
    columns,
    collection,
    pipeline,
    projection,
    order,
    skip,
    size,
    total: "total" in source ? source.total : null,
    dated: !!date || kind === "distribution-delivered",
    dimensionFields,
  };
}

/** @param {Store} store @param {ReturnType<typeof reportCursor>} report */
export async function reportOptions(store, report) {
  const fields = Object.entries(report.dimensionFields);
  if (!fields.length) return {};
  const [dimensions] = await report.collection
    .aggregate([
      ...report.pipeline,
      {
        $facet: Object.fromEntries(
          fields.map(([key, path]) => [
            key,
            [
              {
                $group: {
                  _id: {
                    $convert: {
                      input: "$" + path,
                      to: "string",
                      onError: null,
                    },
                  },
                },
              },
              { $match: { _id: /^[a-f\d]{24}$/i } },
              { $limit: 1000 },
            ],
          ]),
        ),
      },
    ])
    .toArray();
  const identifiers = (/** @type {string} */ name) =>
    (dimensions?.[name] ?? []).map((/** @type {Doc} */ row) =>
      objectId(row._id),
    );
  const [records, users] = await Promise.all([
    store.catalog.records
      .find(
        {
          _id: {
            $in: fields
              .filter(([key]) => key !== "actor")
              .flatMap(([key]) => identifiers(key)),
          },
        },
        { projection: { name: 1, code: 1 } },
      )
      .sort({ name: 1 })
      .toArray(),
    store.database.db
      ?.collection("reval_users")
      .find({ _id: { $in: identifiers("actor") } }, { projection: { name: 1 } })
      .sort({ name: 1 })
      .toArray() ?? [],
  ]);
  return Object.fromEntries(
    fields.map(([key]) => {
      const ids = new Set(identifiers(key).map(String));
      const choices = key === "actor" ? users : records;
      return [
        key,
        choices
          .filter((item) => ids.has(String(item._id)))
          .map((item) => ({
            id: String(item._id),
            name: item.name,
            ...("code" in item ? { code: item.code } : {}),
          })),
      ];
    }),
  );
}

/** @param {ReturnType<typeof reportCursor>} report */
export async function reportPage(report) {
  const {
    columns,
    collection,
    pipeline,
    projection,
    order,
    skip,
    size,
    total,
    dated,
  } = report;
  const [data] = await collection
    .aggregate([
      ...pipeline,
      {
        $facet: {
          items: [
            { $sort: order },
            { $skip: skip },
            { $limit: size },
            { $project: projection },
          ],
          totals: [
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                ...(total ? { quantity: { $sum: "$" + total } } : {}),
              },
            },
          ],
        },
      },
    ])
    .toArray();
  const summary = data?.totals[0];
  return {
    columns,
    dated,
    items: (data?.items ?? []).map((/** @type {Doc} */ row) =>
      columns.map((_, index) => cell(row["f" + index])),
    ),
    count: summary?.count ?? 0,
    quantity:
      summary?.quantity == null
        ? null
        : amountText(minor(summary.quantity.toString())),
  };
}

/** @param {Store} store @param {Grant} grant @param {Filters} filter */
export async function reportOverview(store, grant, filter) {
  const local = filter.window ? filter : { ...filter, window: dayWindow(30) };
  const productionScope = {
    $and: [
      scopeQuery(grant),
      ...(filter.lineId ? [{ "scope.lineId": filter.lineId }] : []),
      ...(filter.q
        ? [
            {
              $or: [
                { code: filter.q },
                { modelName: filter.q },
                { lineName: filter.q },
              ],
            },
          ]
        : []),
    ],
  };
  const storage = reportCursor(store, grant, filter, "balances", 0, 1);
  const warehouse = reportCursor(
    store,
    grant,
    { ...filter, lineId: null },
    "balances",
    0,
    1,
  );
  const receiving = reportCursor(
    store,
    grant,
    { ...filter, lineId: null },
    "material",
    0,
    1,
  );
  const defect = reportCursor(store, grant, local, "defects", 0, 1);
  const [
    production,
    balances,
    defects,
    suppliers,
    warehouseTypes,
    lineTypes,
    defectTypes,
  ] = await Promise.all([
    store.imei.units
      .aggregate([
        { $match: { $and: [productionScope, { qcPassedAt: local.window }] } },
        {
          $group: {
            _id: { day: dayBucket("qcPassedAt"), line: "$lineName" },
            value: { $sum: 1 },
          },
        },
        { $sort: { "_id.day": 1, "_id.line": 1 } },
      ])
      .toArray(),
    storage.collection
      .aggregate([
        ...storage.pipeline,
        { $group: { _id: "$carton.skuCode", value: { $sum: "$quantity" } } },
        { $sort: { value: -1, _id: 1 } },
        { $limit: 12 },
      ])
      .toArray(),
    defect.collection
      .aggregate([
        ...defect.pipeline,
        { $group: { _id: "$status", value: { $sum: 1 } } },
        { $sort: { value: -1, _id: 1 } },
        { $limit: 12 },
      ])
      .toArray(),
    receiving.collection
      .aggregate([
        ...receiving.pipeline,
        { $match: { state: "received" } },
        {
          $group: {
            _id: "$shipment.supplierName",
            value: { $sum: "$quantity" },
          },
        },
        { $sort: { value: -1, _id: 1 } },
        { $limit: 12 },
      ])
      .toArray(),
    warehouse.collection
      .aggregate([
        ...warehouse.pipeline,
        {
          $match: {
            account: { $in: ["receiving", "storage"] },
            quantity: { $gt: zero },
          },
        },
        ...byPartType(store, "skuId", "carton.skuCode", "$quantity"),
      ])
      .toArray(),
    store.custody
      .aggregate([
        {
          $match: {
            $and: [
              scopeQuery(grant, ["lineScope", "warehouseScope"]),
              filter.lineId ? { lineId: filter.lineId } : {},
              filter.q
                ? { $or: [{ skuCode: filter.q }, { cartonCode: filter.q }] }
                : {},
              { line: { $gt: zero } },
            ],
          },
        },
        ...byPartType(store, "skuId", "skuCode", "$line"),
      ])
      .toArray(),
    defect.collection
      .aggregate([
        ...defect.pipeline,
        { $set: { catalogPart: { $toObjectId: "$partId" } } },
        {
          $lookup: {
            from: store.parts.collectionName,
            localField: "catalogPart",
            foreignField: "_id",
            as: "part",
          },
        },
        { $set: { part: { $first: "$part" } } },
        ...byPartType(store, "part.skuId", "part.skuCode", 1),
      ])
      .toArray(),
  ]);
  /** @param {Doc[]} rows */
  const points = (rows) =>
    rows.map((row) => ({ label: String(row._id), value: Number(row.value) }));
  const productionByLine = production.map((row) => ({
    label: String(row._id.day),
    group: String(row._id.line ?? "—"),
    value: Number(row.value),
  }));
  const dailyTotals = new Map();
  for (const { label, value } of productionByLine)
    dailyTotals.set(label, (dailyTotals.get(label) ?? 0) + value);
  return {
    production: [...dailyTotals].map(([label, value]) => ({ label, value })),
    productionByLine,
    days: dayKeys(filter.period === "all" ? 30 : Number(filter.period)),
    balances: points(balances),
    balanceSeries: [
      ...points(warehouseTypes).map((point) => ({
        ...point,
        group: "انبار مواد اولیه",
      })),
      ...points(lineTypes).map((point) => ({
        ...point,
        group: "در اختیار خطوط",
      })),
    ],
    defects: points(defects),
    defectTypes: points(defectTypes),
    suppliers: points(suppliers).slice(0, 8),
  };
}

/** @param {Store} store @param {string} skuPath @param {string} codePath @param {string|number} value @returns {Doc[]} */
function byPartType(store, skuPath, codePath, value) {
  return [
    { $set: { skuKey: { $toObjectId: "$" + skuPath } } },
    {
      $lookup: {
        from: store.catalog.records.collectionName,
        localField: "skuKey",
        foreignField: "_id",
        as: "sku",
      },
    },
    { $set: { typeKey: { $toObjectId: { $first: "$sku.data.partTypeId" } } } },
    {
      $lookup: {
        from: store.catalog.records.collectionName,
        localField: "typeKey",
        foreignField: "_id",
        as: "partType",
      },
    },
    {
      $group: {
        _id: {
          $ifNull: [
            { $first: "$partType.name" },
            { $ifNull: ["$" + codePath, "بدون قطعه مشخص"] },
          ],
        },
        value: { $sum: value },
      },
    },
    { $sort: { value: -1, _id: 1 } },
    { $limit: 12 },
  ];
}
/** @param {unknown} value */
export function cell(value) {
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Decimal128) return amountText(minor(value.toString()));
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  return "";
}

/** @param {Store} store @param {Grant} grant @param {import("mongodb").ClientSession} session */
export async function ledgerSnapshot(store, grant, session) {
  const accounts = ["receiving", "storage", "quarantine"];
  const scoped = scopeQuery(grant);
  const legs = [
    { key: "to", scope: "scope", sign: 1 },
    { key: "from", scope: "effectiveFromScope", sign: -1 },
  ];
  const movements = await store.ledger
    .aggregate(
      [
        { $set: { effectiveFromScope: { $ifNull: ["$fromScope", "$scope"] } } },
        {
          $facet: Object.fromEntries(
            legs.map(({ key, scope, sign }) => [
              key,
              [
                {
                  $match: {
                    $and: [
                      scopeQuery(grant, [scope]),
                      { [key]: { $in: accounts } },
                    ],
                  },
                },
                {
                  $group: {
                    _id: { account: "$" + key, skuId: "$skuId" },
                    value: { $sum: { $multiply: ["$quantity", sign] } },
                  },
                },
              ],
            ]),
          ),
        },
      ],
      { session },
    )
    .toArray();
  const balances = await store.balances
    .aggregate(
      [
        { $match: scoped },
        {
          $group: {
            _id: { account: "$account", skuId: "$skuId" },
            value: { $sum: "$quantity" },
          },
        },
      ],
      { session },
    )
    .toArray();
  const skuIds = [
    ...new Set(
      [
        ...balances,
        ...(movements[0]?.from ?? []),
        ...(movements[0]?.to ?? []),
      ].map((row) => row._id.skuId),
    ),
  ];
  const skus = await store.catalog.records
    .find({ _id: { $in: skuIds.map(objectId) } }, { session })
    .toArray();
  const codes = new Map(skus.map((row) => [String(row._id), row.code]));
  const snapshots = [];
  for (const skuId of skuIds) {
    for (const account of accounts) {
      const existing = balances.find(
        (row) => row._id.account === account && row._id.skuId === skuId,
      );
      const current = minor((existing?.value ?? zero).toString());
      const expected = legs.reduce(
        (sum, { key }) =>
          sum +
          minor(
            (
              movements[0]?.[key].find(
                (/** @type {Doc} */ row) =>
                  row._id.account === account && row._id.skuId === skuId,
              )?.value ?? zero
            ).toString(),
          ),
        0n,
      );
      if (existing || expected)
        snapshots.push({
          sku: codes.get(skuId) ?? skuId,
          account,
          current: amountText(current),
          expected: amountText(expected),
          difference: amountText(current - expected),
          balanced: current === expected,
        });
    }
  }
  return snapshots.sort(
    (a, b) => a.sku.localeCompare(b.sku) || a.account.localeCompare(b.account),
  );
}

/** @param {Store} store @param {Grant} grant @param {Filters} filter */
export async function dashboard(store, grant, filter) {
  const scoped = {
    $and: [
      scopeQuery(grant),
      ...(filter.lineId ? [{ "scope.lineId": filter.lineId }] : []),
    ],
  };
  const trendDays = filter.period === "all" ? 14 : Number(filter.period);
  const defectDays = filter.period === "all" ? 30 : trendDays;
  const summaryDays = filter.period === "all" ? 7 : trendDays;
  const trendWindow = filter.window ?? dayWindow(trendDays);
  const defectWindow = filter.window ?? dayWindow(defectDays);
  const [
    production,
    quality,
    stations,
    defects,
    work,
    waitingBaskets,
    openDefects,
    incomingIssues,
    readyForFinal,
    packed,
    receivedCartons,
    finishedStock,
    rawStock,
    details,
  ] = await Promise.all([
    store.imei.units
      .aggregate([
        { $match: { $and: [scoped, { qcPassedAt: trendWindow }] } },
        {
          $group: {
            _id: { day: dayBucket("qcPassedAt"), line: "$lineName" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.day": 1, "_id.line": 1 } },
      ])
      .toArray(),
    store.finalChecks
      .aggregate([
        { $match: { at: trendWindow } },
        { $set: { unitKey: { $toObjectId: "$unitId" } } },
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
            $and: [
              scopeQuery(grant, ["unit.scope"]),
              ...(filter.lineId
                ? [{ "unit.scope.lineId": filter.lineId }]
                : []),
            ],
          },
        },
        {
          $group: {
            _id: dayBucket("at"),
            count: { $sum: 1 },
            passed: { $sum: { $cond: [{ $eq: ["$outcome", "pass"] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    store.visits
      .aggregate([
        {
          $match: {
            $and: [scoped, { status: { $in: ["installing", "testing"] } }],
          },
        },
        {
          $group: {
            _id: { line: "$lineName", station: "$stationName" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.line": 1, "_id.station": 1 } },
      ])
      .toArray(),
    store.defects
      .aggregate([
        { $match: { $and: [scoped, { at: defectWindow }] } },
        { $set: { partKey: { $toObjectId: "$partId" } } },
        {
          $lookup: {
            from: store.parts.collectionName,
            localField: "partKey",
            foreignField: "_id",
            as: "part",
          },
        },
        { $set: { skuKey: { $toObjectId: { $first: "$part.skuId" } } } },
        {
          $lookup: {
            from: store.catalog.records.collectionName,
            localField: "skuKey",
            foreignField: "_id",
            as: "sku",
          },
        },
        {
          $set: {
            typeKey: { $toObjectId: { $first: "$sku.data.partTypeId" } },
          },
        },
        {
          $lookup: {
            from: store.catalog.records.collectionName,
            localField: "typeKey",
            foreignField: "_id",
            as: "type",
          },
        },
        {
          $group: {
            _id: {
              $ifNull: [
                { $first: "$type.name" },
                { $ifNull: [{ $first: "$part.skuCode" }, "بدون قطعهٔ مشخص"] },
              ],
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1, _id: 1 } },
      ])
      .toArray(),
    store.baskets
      .aggregate([
        { $match: scoped },
        {
          $group: {
            _id: { line: "$lineName", status: "$status" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.line": 1, "_id.status": 1 } },
      ])
      .toArray(),
    store.baskets.countDocuments({ $and: [scoped, { status: "handed_over" }] }),
    store.defects.countDocuments({
      $and: [
        scoped,
        {
          status: {
            $in: [
              "technical",
              "escalated",
              "replacing",
              "rework",
              "retest",
              "retest_failed",
            ],
          },
        },
      ],
    }),
    filter.lineId
      ? null
      : store.shipments.countDocuments({
          $and: [scopeQuery(grant), { status: "discrepancy" }],
        }),
    store.baskets
      .aggregate([
        { $match: { $and: [scoped, { status: "received" }] } },
        {
          $set: {
            unitKey: { $toObjectId: "$unitId" },
            routeKey: { $toObjectId: "$routingVersionId" },
          },
        },
        {
          $lookup: {
            from: store.positions.collectionName,
            localField: "unitKey",
            foreignField: "_id",
            as: "position",
          },
        },
        { $unwind: "$position" },
        {
          $lookup: {
            from: store.catalog.versions.collectionName,
            localField: "routeKey",
            foreignField: "_id",
            as: "routing",
          },
        },
        { $unwind: "$routing" },
        {
          $lookup: {
            from: store.final.collectionName,
            localField: "unitKey",
            foreignField: "_id",
            as: "final",
          },
        },
        {
          $match: {
            $expr: { $eq: ["$position.next", { $size: "$routing.steps" }] },
            "final.status": { $nin: ["passed", "packed", "rework"] },
          },
        },
        { $group: { _id: "$lineName", value: { $sum: 1 } } },
      ])
      .toArray(),
    grant.permissions.includes("finished:view")
      ? store.final
          .aggregate([
            { $match: { status: "packed" } },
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
                  ...(filter.lineId
                    ? [{ "unit.scope.lineId": filter.lineId }]
                    : []),
                ],
              },
            },
            { $count: "value" },
          ])
          .toArray()
      : [],
    !filter.lineId && grant.permissions.includes("inventory:view")
      ? store.shipments
          .aggregate([
            { $match: scopeQuery(grant) },
            { $group: { _id: null, value: { $sum: "$receivedCartons" } } },
          ])
          .toArray()
      : [],
    grant.permissions.includes("finished:view")
      ? finishedStockCount(store, grant, filter.lineId)
      : [],
    grant.permissions.includes("inventory:view")
      ? store.balances
          .aggregate([
            {
              $match: {
                account: { $in: ["receiving", "storage"] },
                ...scopeQuery(grant),
              },
            },
            { $group: { _id: null, value: { $sum: "$quantity" } } },
          ])
          .toArray()
      : [],
    dashboardDetails(
      store,
      grant,
      filter.lineId,
      filter.window ?? dayWindow(summaryDays),
    ),
  ]);
  return {
    production,
    quality,
    stations: grant.permissions.includes("assembly:view")
      ? details.queues
      : stations,
    defects,
    work,
    trendDays,
    defectDays,
    summaryDays,
    dayKeys: dayKeys(trendDays),
    details,
    finalByLine: readyForFinal,
    ...(filter.lineId && grant.permissions.includes("inventory:view")
      ? { sharedRawStock: cell(rawStock[0]?.value ?? 0) }
      : {}),
    ...(grant.permissions.includes("finished:view")
      ? {
          packed: packed[0]?.value ?? 0,
          finishedStock: finishedStock[0]?.value ?? 0,
        }
      : {}),
    ...(!filter.lineId && grant.permissions.includes("inventory:view")
      ? {
          receivedCartons: receivedCartons[0]?.value ?? 0,
          rawStock: cell(rawStock[0]?.value ?? 0),
        }
      : {}),
    actions: {
      waitingBaskets,
      openDefects,
      incomingIssues,
      readyForFinal: readyForFinal.reduce((sum, row) => sum + row.value, 0),
    },
  };
}

/** @param {Store} store @param {Grant} grant @param {string|null} lineId */
function finishedStockCount(store, grant, lineId) {
  /** @type {Doc[]} */
  const pipeline = [
    { $match: { $and: [scopeQuery(grant), { status: "placed" }] } },
    { $set: { members: stockMembers } },
  ];
  if (lineId) {
    pipeline.push(
      { $unwind: "$members" },
      { $set: { unitKey: { $toObjectId: "$members.unitId" } } },
      {
        $lookup: {
          from: store.imei.units.collectionName,
          localField: "unitKey",
          foreignField: "_id",
          as: "unit",
        },
      },
      { $match: { "unit.scope.lineId": lineId } },
      { $count: "value" },
    );
  } else {
    pipeline.push({
      $group: { _id: null, value: { $sum: { $size: "$members" } } },
    });
  }
  return store.finishedCartons.aggregate(pipeline).toArray();
}
