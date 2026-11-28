import { Decimal128 } from "mongodb";
import { amountText, minor } from "./amounts.js";
import { balancePipeline, scopeQuery } from "./queries.js";

const zero = Decimal128.fromString("0");
/** @typedef {{_id:string, warehouse:Decimal128, transit:Decimal128, line:Decimal128}} PartTotals */
/** @typedef {{_id:string, name:string, cartons:number, warehouse:Decimal128, line:Decimal128}} SupplierTotals */
/** @typedef {{parts:PartTotals[], suppliers:SupplierTotals[]}} SummaryTotals */

/** @param {ReturnType<typeof import("./store.js").inventoryStore>} store
 * @param {ReturnType<typeof import("../catalog/store.js").catalogStore>} catalog
 * @param {import("../identity/permissions.js").Grant} grant
 * @param {string|undefined} warehouseId
 * @param {RegExp|undefined} search
 */
export async function inventorySummary(
  store,
  catalog,
  grant,
  warehouseId,
  search,
) {
  const [summary] = /** @type {SummaryTotals[]} */ (
    await store.balances
      .aggregate([
        ...balancePipeline(
          { ...scopeQuery(grant), ...(warehouseId ? { warehouseId } : {}) },
          search,
        ),
        {
          $project: {
            cartonId: 1,
            skuId: 1,
            supplierId: 1,
            supplierName: 1,
            warehouse: {
              $cond: [
                { $in: ["$account", ["receiving", "storage"]] },
                "$quantity",
                zero,
              ],
            },
            transit: { $literal: zero },
            line: { $literal: zero },
          },
        },
        {
          $unionWith: {
            coll: store.custody.collectionName,
            pipeline: [
              ...balancePipeline(
                {
                  ...scopeQuery(grant, ["warehouseScope", "lineScope"]),
                  ...(warehouseId ? { warehouseId } : {}),
                  $and: [
                    {
                      $or: [
                        { transit: { $gt: zero } },
                        { line: { $gt: zero } },
                      ],
                    },
                  ],
                },
                search,
                true,
              ),
              {
                $project: {
                  cartonId: 1,
                  skuId: 1,
                  supplierId: 1,
                  supplierName: 1,
                  transit: 1,
                  line: 1,
                  warehouse: { $literal: zero },
                },
              },
            ],
          },
        },
        {
          $group: {
            _id: "$cartonId",
            skuId: { $first: "$skuId" },
            supplierId: { $first: "$supplierId" },
            supplierName: { $first: "$supplierName" },
            warehouse: { $sum: "$warehouse" },
            transit: { $sum: "$transit" },
            line: { $sum: "$line" },
          },
        },
        {
          $facet: {
            suppliers: [
              {
                $group: {
                  _id: "$supplierId",
                  name: { $first: "$supplierName" },
                  cartons: { $sum: 1 },
                  warehouse: { $sum: "$warehouse" },
                  line: { $sum: "$line" },
                },
              },
            ],
            parts: [
              { $set: { skuKey: { $toObjectId: "$skuId" } } },
              {
                $lookup: {
                  from: catalog.records.collectionName,
                  localField: "skuKey",
                  foreignField: "_id",
                  as: "sku",
                },
              },
              { $unwind: "$sku" },
              {
                $group: {
                  _id: "$sku.data.partTypeId",
                  warehouse: { $sum: "$warehouse" },
                  transit: { $sum: "$transit" },
                  line: { $sum: "$line" },
                },
              },
            ],
          },
        },
      ])
      .toArray()
  );
  const partAmounts = new Map(
    (summary?.parts ?? []).map((row) => [row._id, row]),
  );
  const supplierAmounts = new Map(
    (summary?.suppliers ?? []).map((row) => [row._id, row]),
  );
  const showZero = grant.organizationWide && !warehouseId && !search;
  /** @type {import("mongodb").Filter<import("../catalog/store.js").Entry>[]} */
  const conditions = [
    { kind: "partTypes", active: true, "data.serialTracking": true },
  ];
  if (showZero) conditions.push({ kind: "suppliers" });
  const records = await catalog.records
    .find({ $or: conditions })
    .sort({ code: 1 })
    .toArray();
  const parts = records
    .filter((row) => row.kind === "partTypes")
    .flatMap((row) => {
      const id = String(row._id);
      const totals = partAmounts.get(id);
      if (!totals && !showZero) return [];
      const line = minor(totals?.line?.toString() ?? "0");
      const minimum =
        typeof row.data.minLineStock === "number" ? row.data.minLineStock : 0;
      return [
        {
          id,
          code: row.code,
          name: row.name,
          warehouse: amountText(minor(totals?.warehouse?.toString() ?? "0")),
          transit: amountText(minor(totals?.transit?.toString() ?? "0")),
          line: amountText(line),
          minimum,
          low: line < minor(String(minimum)),
        },
      ];
    });
  for (const row of records) {
    const id = String(row._id);
    if (row.kind === "suppliers" && !supplierAmounts.has(id))
      supplierAmounts.set(id, {
        _id: id,
        name: row.name,
        cartons: 0,
        warehouse: zero,
        line: zero,
      });
  }
  const suppliers = [...supplierAmounts.values()]
    .map((row) => ({
      id: row._id,
      name: row.name,
      cartons: row.cartons,
      warehouse: amountText(minor(row.warehouse.toString())),
      line: amountText(minor(row.line.toString())),
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "fa"));
  return { parts, suppliers };
}
