import express from "express";
import bwip from "@bwip-js/node";
import { appendAudit } from "../identity/audit.js";
import { assemblyStore } from "../assembly/store.js";
import {
  hasPermission,
  requirePermission,
  scopeKeys,
} from "../identity/permissions.js";
import { fields, objectId, pageInput, text } from "../identity/validation.js";
import { createRecord, lookup, missing, updateRecord } from "./records.js";
import { catalogStore, publicEntry } from "./store.js";
import {
  idText,
  invalid,
  kindInput,
  kinds,
  scopedKinds,
} from "./validation.js";
import { publicVersion, publishVersion, versionType } from "./versions.js";
import { masterOverview, versionUsage, workspaceRows } from "./workspace.js";

/** @typedef {Awaited<ReturnType<typeof import("../identity/sessions.js").identify>>} Actor */
/** @typedef {ReturnType<typeof import("../identity/store.js").identityStore>} IdentityStore */
/** @typedef {import("express").Request} Request */
/** @typedef {import("express").Response} Response */
/** @typedef {import("../identity/permissions.js").Scope} Scope */
/** @typedef {import("./store.js").Entry} Entry */
/** @typedef {import("./store.js").Revision} Revision */
/** @typedef {{ actor: import("../identity/store.js").User | null, module: string, action: string, correlationId: string }} AuditContext */

/** @param {Response} response @param {unknown} result @param {number} [status] */
const reply = (response, result, status = 200) =>
  response.status(status).json({ statusCode: status, message: "موفق", result });

/** @param {Actor} actor @param {string} action @param {Scope | null} scope */
function authorize(actor, action, scope = null) {
  if (scope === null && actor.grant.permissions.includes("master:" + action))
    return;
  requirePermission(actor.grant, "master:" + action, scope ?? {});
}

/** @param {Actor} actor */
function scopeFilter(actor) {
  if (actor.grant.organizationWide) return {};
  if (!actor.grant.scopes.some((scope) => scopeKeys.some((key) => scope[key])))
    return { $and: [{ _id: { $exists: false } }] };
  return {
    $or: actor.grant.scopes
      .map((scope) =>
        Object.fromEntries(
          scopeKeys
            .filter((key) => scope[key])
            .map((key) => ["scope." + key, scope[key]]),
        ),
      )
      .filter((rule) => Object.keys(rule).length),
  };
}

/**
 * @param {IdentityStore} identity
 * @param {(request: Request, response: Response) => Promise<Actor>} authenticate
 * @param {(response: Response,module: string,action: string) => AuditContext} event
 */
export function catalogRouter(identity, authenticate, event) {
  const store = catalogStore(identity.database);
  const operational = assemblyStore(identity.database);
  const router = express.Router();

  router.get("/kinds", async (request, response) => {
    const actor = await authenticate(request, response);
    authorize(actor, "view");
    reply(response, kinds);
  });

  router.get("/scope-options", async (request, response) => {
    const actor = await authenticate(request, response);
    requirePermission(actor.grant, "users:users");
    const data = await store.records
      .find({
        kind: { $in: ["branches", "warehouses", "lines", "stations"] },
        active: true,
      })
      .sort({ kind: 1, code: 1 })
      .toArray();
    reply(response, data.map(publicEntry));
  });

  router.get("/overview", async (request, response) => {
    const actor = await authenticate(request, response);
    authorize(actor, "view");
    reply(response, await masterOverview(operational, actor.grant));
  });

  router.get("/warehouse-zones", async (request, response) => {
    const actor = await authenticate(request, response);
    const warehouse = await lookup(
      store,
      "warehouses",
      idText(request.query.warehouseId),
    );
    if (!warehouse) throw missing();
    authorize(actor, "view", warehouse.scope);
    const zones = await store.records
      .aggregate([
        {
          $match: {
            kind: "locations",
            parentId: String(warehouse._id),
            ...scopeFilter(actor),
          },
        },
        { $set: { zone: { $arrayElemAt: [{ $split: ["$code", "-"] }, 0] } } },
        {
          $group: {
            _id: "$zone",
            count: { $sum: 1 },
            modelGroups: {
              $addToSet: { $ifNull: ["$data.allowedModelIds", []] },
            },
            partGroups: {
              $addToSet: { $ifNull: ["$data.allowedPartTypeIds", []] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    reply(
      response,
      zones.map((zone) => ({
        code: zone._id,
        count: zone.count,
        modelIds: [...new Set(zone.modelGroups.flat())],
        partTypeIds: [...new Set(zone.partGroups.flat())],
      })),
    );
  });

  router.get("/versions", async (request, response) => {
    const actor = await authenticate(request, response);
    authorize(actor, "view");
    const type = versionType(request.query.type);
    const modelId = idText(request.query.modelId);
    /** @type {import("mongodb").Filter<Revision>} */
    const filter = { type, modelId };
    if (type === "routing") {
      Object.assign(filter, scopeFilter(actor));
      if (request.query.lineId) filter.lineId = idText(request.query.lineId);
    }
    const { skip, size } = pageInput(request.query);
    const [data, count, current] = await Promise.all([
      store.versions
        .find(filter)
        .sort({ revision: -1, _id: -1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.versions.countDocuments(filter),
      request.query.workspace === "true" && type === "bom"
        ? store.versions.findOne(filter, { sort: { revision: -1, _id: -1 } })
        : null,
    ]);
    const usage = current
      ? await versionUsage(
          operational,
          actor.grant,
          data.map((item) => String(item._id)),
        )
      : null;
    reply(response, {
      data: data.map((item) => ({
        ...publicVersion(item),
        ...(usage ? { produced: usage.get(String(item._id)) } : {}),
      })),
      count,
      ...(request.query.workspace === "true"
        ? { current: current ? publicVersion(current) : null }
        : {}),
    });
  });

  router.get("/versions/:id", async (request, response) => {
    const actor = await authenticate(request, response);
    const version = await store.versions.findOne({
      _id: objectId(request.params.id),
    });
    if (
      !version ||
      (version.type === "routing" &&
        !hasPermission(actor.grant, "master:view", version.scope))
    )
      throw missing();
    authorize(actor, "view");
    reply(response, publicVersion(version));
  });

  router.post("/versions", async (request, response) => {
    event(response, "master", "version.publish");
    const actor = await authenticate(request, response);
    authorize(actor, "edit");
    const context = event(response, "master", "version.publish");
    const result = await identity.database.transaction(async (session) => {
      const version = publicVersion(
        await publishVersion(
          store,
          request.body,
          String(actor.user._id),
          session,
          (scope) => authorize(actor, "edit", scope),
        ),
      );
      await appendAudit(
        identity,
        context,
        { result: "success", entityId: version.id, after: version },
        session,
      );
      return version;
    });
    reply(response, result, 201);
  });

  /** @param {Entry} entry @param {Actor} actor @param {string} action */
  function authorizeEntry(entry, actor, action) {
    authorize(actor, action, scopedKinds.has(entry.kind) ? entry.scope : null);
  }

  router.get(["/:kind", "/:kind/export"], async (request, response) => {
    const actor = await authenticate(request, response);
    const exporting = request.path.endsWith("/export");
    const kind = kindInput(request.params.kind);
    authorize(actor, "view");
    if (exporting) authorize(actor, "pdf");
    const filter = /** @type {import("mongodb").Filter<Entry>} */ ({ kind });
    if (scopedKinds.has(kind)) Object.assign(filter, scopeFilter(actor));
    if (request.query.active === "true") filter.active = true;
    if (request.query.parentId)
      filter.parentId = idText(request.query.parentId);
    if (request.query.partTypeId !== undefined) {
      if (kind !== "skus") throw invalid("فیلتر نوع قطعه فقط برای قطعات است.");
      Object.assign(filter, {
        "data.partTypeId": idText(request.query.partTypeId),
      });
    }
    if (request.query.modelId !== undefined) {
      if (kind !== "stations")
        throw invalid("فیلتر مدل فقط برای ایستگاه‌ها است.");
      const modelId = idText(request.query.modelId);
      const routes =
        /** @type {{ steps: NonNullable<Revision["steps"]> }[]} */ (
          await store.versions
            .aggregate([
              { $match: { type: "routing", modelId } },
              { $sort: { lineId: 1, revision: -1 } },
              { $group: { _id: "$lineId", steps: { $first: "$steps" } } },
            ])
            .toArray()
        );
      filter._id = {
        $in: routes.flatMap(({ steps }) =>
          steps.map((step) => objectId(step.stationId)),
        ),
      };
    }
    if (request.query.q) {
      const query = new RegExp(
        text(request.query.q, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
      const suppliers =
        kind === "skus"
          ? await store.records
              .find(
                { kind: "suppliers", name: query },
                { projection: { _id: 1 } },
              )
              .toArray()
          : [];
      const search = {
        $or: [
          { code: query },
          { name: query },
          ...(suppliers.length
            ? [
                {
                  "data.supplierId": {
                    $in: suppliers.map((supplier) => String(supplier._id)),
                  },
                },
              ]
            : []),
        ],
      };
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, search];
        delete filter.$or;
      } else filter.$or = search.$or;
    }
    const { skip, size } = pageInput(request.query);
    const full = exporting && request.query.all === "true";
    const [data, count] = await Promise.all([
      store.records
        .find(filter)
        .sort({ code: 1, _id: 1 })
        .skip(full ? 0 : skip)
        .limit(full ? 5000 : size)
        .toArray(),
      store.records.countDocuments(filter),
    ]);
    if (full && count > 5000)
      throw invalid("برای تهیه PDF، فهرست را به حداکثر ۵۰۰۰ ردیف محدود کنید.");
    if (exporting)
      await appendAudit(identity, event(response, "master", "catalog.export"), {
        result: "success",
      });
    const details =
      request.query.workspace === "true" && data.length
        ? await workspaceRows(operational, actor.grant, data)
        : {};
    reply(response, {
      data: data.map((entry) => ({
        ...publicEntry(entry),
        ...(details[String(entry._id)]
          ? { workspace: details[String(entry._id)] }
          : {}),
      })),
      count,
    });
  });

  router.get("/:kind/:id/barcode", async (request, response) => {
    const actor = await authenticate(request, response);
    const record = await lookup(
      store,
      kindInput(request.params.kind),
      idText(request.params.id),
    );
    if (!record) throw missing();
    authorizeEntry(record, actor, "view");
    authorizeEntry(record, actor, "pdf");
    const barcode = record.parentId
      ? `${record.kind.toUpperCase()}:${record.parentId}:${record.code}`
      : record.code;
    const png = await bwip.toBuffer({
      bcid: "code128",
      text: barcode,
      scale: 2,
      height: 12,
      padding: 6,
    });
    response.type("png").send(png);
  });

  router.get("/:kind/:id", async (request, response) => {
    const actor = await authenticate(request, response);
    const record = await lookup(
      store,
      kindInput(request.params.kind),
      idText(request.params.id),
    );
    if (!record) throw missing();
    authorizeEntry(record, actor, "view");
    reply(response, publicEntry(record));
  });

  router.post("/:kind", async (request, response) => {
    event(response, "master", "catalog.create");
    const actor = await authenticate(request, response);
    authorize(actor, "create");
    const kind = kindInput(request.params.kind);
    const context = event(response, "master", "catalog.create");
    const body = fields(request.body);
    const result = await identity.database.transaction(async (session) => {
      const after = publicEntry(
        await createRecord(store, kind, request.body, session, (scope) =>
          authorize(actor, "create", scope),
        ),
      );
      if (kind === "models" && body.bom !== undefined) {
        const bom = publicVersion(
          await publishVersion(
            store,
            {
              type: "bom",
              modelId: after.id,
              lines: body.bom,
              description: "فهرست اولیهٔ مدل",
            },
            String(actor.user._id),
            session,
            (scope) => authorize(actor, "edit", scope),
          ),
        );
        await appendAudit(
          identity,
          { ...context, action: "version.publish" },
          { result: "success", entityId: bom.id, after: bom },
          session,
        );
      }
      await appendAudit(
        identity,
        context,
        { result: "success", entityId: after.id, after },
        session,
      );
      return after;
    });
    reply(response, result, 201);
  });

  router.patch("/:kind/:id", async (request, response) => {
    event(response, "master", "catalog.update");
    const actor = await authenticate(request, response);
    const kind = kindInput(request.params.kind);
    authorize(actor, kind === "stations" ? "settings" : "edit");
    const id = idText(request.params.id);
    const context = event(response, "master", "catalog.update");
    const result = await identity.database.transaction(async (session) => {
      const current = await lookup(store, kind, id, session);
      if (!current) throw missing();
      authorize(
        actor,
        kind === "stations" ? "settings" : "edit",
        current.scope,
      );
      const after = publicEntry(
        await updateRecord(store, current, request.body, session),
      );
      await appendAudit(
        identity,
        context,
        {
          result: "success",
          entityId: id,
          before: publicEntry(current),
          after,
        },
        session,
      );
      return after;
    });
    reply(response, result);
  });

  return router;
}
