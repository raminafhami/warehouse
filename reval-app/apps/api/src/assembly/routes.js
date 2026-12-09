import express from "express";
import { ApiError } from "../http-error.js";
import { transactionCommands } from "../identity/commands.js";
import { appendAudit } from "../identity/audit.js";
import { hasPermission, requirePermission } from "../identity/permissions.js";
import {
  badInput,
  fields,
  objectId,
  pageInput,
} from "../identity/validation.js";
import { publicRow } from "../imei/store.js";
import { filterSearch, scopeQuery } from "../inventory/queries.js";
import { assemblyStore } from "./store.js";
import { lineBoard, queueRows, queueStages } from "./queue.js";
import {
  act,
  conflict,
  detail,
  enter,
  loadVisit,
  missing,
  permissions,
} from "./workflow.js";

/** @typedef {import("../identity/commands.js").Identity} Identity */
/** @typedef {import("../identity/commands.js").Actor} Actor */
/** @typedef {import("../identity/commands.js").AuditContext} AuditContext */

/** @param {express.Response} response @param {unknown} result */
const reply = (response, result) =>
  response.json({ statusCode: 200, message: "موفق", result });
/** @param {Actor} actor @param {string} permission */
function requireAction(actor, permission) {
  if (!actor.grant.permissions.includes(permission))
    throw new ApiError(403, "FORBIDDEN", "دسترسی به این گزارش مجاز نیست.");
}

/** @param {Identity} identity @param {(request:express.Request,response:express.Response)=>Promise<Actor>} authenticate @param {(response:express.Response,module:string,action:string)=>AuditContext} audit */
export function assemblyRouter(identity, authenticate, audit) {
  const store = assemblyStore(identity.database);
  const router = express.Router();
  const assembly = transactionCommands(
    identity,
    store.assemblyCommands,
    authenticate,
    audit,
    "assembly",
    conflict,
  );
  const stageQc = transactionCommands(
    identity,
    store.assemblyCommands,
    authenticate,
    audit,
    "stageQc",
    conflict,
  );

  router.get(["/options", "/quality-options"], async (request, response) => {
    const actor = await authenticate(request, response);
    requireAction(
      actor,
      request.path === "/quality-options" ? "stageQc:view" : "assembly:view",
    );
    const stations = await store.catalog.records
      .find({ kind: "stations", ...scopeQuery(actor.grant) })
      .sort({ "scope.lineId": 1, "data.order": 1, code: 1 })
      .toArray();
    const lineIds = [
      ...new Set(
        stations.flatMap((station) =>
          station.scope.lineId ? [station.scope.lineId] : [],
        ),
      ),
    ];
    const lines = await store.catalog.records
      .find({ kind: "lines", _id: { $in: lineIds.map(objectId) } })
      .toArray();
    const assigned = new Map(
      lines.map((line) => [String(line._id), line.name]),
    );
    reply(
      response,
      stations.map((station) => ({
        id: String(station._id),
        code: station.code,
        name: station.name,
        lineId: station.scope.lineId,
        lineName: assigned.get(station.scope.lineId ?? "") ?? "",
        maxRetests: Number(station.data.maxRetests ?? 0),
      })),
    );
  });

  router.get(
    ["/line-board", "/line-board/export"],
    async (request, response) => {
      const actor = await authenticate(request, response);
      requireAction(actor, "assembly:view");
      const exporting = request.path.endsWith("/export");
      if (exporting) requireAction(actor, "assembly:pdf");
      const lineId = String(objectId(request.query.lineId));
      const stations = await store.catalog.records
        .find({
          $and: [
            { kind: "stations", "scope.lineId": lineId },
            scopeQuery(actor.grant),
          ],
        })
        .toArray();
      const allowed = stations.filter((station) =>
        hasPermission(
          actor.grant,
          exporting ? "assembly:pdf" : "assembly:view",
          station.scope,
        ),
      );
      if (!allowed.length)
        throw new ApiError(
          403,
          "FORBIDDEN",
          "دسترسی به ایستگاه‌های این خط مجاز نیست.",
        );
      if (!exporting)
        return reply(response, await lineBoard(store, actor, lineId, allowed));

      const modelId = request.query.modelId
        ? String(objectId(request.query.modelId))
        : undefined;
      const items = await store.baskets
        .aggregate([
          ...queueStages(store, actor.grant, lineId),
          {
            $match: {
              "step.stationId": {
                $in: allowed.map((station) => String(station._id)),
              },
              ...(modelId ? { modelId } : {}),
            },
          },
          { $sort: { "step.stationCode": 1, receivedAt: 1, _id: 1 } },
          { $limit: 5001 },
          ...queueRows(store),
          {
            $lookup: {
              from: store.results.collectionName,
              localField: "visitId",
              foreignField: "visitId",
              pipeline: [
                { $group: { _id: null, attempt: { $max: "$attempt" } } },
              ],
              as: "test",
            },
          },
          {
            $set: {
              attempt: { $ifNull: [{ $arrayElemAt: ["$test.attempt", 0] }, 1] },
            },
          },
          { $unset: "test" },
        ])
        .toArray();
      if (items.length > 5000)
        throw new ApiError(
          422,
          "REPORT_TOO_LARGE",
          "برای گزارش PDF، مدل گوشی را انتخاب کنید تا نتیجه به حداکثر ۵۰۰۰ ردیف برسد.",
        );
      await appendAudit(identity, audit(response, "assembly", "queue.export"), {
        result: "success",
      });
      reply(response, { items });
    },
  );

  router.get("/queue", async (request, response) => {
    const actor = await authenticate(request, response);
    if (!request.query.stationId) {
      requireAction(actor, "assembly:view");
      return reply(response, {
        items: [],
        models: [],
        count: 0,
        access: { scan: false, pdf: false },
      });
    }
    const station = await store.catalog.records.findOne({
      _id: objectId(request.query.stationId),
      kind: "stations",
    });
    if (!station) throw missing();
    requirePermission(actor.grant, "assembly:view", station.scope);
    const { skip, size } = pageInput(request.query);
    const stationId = String(station._id);
    const modelId = request.query.modelId
      ? String(objectId(request.query.modelId))
      : undefined;
    const [result] = await store.baskets
      .aggregate([
        ...queueStages(store, actor.grant, station.scope.lineId, stationId),
        {
          $facet: {
            models: [
              { $group: { _id: "$modelId", name: { $first: "$modelName" } } },
              { $sort: { name: 1 } },
            ],
            count: [
              ...(modelId ? [{ $match: { modelId } }] : []),
              { $count: "value" },
            ],
            items: [
              ...(modelId ? [{ $match: { modelId } }] : []),
              { $sort: { receivedAt: 1, _id: 1 } },
              { $skip: skip },
              { $limit: size },
              ...queueRows(store),
            ],
          },
        },
      ])
      .toArray();
    reply(response, {
      models:
        result?.models.map((/** @type {{_id:string,name:string}} */ row) => ({
          id: row._id,
          name: row.name,
        })) ?? [],
      items: result?.items ?? [],
      count: result?.count[0]?.value ?? 0,
      access: {
        scan: hasPermission(actor.grant, "assembly:scan", station.scope),
        pdf: hasPermission(actor.grant, "assembly:pdf", station.scope),
      },
    });
  });

  router.get("/testing", async (request, response) => {
    const actor = await authenticate(request, response);
    requireAction(actor, "stageQc:view");
    const { skip, size } = pageInput(request.query);
    const filter = {
      status: /** @type {const} */ ("testing"),
      ...scopeQuery(actor.grant),
      ...(request.query.stationId
        ? { "scope.stationId": String(objectId(request.query.stationId)) }
        : {}),
    };
    const [items, count] = await Promise.all([
      store.visits
        .find(filter)
        .sort({ completedAt: 1, _id: 1 })
        .skip(skip)
        .limit(size)
        .toArray(),
      store.visits.countDocuments(filter),
    ]);
    reply(response, { items: items.map(publicRow), count });
  });

  router.get("/quality-summary", async (request, response) => {
    const actor = await authenticate(request, response);
    requireAction(actor, "stageQc:view");
    const scope = scopeQuery(actor.grant);
    const [outcomes, reviews, replacements] = await Promise.all([
      store.results
        .aggregate([
          { $match: scope },
          { $group: { _id: "$outcome", count: { $sum: 1 } } },
        ])
        .toArray(),
      store.defects.countDocuments({
        ...scope,
        status: { $in: ["technical", "escalated"] },
      }),
      store.defects.countDocuments({
        ...scope,
        replacementId: { $exists: true },
      }),
    ]);
    const counters = Object.fromEntries(
      outcomes.map((item) => [item._id, item.count]),
    );
    reply(response, {
      total: outcomes.reduce((sum, item) => sum + item.count, 0),
      passed: counters.pass ?? 0,
      failed: counters.fail ?? 0,
      reviews,
      replacements,
    });
  });

  router.get("/results", async (request, response) => {
    const actor = await authenticate(request, response);
    requireAction(actor, "stageQc:view");
    const printing = request.query.print === "true";
    if (printing) requireAction(actor, "stageQc:pdf");
    const { skip, size } = printing
      ? { skip: 0, size: 500 }
      : pageInput(request.query);
    const outcome = request.query.outcome;
    const tab = request.query.tab ?? "results";
    if (
      (outcome &&
        !["pass", "fail", "review"].some((item) => item === outcome)) ||
      !["results", "retests", "rates"].some((item) => item === tab)
    )
      throw badInput();
    const search = request.query.q ? filterSearch(request.query.q) : null;
    const filter = {
      $and: [
        scopeQuery(actor.grant),
        ...(request.query.stationId
          ? [{ "scope.stationId": String(objectId(request.query.stationId)) }]
          : []),
        search
          ? {
              $or: [
                { unitCode: search },
                { testName: search },
                { stationName: search },
              ],
            }
          : {},
      ],
    };
    const rows =
      tab === "rates"
        ? [
            { $sort: { visitId: 1, testId: 1, attempt: 1, revision: -1 } },
            {
              $group: {
                _id: {
                  visitId: "$visitId",
                  testId: "$testId",
                  attempt: "$attempt",
                },
                latest: { $first: "$$ROOT" },
              },
            },
            {
              $group: {
                _id: {
                  testId: "$latest.testId",
                  name: "$latest.testName",
                  routingVersionId: "$latest.routingVersionId",
                },
                total: { $sum: 1 },
                failed: {
                  $sum: { $cond: [{ $eq: ["$latest.outcome", "fail"] }, 1, 0] },
                },
                review: {
                  $sum: {
                    $cond: [{ $eq: ["$latest.outcome", "review"] }, 1, 0],
                  },
                },
                retests: {
                  $sum: { $cond: [{ $gt: ["$latest.attempt", 1] }, 1, 0] },
                },
              },
            },
            {
              $sort: {
                "_id.name": 1,
                "_id.testId": 1,
                "_id.routingVersionId": 1,
              },
            },
          ]
        : [
            {
              $match: {
                ...(outcome ? { outcome } : {}),
                ...(tab === "retests" ? { attempt: { $gt: 1 } } : {}),
              },
            },
            { $sort: { at: -1, _id: -1 } },
          ];
    const [result] = await store.results
      .aggregate([
        { $match: filter },
        ...rows,
        {
          $facet: {
            count: [{ $count: "value" }],
            items: [{ $skip: skip }, { $limit: size }],
          },
        },
      ])
      .toArray();
    const selected = /** @type {import("./store.js").Result[]} */ (
      result?.items ?? []
    );
    const items =
      tab === "rates"
        ? selected
        : await (async () => {
            const [units, users, defects] = await Promise.all([
              store.imei.units
                .find(
                  { _id: { $in: selected.map((row) => objectId(row.unitId)) } },
                  { projection: { numbers: 1 } },
                )
                .toArray(),
              identity.users
                .find(
                  {
                    _id: { $in: selected.map((row) => objectId(row.actorId)) },
                  },
                  { projection: { name: 1 } },
                )
                .toArray(),
              store.defects
                .find(
                  {
                    resultId: { $in: selected.map((row) => String(row._id)) },
                    ...scopeQuery(actor.grant),
                  },
                  { projection: { resultId: 1, partId: 1 } },
                )
                .toArray(),
            ]);
            const partIds = [
              ...new Set(
                defects.flatMap((row) => (row.partId ? [row.partId] : [])),
              ),
            ];
            const parts = await store.parts
              .find(
                { _id: { $in: partIds.map(objectId) } },
                { projection: { code: 1 } },
              )
              .toArray();
            const imeis = new Map(
              units.map((row) => [String(row._id), row.numbers[0]]),
            );
            const names = new Map(
              users.map((row) => [String(row._id), row.name]),
            );
            const codes = new Map(
              parts.map((row) => [String(row._id), row.code]),
            );
            const linked = new Map(
              defects.map((row) => [
                row.resultId,
                row.partId ? codes.get(row.partId) : undefined,
              ]),
            );
            return selected.map((row) => ({
              ...publicRow(row),
              imei: imeis.get(row.unitId),
              actorName: names.get(row.actorId),
              partCode: linked.get(String(row._id)),
            }));
          })();
    if (printing)
      await appendAudit(identity, audit(response, "stageQc", "stageQc.pdf"), {
        result: "success",
        after: { tab, outcome, count: items.length },
      });
    reply(response, { items, count: result?.count[0]?.value ?? 0 });
  });

  router.post(
    "/entry",
    assembly("entry", "assembly:scan", async (actor, request, session) => {
      const visit = await enter(store, actor, fields(request.body), session);
      return {
        id: String(visit._id),
        scopes: [visit.scope],
        output: { visit: publicRow(visit) },
        audit: { unitId: visit.unitId, stationCode: visit.stationCode },
      };
    }),
  );
  router.get("/visits/:id", async (request, response) => {
    const actor = await authenticate(request, response);
    reply(
      response,
      await detail(store, await loadVisit(store, request.params.id), actor),
    );
  });
  for (const action of /** @type {(keyof typeof permissions)[]} */ (
    Object.keys(permissions)
  )) {
    const commands =
      action === "test" || action === "correct" ? stageQc : assembly;
    router.post(
      "/visits/:id/" + action,
      commands(action, permissions[action], async (actor, request, session) => {
        const visit = await loadVisit(store, request.params.id, session);
        const output = await act(
          store,
          visit,
          action,
          actor,
          fields(request.body),
          session,
        );
        return {
          id: String(visit._id),
          scopes: [visit.scope],
          output,
          audit: {
            unitId: visit.unitId,
            stationCode: visit.stationCode,
            ...output,
          },
        };
      }),
    );
  }
  return router;
}
