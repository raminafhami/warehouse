import express from "express";
import bwip from "@bwip-js/node";
import { assemblyStore } from "../assembly/store.js";
import { conflict, missing } from "../assembly/workflow.js";
import { ApiError } from "../http-error.js";
import { appendAudit } from "../identity/audit.js";
import { dayWindow } from "../insights/calendar.js";
import { transactionCommands } from "../identity/commands.js";
import { hasPermission, requirePermission } from "../identity/permissions.js";
import { fields, objectId, pageInput } from "../identity/validation.js";
import { publicRow } from "../imei/store.js";
import { filterSearch, scopeQuery } from "../inventory/queries.js";
import {
  cartonActions,
  changeCarton,
  createCarton,
  loadCarton,
} from "./cartons.js";
import {
  changeQuality,
  loadQuality,
  qualityActions,
  qualityDetail,
} from "./quality.js";
import { stockMembers } from "./store.js";

/** @typedef {import("../identity/commands.js").Identity} Identity */
/** @typedef {import("../identity/commands.js").Actor} Actor */
/** @typedef {import("../identity/commands.js").AuditContext} AuditContext */
/** @typedef {import("../identity/permissions.js").Scope} Scope */

/** @param {express.Response} res @param {unknown} result */
function reply(res, result) {
  res.json({ statusCode: 200, message: "موفق", result });
}
/** @param {Actor} actor @param {string} permission */
function gate(actor, permission) {
  if (!actor.grant.permissions.includes(permission))
    throw new ApiError(403, "FORBIDDEN", "دسترسی به این بخش مجاز نیست.");
}
/** @param {express.Response} res @param {string} code */
async function barcode(res, code) {
  res
    .type("png")
    .set("Cache-Control", "private, no-store")
    .set("X-Content-Type-Options", "nosniff")
    .send(
      await bwip.toBuffer({
        bcid: "code128",
        text: code,
        scale: 3,
        height: 12,
      }),
    );
}
/** @param {{_id:import("mongodb").ObjectId}} row @param {Scope} scope */
function result(row, scope) {
  return {
    id: String(row._id),
    scopes: [scope],
    output: publicRow(row),
    audit: publicRow(row),
  };
}

/** @param {Identity} identity @param {(request:express.Request,response:express.Response)=>Promise<Actor>} authenticate @param {(response:express.Response,module:string,action:string)=>AuditContext} audit */
export function qualityRouter(identity, authenticate, audit) {
  const store = assemblyStore(identity.database),
    router = express.Router();
  const command = transactionCommands(
    identity,
    store.assemblyCommands,
    authenticate,
    audit,
    "finalQc",
    conflict,
  );
  router.get("/", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finalQc:view");
    const { skip, size } = pageInput(req.query);
    const q = req.query.q ? filterSearch(req.query.q) : null;
    const modelId = req.query.modelId
      ? String(objectId(req.query.modelId))
      : undefined;
    const filtered = {
      ...(modelId ? { modelId } : {}),
      ...(q
        ? { $or: [{ unitCode: q }, { "unit.numbers": q }, { lineName: q }] }
        : {}),
    };
    const view =
      req.query.view === "packing"
        ? { qualityStatus: { $in: ["passed", "packed"] } }
        : req.query.view === "testing"
          ? { qualityStatus: { $in: ["testing", "rework"] } }
          : {};
    const [data] = await store.baskets
      .aggregate([
        { $match: { status: "received", ...scopeQuery(actor.grant) } },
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
        { $match: { "unit.state": "allocated" } },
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
            as: "route",
          },
        },
        { $unwind: "$route" },
        {
          $lookup: {
            from: store.final.collectionName,
            localField: "unitKey",
            foreignField: "_id",
            as: "final",
          },
        },
        { $unwind: { path: "$final", preserveNullAndEmptyArrays: true } },
        {
          $match: {
            $or: [
              { "final.status": "rework" },
              { $expr: { $eq: ["$position.next", { $size: "$route.steps" }] } },
            ],
          },
        },
        { $set: { qualityStatus: { $ifNull: ["$final.status", "testing"] } } },
        {
          $facet: {
            models: [
              { $group: { _id: "$modelId", name: { $first: "$modelName" } } },
              { $sort: { name: 1 } },
              { $project: { _id: 0, id: "$_id", name: 1 } },
            ],
            statuses: [
              { $match: filtered },
              { $group: { _id: "$qualityStatus", count: { $sum: 1 } } },
            ],
            packedToday: [
              { $match: { "final.packedAt": dayWindow(1) } },
              { $count: "value" },
            ],
            count: [{ $match: { ...filtered, ...view } }, { $count: "value" }],
            items: [
              { $match: { ...filtered, ...view } },
              { $sort: { receivedAt: -1, _id: -1 } },
              { $skip: skip },
              { $limit: size },
              {
                $project: {
                  _id: 0,
                  id: "$unitId",
                  code: "$unitCode",
                  modelName: 1,
                  colorName: 1,
                  lineName: 1,
                  status: "$qualityStatus",
                  imei: { $first: "$unit.numbers" },
                },
              },
            ],
          },
        },
      ])
      .toArray();
    reply(res, {
      items: data?.items ?? [],
      models: data?.models ?? [],
      count: data?.count[0]?.value ?? 0,
      packedToday: data?.packedToday[0]?.value ?? 0,
      statuses: Object.fromEntries(
        (data?.statuses ?? []).map(
          (/** @type {{_id:string,count:number}} */ row) => [
            row._id,
            row.count,
          ],
        ),
      ),
    });
  });
  router.get("/recent", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finalQc:view");
    const print = req.query.print === "true";
    if (print) gate(actor, "finalQc:pdf");
    const { skip, size } = print
      ? { skip: 0, size: 500 }
      : pageInput(req.query);
    const filter = {
      ...scopeQuery(actor.grant),
      qcPassedAt: { $type: /** @type {const} */ ("date") },
    };
    const [units, count] = await Promise.all([
      store.imei.units
        .find(filter)
        .sort({ qcPassedAt: -1, _id: -1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.imei.units.countDocuments(filter),
    ]);
    const ids = units.map((row) => row._id);
    const [records, approvals] = await Promise.all([
      store.final.find({ _id: { $in: ids } }).toArray(),
      store.imei.history
        .find({ entityId: { $in: ids.map(String) }, action: "unit.final-qc" })
        .sort({ at: -1 })
        .toArray(),
    ]);
    const actors = await identity.users
      .find(
        {
          _id: {
            $in: [...new Set(approvals.map((row) => row.actorId))].map(
              objectId,
            ),
          },
        },
        { projection: { name: 1 } },
      )
      .toArray();
    const names = new Map(actors.map((row) => [String(row._id), row.name]));
    const finalById = new Map(records.map((row) => [String(row._id), row]));
    if (print)
      await appendAudit(identity, audit(res, "finalQc", "finalQc.pdf"), {
        result: "success",
        after: { count: units.length },
      });
    reply(res, {
      count,
      items: units.map((row) => {
        const id = String(row._id);
        const final = finalById.get(id);
        const actorId = approvals.find(
          (entry) => entry.entityId === id,
        )?.actorId;
        return {
          id,
          numbers: row.numbers,
          modelName: row.modelName,
          qcPassedAt: row.qcPassedAt,
          packedAt: final?.packedAt,
          approver: actorId ? names.get(actorId) : undefined,
          hamtaStatus: row.hamtaStatus,
          status: final?.status ?? "passed",
        };
      }),
    });
  });
  router.get("/:id", async (req, res) => {
    const actor = await authenticate(req, res);
    const data = await loadQuality(store, req.params.id);
    const access = Object.fromEntries(
      Object.entries(qualityActions).map(([action, permission]) => [
        action,
        hasPermission(actor.grant, permission, data.unit.scope),
      ]),
    );
    reply(res, { ...(await qualityDetail(store, data, actor)), access });
  });
  router.get("/:id/label/:slot", async (req, res) => {
    const actor = await authenticate(req, res);
    const data = await loadQuality(store, req.params.id);
    requirePermission(actor.grant, "finalQc:create", data.unit.scope);
    const slot = Number(req.params.slot);
    const code =
      Number.isInteger(slot) && slot >= 1
        ? data.unit.numbers[slot - 1]
        : undefined;
    if (
      !code ||
      !data.unit.qcPassedAt ||
      data.record?.labelPairId !== data.unit.pairId
    )
      throw missing();
    await barcode(res, code);
  });
  for (const action of /** @type {(keyof typeof qualityActions)[]} */ (
    Object.keys(qualityActions)
  )) {
    router.post(
      "/:id/" + action,
      command(
        "final." + action,
        qualityActions[action],
        async (actor, req, session) => {
          const data = await loadQuality(store, req.params.id, session);
          return result(
            await changeQuality(
              store,
              data,
              action,
              actor,
              fields(req.body),
              session,
            ),
            data.unit.scope,
          );
        },
      ),
    );
  }
  return router;
}

/** @param {Identity} identity @param {(request:express.Request,response:express.Response)=>Promise<Actor>} authenticate @param {(response:express.Response,module:string,action:string)=>AuditContext} audit */
export function finishedRouter(identity, authenticate, audit) {
  const store = assemblyStore(identity.database),
    router = express.Router();
  const command = transactionCommands(
    identity,
    store.assemblyCommands,
    authenticate,
    audit,
    "finished",
    conflict,
  );
  router.get("/options", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finished:view");
    const [warehouses, models, colors] = await Promise.all([
      store.catalog.records
        .find({
          kind: "warehouses",
          active: true,
          "data.purpose": "finished",
          ...scopeQuery(actor.grant),
        })
        .sort({ name: 1 })
        .toArray(),
      store.catalog.records
        .find({ kind: "models", active: true })
        .sort({ name: 1 })
        .toArray(),
      store.catalog.records
        .find({ kind: "colors", active: true })
        .sort({ name: 1 })
        .toArray(),
    ]);
    reply(res, {
      warehouses: warehouses.map((row) => ({
        id: String(row._id),
        name: row.name,
        canCreate: hasPermission(actor.grant, "finished:create", row.scope),
      })),
      models: models.map((row) => ({
        id: String(row._id),
        name: row.name,
        colorIds: row.data.colorIds,
      })),
      colors: colors.map((row) => ({ id: String(row._id), name: row.name })),
    });
  });
  router.get("/cartons", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finished:view");
    const print = req.query.print === "true";
    if (print) gate(actor, "finished:pdf");
    const { skip, size } = print
      ? { skip: 0, size: 500 }
      : pageInput(req.query);
    const q = req.query.q ? filterSearch(req.query.q) : null;
    const states =
      req.query.tab === "stock"
        ? ["placed"]
        : req.query.tab === "placement"
          ? ["closed", "placed"]
          : req.query.tab === "packing"
            ? ["open", "closed"]
            : ["open"];
    const filter = {
      $and: [
        scopeQuery(actor.grant),
        {
          status: {
            $in: /** @type {import("./store.js").Carton["status"][]} */ (
              states
            ),
          },
        },
        q
          ? req.query.by === "imei"
            ? { "members.numbers": q }
            : { code: q }
          : {},
      ],
    };
    if (req.query.tab === "stock") {
      const [stock] = await store.finishedCartons
        .aggregate([
          { $match: { status: "placed", ...scopeQuery(actor.grant) } },
          {
            $set: {
              originalCount: { $size: "$members" },
              members: stockMembers,
            },
          },
          { $match: { ...filter, "members.0": { $exists: true } } },
          {
            $facet: {
              rows: [
                { $sort: { _id: -1 } },
                { $skip: skip },
                { $limit: size },
                {
                  $set: {
                    unitIds: {
                      $map: {
                        input: "$members.unitId",
                        as: "id",
                        in: { $toObjectId: "$$id" },
                      },
                    },
                  },
                },
                {
                  $lookup: {
                    from: store.final.collectionName,
                    localField: "unitIds",
                    foreignField: "_id",
                    pipeline: [
                      { $match: { distributionOrderId: { $exists: true } } },
                      { $count: "value" },
                    ],
                    as: "allocation",
                  },
                },
                {
                  $set: {
                    allocatedCount: {
                      $ifNull: [{ $first: "$allocation.value" }, 0],
                    },
                  },
                },
                { $unset: ["unitIds", "allocation"] },
              ],
              count: [{ $count: "value" }],
            },
          },
        ])
        .toArray();
      if (print)
        await appendAudit(
          identity,
          audit(res, "finished", "finished.stock.pdf"),
          { result: "success", after: { count: stock?.rows.length ?? 0 } },
        );
      reply(res, {
        items: (stock?.rows ?? []).map(publicRow),
        count: stock?.count[0]?.value ?? 0,
        canPrint:
          (stock?.rows ?? []).length > 0 &&
          stock?.rows.every((/** @type {import("./store.js").Carton} */ row) =>
            hasPermission(actor.grant, "finished:pdf", row.scope),
          ),
      });
      return;
    }
    const [rows, count] = await Promise.all([
      store.finishedCartons
        .find(filter)
        .sort({ _id: -1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.finishedCartons.countDocuments(filter),
    ]);
    reply(res, {
      items: rows.map(publicRow),
      count,
      canPrint:
        rows.length > 0 &&
        rows.every((row) =>
          hasPermission(actor.grant, "finished:pdf", row.scope),
        ),
    });
  });
  router.get("/stock-summary", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finished:view");
    const [stats] = await store.finishedCartons
      .aggregate([
        { $match: scopeQuery(actor.grant) },
        {
          $facet: {
            stock: [
              { $match: { status: "placed" } },
              { $set: { remaining: { $size: stockMembers } } },
              { $match: { remaining: { $gt: 0 } } },
              {
                $group: {
                  _id: "$modelId",
                  name: { $first: "$modelName" },
                  count: { $sum: "$remaining" },
                  cartons: { $sum: 1 },
                },
              },
              { $sort: { name: 1 } },
            ],
            pending: [
              { $match: { status: { $in: ["open", "closed"] } } },
              { $count: "count" },
            ],
          },
        },
      ])
      .toArray();
    reply(res, {
      models: stats?.stock ?? [],
      pending: stats?.pending[0]?.count ?? 0,
    });
  });
  router.get("/warehouse-map", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finished:view");
    const scope = scopeQuery(actor.grant);
    const warehouses = await store.catalog.records
      .find(
        {
          kind: "warehouses",
          active: true,
          "data.purpose": "finished",
          ...scope,
        },
        { projection: { name: 1 } },
      )
      .sort({ name: 1 })
      .toArray();
    const warehouseIds = warehouses.map((row) => String(row._id));
    const [locations, cartons] = await Promise.all([
      store.catalog.records
        .find(
          { kind: "locations", active: true, parentId: { $in: warehouseIds } },
          { projection: { code: 1, parentId: 1 } },
        )
        .sort({ code: 1 })
        .toArray(),
      store.finishedCartons
        .aggregate([
          {
            $match: {
              ...scope,
              status: "placed",
              "scope.warehouseId": { $in: warehouseIds },
            },
          },
          {
            $project: {
              code: 1,
              modelName: 1,
              colorName: 1,
              locationId: 1,
              count: { $size: stockMembers },
            },
          },
          { $match: { count: { $gt: 0 } } },
        ])
        .toArray(),
    ]);
    reply(res, {
      warehouses: warehouses.map(publicRow),
      locations: locations.map(publicRow),
      cartons: cartons.map(
        ({ _id, code, locationId, count, modelName, colorName }) => ({
          id: String(_id),
          code,
          locationId,
          count,
          modelName,
          colorName,
        }),
      ),
    });
  });
  router.get("/packing-queue", async (req, res) => {
    const actor = await authenticate(req, res);
    gate(actor, "finished:view");
    const warehouses = await store.catalog.records
      .find({
        kind: "warehouses",
        active: true,
        "data.purpose": "finished",
        ...scopeQuery(actor.grant),
      })
      .project({ "scope.branchId": 1 })
      .toArray();
    if (!warehouses.length) return reply(res, []);
    const branches = [
      ...new Set(warehouses.map(({ scope }) => scope?.branchId ?? null)),
    ];
    const groups = await store.final
      .aggregate([
        { $match: { status: "packed", cartonId: { $exists: false } } },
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
            "unit.state": "allocated",
            "unit.qcPassedAt": { $exists: true },
            "unit.imeiError": { $exists: false },
            "unit.scope.branchId": { $in: branches },
            $expr: { $eq: ["$labelPairId", "$unit.pairId"] },
          },
        },
        { $set: { orderKey: { $toObjectId: "$unit.orderId" } } },
        {
          $lookup: {
            from: store.imei.orders.collectionName,
            localField: "orderKey",
            foreignField: "_id",
            as: "order",
          },
        },
        { $unwind: "$order" },
        {
          $group: {
            _id: { modelId: "$order.modelId", colorId: "$order.colorId" },
            modelName: { $first: "$order.modelName" },
            colorName: { $first: "$order.colorName" },
            count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            modelId: "$_id.modelId",
            colorId: "$_id.colorId",
            modelName: 1,
            colorName: 1,
            count: 1,
          },
        },
        { $sort: { modelName: 1, colorName: 1, modelId: 1, colorId: 1 } },
      ])
      .toArray();
    reply(res, groups);
  });
  router.get("/cartons/:id", async (req, res) => {
    const actor = await authenticate(req, res),
      carton = await loadCarton(store, req.params.id);
    requirePermission(actor.grant, "finished:view", carton.scope);
    const locations = await store.catalog.records
      .find({
        kind: "locations",
        active: true,
        "scope.warehouseId": carton.scope.warehouseId,
      })
      .sort({ code: 1 })
      .toArray();
    const access = Object.fromEntries(
      Object.entries(cartonActions).map(([action, permission]) => [
        action,
        hasPermission(actor.grant, permission, carton.scope),
      ]),
    );
    reply(res, {
      carton: publicRow(carton),
      locations: locations.map((row) => ({
        id: String(row._id),
        name: row.name,
        code: row.code,
      })),
      access,
    });
  });
  router.get("/cartons/:id/label", async (req, res) => {
    const actor = await authenticate(req, res),
      carton = await loadCarton(store, req.params.id);
    requirePermission(actor.grant, "finished:create", carton.scope);
    if (
      !carton.labelVersion ||
      (carton.status === "open" && carton.labelVersion !== carton.version)
    )
      throw missing();
    await barcode(res, carton.code);
  });
  router.post(
    "/cartons",
    command(
      "finished.create",
      "finished:create",
      async (actor, req, session) => {
        const row = await createCarton(store, actor, fields(req.body), session);
        return result(row, row.scope);
      },
    ),
  );
  for (const action of /** @type {(keyof typeof cartonActions)[]} */ (
    Object.keys(cartonActions)
  )) {
    router.post(
      "/cartons/:id/" + action,
      command(
        "finished." + action,
        cartonActions[action],
        async (actor, req, session) => {
          const row = await changeCarton(
            store,
            await loadCarton(store, req.params.id, session),
            action,
            actor,
            fields(req.body),
            session,
          );
          return result(row, row.scope);
        },
      ),
    );
  }
  return router;
}
