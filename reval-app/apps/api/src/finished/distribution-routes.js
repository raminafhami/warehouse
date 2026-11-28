import express from "express";
import { assemblyStore } from "../assembly/store.js";
import { conflict } from "../assembly/workflow.js";
import { ApiError } from "../http-error.js";
import { transactionCommands } from "../identity/commands.js";
import { hasPermission, requirePermission } from "../identity/permissions.js";
import { fields, pageInput } from "../identity/validation.js";
import { publicRow } from "../imei/store.js";
import { scopeQuery } from "../inventory/queries.js";
import {
  availablePhones,
  changeDealer,
  changeOrder,
  createDealer,
  createOrder,
  loadOrder,
  orderActions,
} from "./distribution.js";
import { distributionStatuses } from "./store.js";

/** @typedef {import("../identity/commands.js").Actor} Actor */
/** @typedef {import("../identity/commands.js").AuditContext} AuditContext */
/** @typedef {import("../identity/commands.js").Identity} Identity */

/** @param {express.Response} res @param {unknown} result */
function reply(res, result) {
  res
    .set("Cache-Control", "private, no-store")
    .json({ statusCode: 200, message: "موفق", result });
}

/** @param {Identity} identity @param {(request:express.Request,response:express.Response)=>Promise<Actor>} authenticate @param {(response:express.Response,module:string,action:string)=>AuditContext} audit */
export function distributionRouter(identity, authenticate, audit) {
  const router = express.Router();
  const store = assemblyStore(identity.database);
  const command = transactionCommands(
    identity,
    store.assemblyCommands,
    authenticate,
    audit,
    "distribution",
    conflict,
  );
  /** @param {express.Request} req @param {express.Response} res */
  async function reader(req, res) {
    const actor = await authenticate(req, res);
    if (!actor.grant.permissions.includes("distribution:view"))
      throw new ApiError(403, "FORBIDDEN", "دسترسی به توزیع مجاز نیست.");
    return actor;
  }
  /** @param {import("./store.js").Dealer | import("./store.js").DistributionOrder} row */
  function result(row) {
    return {
      id: String(row._id),
      output: publicRow(row),
      scopes: [row.scope],
      audit: {
        code: row.code,
        version: row.version,
        ...("status" in row
          ? { status: row.status, exitCode: row.exitCode }
          : { active: row.active }),
      },
    };
  }

  router.get("/options", async (req, res) => {
    const { grant } = await reader(req, res);
    const [warehouses, models, dealers] = await Promise.all([
      store.catalog.records
        .find({
          kind: "warehouses",
          active: true,
          "data.purpose": "finished",
          ...scopeQuery(grant),
        })
        .sort({ name: 1 })
        .toArray(),
      store.catalog.records
        .find({ kind: "models", active: true })
        .sort({ name: 1 })
        .toArray(),
      store.dealers
        .find(
          { active: true, ...scopeQuery(grant) },
          { projection: { name: 1, code: 1, scope: 1 } },
        )
        .sort({ name: 1 })
        .toArray(),
    ]);
    reply(res, {
      warehouses: warehouses.map((row) => ({
        id: String(row._id),
        name: row.name,
        canCreate: hasPermission(grant, "distribution:create", row.scope),
      })),
      models: models.map((row) => ({ id: String(row._id), name: row.name })),
      dealers: dealers.map((row) => ({
        id: String(row._id),
        name: row.name,
        code: row.code,
        warehouseId: row.scope.warehouseId,
      })),
    });
  });
  router.get("/dealers", async (req, res) => {
    const { grant } = await reader(req, res);
    const { skip, size } = pageInput(req.query);
    const filter = scopeQuery(grant);
    const [rows, count] = await Promise.all([
      store.dealers
        .find(filter)
        .sort({ _id: -1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.dealers.countDocuments(filter),
    ]);
    reply(res, {
      items: rows.map((row) => ({
        ...publicRow(row),
        canEdit: hasPermission(grant, "distribution:edit", row.scope),
      })),
      count,
    });
  });
  router.get("/orders", async (req, res) => {
    const { grant } = await reader(req, res);
    const { skip, size } = pageInput(req.query);
    const filter = {
      ...scopeQuery(grant),
      status: { $in: distributionStatuses },
    };
    const [rows, count] = await Promise.all([
      store.distributionOrders
        .find(filter)
        .sort({ _id: -1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.distributionOrders.countDocuments(filter),
    ]);
    reply(res, { items: rows.map(publicRow), count });
  });
  router.get("/orders/:id", async (req, res) => {
    const { grant } = await reader(req, res);
    const order = await loadOrder(store, req.params.id);
    requirePermission(grant, "distribution:view", order.scope);
    reply(res, {
      order: publicRow(order),
      access: Object.fromEntries(
        Object.entries(orderActions).map(([action, permission]) => [
          action,
          hasPermission(grant, permission, order.scope),
        ]),
      ),
    });
  });
  router.get("/orders/:id/available", async (req, res) => {
    const { grant } = await reader(req, res);
    const order = await loadOrder(store, req.params.id);
    requirePermission(grant, "distribution:transfer", order.scope);
    if (order.status !== "requested")
      throw conflict("سفارش در انتظار تخصیص نیست.");
    const { skip, size } = pageInput(req.query);
    const [page] = await store.finishedCartons
      .aggregate([
        ...availablePhones(store, order),
        { $sort: { cartonCode: 1, unitId: 1 } },
        {
          $facet: {
            items: [{ $skip: skip }, { $limit: size }],
            count: [{ $count: "value" }],
          },
        },
      ])
      .toArray();
    reply(res, { items: page.items, count: page.count[0]?.value ?? 0 });
  });
  router.post(
    "/dealers",
    command(
      "distribution.dealer.create",
      "distribution:create",
      async (actor, req, session) =>
        result(await createDealer(store, actor, fields(req.body), session)),
    ),
  );
  router.post(
    "/dealers/:id/status",
    command(
      "distribution.dealer.status",
      "distribution:edit",
      async (actor, req, session) =>
        result(
          await changeDealer(
            store,
            actor,
            req.params.id,
            fields(req.body),
            session,
          ),
        ),
    ),
  );
  router.post(
    "/orders",
    command(
      "distribution.order.create",
      "distribution:create",
      async (actor, req, session) =>
        result(await createOrder(store, actor, fields(req.body), session)),
    ),
  );
  for (const action of /** @type {(keyof typeof orderActions)[]} */ (
    Object.keys(orderActions)
  )) {
    router.post(
      "/orders/:id/" + action,
      command(
        "distribution.order." + action,
        orderActions[action],
        async (actor, req, session) => {
          const order = await loadOrder(store, req.params.id, session);
          return result(
            await changeOrder(
              store,
              order,
              actor,
              action,
              fields(req.body),
              session,
            ),
          );
        },
      ),
    );
  }
  return router;
}
