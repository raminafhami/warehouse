import { Buffer } from "node:buffer";
import bwip from "@bwip-js/node";
import express from "express";
import { ObjectId } from "mongodb";
import { catalogStore } from "../catalog/store.js";
import { appendAudit } from "../identity/audit.js";
import {
  hasPermission,
  requirePermission,
  scopeKeys,
} from "../identity/permissions.js";
import { fields, objectId, pageInput, text } from "../identity/validation.js";
import { amountText, decimal, minor } from "../inventory/amounts.js";
import { maxWaybillBytes, parseWaybill, saveWaybill } from "./files.js";
import {
  absent,
  assertOpen,
  createShipment,
  removeCarton,
  planPalletPlacement,
  scanCarton,
  scanPallet,
  touchShipment,
  violation,
} from "./operations.js";
import { receiveShipment, resolveDiscrepancy } from "./receipt.js";
import {
  publicCarton,
  publicPallet,
  publicReceipt,
  publicShipment,
  shipmentStore,
} from "./store.js";

/** @typedef {Awaited<ReturnType<typeof import("../identity/sessions.js").identify>>} Actor */
/** @typedef {ReturnType<typeof import("../identity/store.js").identityStore>} IdentityStore */
/** @typedef {import("./store.js").Shipment} Shipment */
/** @typedef {import("express").Request} Request */
/** @typedef {import("express").Response} Response */
/** @typedef {{ actor: import("../identity/store.js").User | null, module: string, action: string, correlationId: string }} AuditContext */
/** @typedef {(shipment: Shipment, request: Request, session: import("mongodb").ClientSession, actor: Actor) => Promise<{output: object, audit?: object, replayed?: boolean}>} Action */

/** @param {Response} response @param {unknown} result @param {number} [status] */
const reply = (response, result, status = 200) =>
  response.status(status).json({ statusCode: status, message: "موفق", result });

/**
 * @param {IdentityStore} identity
 * @param {(request: Request,response: Response) => Promise<Actor>} authenticate
 * @param {(response: Response,module: string,action: string) => AuditContext} event
 */
export function shipmentsRouter(identity, authenticate, event) {
  const store = shipmentStore(identity.database);
  const catalog = catalogStore(identity.database);
  const router = express.Router();

  /** @param {Actor} actor @param {string} permission */
  function requireModule(actor, permission) {
    if (!actor.grant.permissions.includes("shipments:" + permission))
      requirePermission(actor.grant, "shipments:" + permission);
  }

  /**
   * @param {ObjectId} id @param {Actor} actor @param {string} permission
   * @param {import("mongodb").ClientSession} [session]
   */
  async function load(id, actor, permission, session) {
    requireModule(actor, permission);
    const shipment = await store.shipments.findOne({ _id: id }, { session });
    if (!shipment) throw absent();
    requirePermission(actor.grant, "shipments:" + permission, shipment.scope);
    return shipment;
  }

  router.get("/options", async (request, response) => {
    const actor = await authenticate(request, response);
    requireModule(actor, "create");
    const warehouses = (
      await catalog.records
        .find({ kind: "warehouses", active: true })
        .sort({ code: 1 })
        .toArray()
    ).filter((warehouse) =>
      hasPermission(actor.grant, "shipments:create", warehouse.scope),
    );
    const suppliers = warehouses.length
      ? await catalog.records
          .find({ kind: "suppliers", active: true })
          .sort({ code: 1 })
          .toArray()
      : [];
    const simple = (
      /** @type {import("../catalog/store.js").Entry} */ entry,
    ) => ({
      id: String(entry._id),
      code: entry.code,
      name: entry.name,
    });
    reply(response, {
      warehouses: warehouses.map(simple),
      suppliers: suppliers.map(simple),
    });
  });

  router.get(["/", "/export"], async (request, response) => {
    const exporting = request.path === "/export";
    const action = exporting ? "shipment.export" : "shipment.list";
    event(response, "shipments", action);
    const actor = await authenticate(request, response);
    requireModule(actor, "view");
    if (exporting) requireModule(actor, "pdf");
    /** @type {import("mongodb").Filter<Shipment>[]} */
    const filters = [];
    if (!actor.grant.organizationWide) {
      const allowed = actor.grant.scopes
        .map((scope) =>
          Object.fromEntries(
            scopeKeys
              .filter((key) => scope[key])
              .map((key) => ["scope." + key, scope[key]]),
          ),
        )
        .filter((rule) => Object.keys(rule).length);
      if (!allowed.length) {
        reply(response, { data: [], count: 0 });
        return;
      }
      filters.push({ $or: allowed });
    }
    if (request.query.status) {
      const status = request.query.status;
      if (
        status !== "receiving" &&
        status !== "discrepancy" &&
        status !== "approved"
      )
        throw violation("وضعیت فیلتر معتبر نیست.");
      filters.push({ status });
    }
    if (request.query.q) {
      const search = new RegExp(
        text(request.query.q, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
      filters.push({
        $or: [
          { code: search },
          { supplierName: search },
          { waybillNumber: search },
        ],
      });
    }
    const { skip, size } = pageInput(request.query);
    const filter = filters.length ? { $and: filters } : {};
    const shipments = store.shipments
      .find(filter)
      .sort({ createdAt: -1, sequence: -1 });
    if (!exporting || request.query.all !== "true")
      shipments.skip(skip).limit(size);
    const [data, count] = await Promise.all([
      shipments.toArray(),
      store.shipments.countDocuments(filter),
    ]);
    const shipmentIds = data.map(({ _id }) => String(_id));
    const [quantities, receipts] = shipmentIds.length
      ? await Promise.all([
          store.cartons
            .aggregate([
              {
                $match: {
                  shipmentId: { $in: shipmentIds },
                  state: { $ne: "removed" },
                },
              },
              { $group: { _id: "$shipmentId", total: { $sum: "$quantity" } } },
              { $project: { total: { $toString: "$total" } } },
            ])
            .toArray(),
          store.receipts
            .aggregate([
              { $match: { shipmentId: { $in: shipmentIds } } },
              { $sort: { at: -1, _id: -1 } },
              {
                $group: { _id: "$shipmentId", actorId: { $first: "$actorId" } },
              },
            ])
            .toArray(),
        ])
      : [[], []];
    const receiverIds = [...new Set(receipts.map(({ actorId }) => actorId))];
    const receivers = receiverIds.length
      ? await identity.users
          .find(
            { _id: { $in: receiverIds.map(objectId) } },
            { projection: { name: 1 } },
          )
          .toArray()
      : [];
    const totals = new Map(
      quantities.map(({ _id, total }) => [_id, amountText(minor(total))]),
    );
    const receiptActors = new Map(
      receipts.map(({ _id, actorId }) => [_id, actorId]),
    );
    const names = new Map(
      receivers.map(({ _id, name }) => [String(_id), name]),
    );
    if (exporting)
      await appendAudit(identity, event(response, "shipments", action), {
        result: "success",
      });
    reply(response, {
      data: data.map((record) => {
        const row = publicShipment(record);
        return {
          ...row,
          totalPieces: totals.get(row.id) ?? "0",
          receiverName: names.get(receiptActors.get(row.id) ?? "") ?? null,
        };
      }),
      count,
    });
  });

  router.post("/", async (request, response) => {
    event(response, "shipments", "shipment.create");
    const actor = await authenticate(request, response);
    requireModule(actor, "create");
    const context = event(response, "shipments", "shipment.create");
    const shipment = await identity.database.transaction(async (session) => {
      const after = publicShipment(
        await createShipment(
          store,
          catalog,
          request.body,
          { id: String(actor.user._id), name: actor.user.name },
          session,
          (scope) => requirePermission(actor.grant, "shipments:create", scope),
        ),
      );
      await appendAudit(
        identity,
        context,
        { result: "success", entityId: after.id, after },
        session,
      );
      return after;
    });
    reply(response, shipment, 201);
  });

  router.get("/:id", async (request, response) => {
    const actor = await authenticate(request, response);
    const shipment = await load(objectId(request.params.id), actor, "view");
    const shipmentId = String(shipment._id);
    const [pallets, cartons, receipts, skus, locations, balances] =
      await Promise.all([
        store.pallets.find({ shipmentId }).sort({ at: 1 }).toArray(),
        store.cartons
          .find({ shipmentId, state: { $ne: "removed" } })
          .sort({ at: 1 })
          .toArray(),
        store.receipts.find({ shipmentId }).sort({ at: -1 }).toArray(),
        hasPermission(actor.grant, "shipments:scan", shipment.scope) &&
        shipment.status !== "approved"
          ? catalog.records
              .find({
                kind: "skus",
                active: true,
                "data.supplierId": shipment.supplierId,
              })
              .sort({ code: 1 })
              .toArray()
          : [],
        hasPermission(actor.grant, "inventory:transfer", shipment.scope) ||
        (hasPermission(actor.grant, "shipments:approve", shipment.scope) &&
          shipment.status !== "approved")
          ? catalog.records
              .find({
                kind: "locations",
                parentId: shipment.warehouseId,
                active: true,
              })
              .sort({ code: 1 })
              .toArray()
          : [],
        shipment.receivedCartons &&
        actor.grant.permissions.includes("inventory:view")
          ? store.balances
              .find(
                { shipmentId },
                {
                  projection: {
                    cartonId: 1,
                    palletId: 1,
                    locationCode: 1,
                    scope: 1,
                  },
                },
              )
              .toArray()
          : [],
      ]);
    const stockLocations = new Map(
      balances
        .filter((balance) =>
          hasPermission(actor.grant, "inventory:view", balance.scope),
        )
        .map((balance) => [balance.cartonId, balance.locationCode ?? null]),
    );
    const cartonSkuIds = [...new Set(cartons.map((carton) => carton.skuId))];
    const [cartonSkus, occupiedLocations] = await Promise.all([
      cartonSkuIds.length
        ? catalog.records
            .find(
              { kind: "skus", _id: { $in: cartonSkuIds.map(objectId) } },
              { projection: { name: 1, "data.partTypeId": 1 } },
            )
            .toArray()
        : [],
      locations.length
        ? store.balances.distinct("locationId", {
            warehouseId: shipment.warehouseId,
            account: { $in: ["storage", "quarantine"] },
            locationId: {
              $in: locations.map((location) => String(location._id)),
            },
            quantity: { $gt: decimal(0n) },
          })
        : [],
    ]);
    const cartonSkuById = new Map(
      cartonSkus.map((sku) => [String(sku._id), sku]),
    );
    const typeIds = [
      ...new Set(
        [...cartonSkus, ...skus].flatMap((sku) =>
          typeof sku.data.partTypeId === "string" ? [sku.data.partTypeId] : [],
        ),
      ),
    ];
    const partTypes = typeIds.length
      ? await catalog.records
          .find(
            { kind: "partTypes", _id: { $in: typeIds.map(objectId) } },
            { projection: { name: 1, code: 1 } },
          )
          .toArray()
      : [];
    const partTypeById = new Map(
      partTypes.map((part) => [String(part._id), part.name]),
    );
    const boardTypes = new Set(
      partTypes
        .filter((row) => ["BRD", "PCB"].includes(row.code))
        .map((row) => String(row._id)),
    );
    const occupied = new Set(occupiedLocations);
    const plannedPallets = new Set(
      cartons
        .filter((carton) => carton.state === "scanned")
        .map((carton) => carton.palletId),
    );
    for (const pallet of pallets)
      if (pallet.placement && plannedPallets.has(String(pallet._id)))
        occupied.add(pallet.placement.locationId);
    reply(response, {
      shipment: publicShipment(shipment),
      pallets: pallets.map(publicPallet),
      cartons: cartons.map((carton) => ({
        ...publicCarton(carton),
        skuName: cartonSkuById.get(carton.skuId)?.name,
        partName: partTypeById.get(
          String(cartonSkuById.get(carton.skuId)?.data.partTypeId),
        ),
        partTypeId: cartonSkuById.get(carton.skuId)?.data.partTypeId,
        locationCode: stockLocations.get(String(carton._id)),
      })),
      receipts: receipts.map(publicReceipt),
      locations: locations.map((location) => ({
        id: String(location._id),
        code: location.code,
        name: location.name,
        occupied: occupied.has(String(location._id)),
        allowedPartTypeIds: location.data.allowedPartTypeIds,
        restrictedToModels:
          Array.isArray(location.data.allowedModelIds) &&
          location.data.allowedModelIds.length > 0,
      })),
      skus: skus.map((sku) => ({
        id: String(sku._id),
        code: sku.code,
        name: sku.name,
        specification: String(sku.data.specification ?? ""),
        trackBoardImei: boardTypes.has(String(sku.data.partTypeId)),
      })),
    });
  });

  /** @param {string} action @param {string} permission @param {Action} perform @param {number} [status] @returns {import("express").RequestHandler} */
  function mutate(action, permission, perform, status = 200) {
    return async (request, response) => {
      event(response, "shipments", action);
      const actor = /** @type {Actor} */ (
        response.locals.actor ?? (await authenticate(request, response))
      );
      const context = event(response, "shipments", action);
      const id = objectId(request.params.id);
      const result = await identity.database.transaction(async (session) => {
        const shipment = await load(id, actor, permission, session);
        const { output, audit, replayed } = await perform(
          shipment,
          request,
          session,
          actor,
        );
        if (!replayed) {
          await appendAudit(
            identity,
            context,
            { result: "success", entityId: String(id), after: audit ?? output },
            session,
          );
        }
        return { output, replayed };
      });
      reply(response, result.output, result.replayed ? 200 : status);
    };
  }

  router.post(
    "/:id/pallets",
    mutate(
      "pallet.scan",
      "scan",
      async (shipment, request, session) => ({
        output: publicPallet(
          await scanPallet(store, shipment, request.body, session),
        ),
      }),
      201,
    ),
  );

  router.put(
    "/:id/pallets/:palletId/placement",
    mutate(
      "pallet.planPlacement",
      "view",
      async (shipment, request, session, actor) => {
        requirePermission(actor.grant, "inventory:transfer", shipment.scope);
        return {
          output: publicPallet(
            await planPalletPlacement(
              store,
              catalog,
              shipment,
              objectId(request.params.palletId),
              request.body,
              session,
            ),
          ),
        };
      },
    ),
  );

  router.post(
    "/:id/cartons",
    mutate(
      "carton.scan",
      "scan",
      async (shipment, request, session) => ({
        output: publicCarton(
          await scanCarton(store, catalog, shipment, request.body, session),
        ),
      }),
      201,
    ),
  );

  router.delete(
    "/:id/cartons/:cartonId",
    mutate("carton.remove", "edit", async (shipment, request, session) => {
      const carton = await removeCarton(
        store,
        shipment,
        objectId(request.params.cartonId),
        session,
      );
      return {
        output: { id: String(carton._id), state: "removed" },
        audit: { ...publicCarton(carton), state: "removed" },
      };
    }),
  );

  router.post(
    "/:id/receipts",
    mutate(
      "shipment.receive",
      "approve",
      async (shipment, request, session, actor) => {
        const result = await receiveShipment(
          store,
          shipment,
          request.body,
          request.get("Idempotency-Key"),
          String(actor.user._id),
          session,
          catalog,
        );
        return { output: result.receipt, replayed: result.replayed };
      },
      201,
    ),
  );

  router.post(
    "/:id/discrepancy/resolution",
    mutate(
      "shipment.resolve",
      "approve",
      async (shipment, request, session, actor) => ({
        output: publicShipment(
          await resolveDiscrepancy(
            store,
            shipment,
            request.body,
            String(actor.user._id),
            session,
          ),
        ),
      }),
    ),
  );

  router.put(
    "/:id/waybill",
    async (request, response, next) => {
      event(response, "shipments", "waybill.upload");
      const actor = await authenticate(request, response);
      const shipment = await load(objectId(request.params.id), actor, "create");
      assertOpen(shipment);
      next();
    },
    express.raw({ type: () => true, limit: maxWaybillBytes, inflate: false }),
    mutate(
      "waybill.upload",
      "create",
      async (shipment, request, session, actor) => {
        assertOpen(shipment);
        const file = parseWaybill(
          request.body,
          request.get("Content-Type"),
          request.get("X-Filename"),
        );
        const metadata = await saveWaybill(
          store,
          String(shipment._id),
          file,
          session,
        );
        await touchShipment(store, shipment, session, {
          $set: {
            waybill: {
              ...metadata,
              uploadedAt: new Date(),
              uploadedBy: actor.user.name,
            },
          },
        });
        return { output: metadata };
      },
    ),
  );

  /** @param {Shipment} shipment @param {string} code */
  async function findLabel(shipment, code) {
    const shipmentId = String(shipment._id);
    const record = code.startsWith("PLT-")
      ? await store.pallets.findOne({ shipmentId, code })
      : await store.cartons.findOne({
          shipmentId,
          code,
          state: { $ne: "removed" },
        });
    if (!record) throw absent();
    return record;
  }

  router.post("/:id/labels/print", async (request, response) => {
    const context = event(response, "shipments", "shipment.labels.print");
    const actor = await authenticate(request, response);
    const shipment = await load(objectId(request.params.id), actor, "view");
    requirePermission(actor.grant, "shipments:pdf", shipment.scope);
    const requestedCode = text(fields(request.body).code, 35, true);
    const shipmentId = String(shipment._id);
    const selection = requestedCode
      ? { code: (await findLabel(shipment, requestedCode)).code }
      : { selection: "all", shipmentCode: shipment.code };
    await appendAudit(
      identity,
      { ...context, actor: actor.user },
      {
        result: "success",
        entityId: shipmentId,
        after: selection,
      },
    );
    response.status(204).end();
  });

  router.get("/:id/labels/:code", async (request, response) => {
    const actor = await authenticate(request, response);
    const shipment = await load(objectId(request.params.id), actor, "view");
    requirePermission(actor.grant, "shipments:pdf", shipment.scope);
    const record = await findLabel(shipment, text(request.params.code, 35));
    const png = await bwip.toBuffer({
      bcid: "code128",
      text: record.code,
      scale: 2,
      height: 12,
      padding: 6,
    });
    response.type("png").set("X-Content-Type-Options", "nosniff").send(png);
  });

  router.get("/:id/waybill", async (request, response) => {
    const actor = await authenticate(request, response);
    const shipment = await load(objectId(request.params.id), actor, "view");
    if (!shipment.waybill) throw absent();
    const file = await store.files.findOne({
      _id: new ObjectId(shipment.waybill.fileId),
      shipmentId: String(shipment._id),
    });
    if (!file) throw absent();
    const preview = request.query.preview === "1";
    if (!preview) response.attachment(file.name);
    else response.set("Content-Disposition", "inline");
    response
      .type(file.type)
      .set("Cache-Control", "private, no-store")
      .set("X-Content-Type-Options", "nosniff")
      .send(Buffer.from(file.content.value()));
  });

  return router;
}
