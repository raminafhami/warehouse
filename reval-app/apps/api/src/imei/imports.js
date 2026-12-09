import { ObjectId } from "mongodb";
import { catalogStore } from "../catalog/store.js";
import { activeReference } from "../catalog/records.js";
import { idText } from "../catalog/validation.js";
import { ApiError } from "../http-error.js";
import { fields, text } from "../identity/validation.js";
import { publicRow } from "./store.js";

/** @typedef {import("./store.js").Store} Store */
/** @typedef {import("mongodb").ClientSession} Session */
/** @typedef {import("./store.js").Import} Import */
/** @typedef {import("./store.js").Pair} Pair */

export const maxImportRows = 1000;

/** @param {string} input */
export function latinDigits(input) {
  return input.replace(/[۰-۹٠-٩]/g, (digit) =>
    String(digit.charCodeAt(0) & 15),
  );
}

/** @param {unknown} input */
export function normalizeImei(input) {
  if (typeof input !== "string") return null;
  const number = latinDigits(input).replace(/[\s-]/g, "");
  if (!/^\d{15}$/.test(number)) return null;
  let sum = 0;
  for (const [index, digit] of [...number].entries()) {
    const n = Number(digit) * (index % 2 === 0 ? 1 : 2);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0 ? number : null;
}

/** @param {Store} store @param {unknown} input @param {string} actorId @param {Session} session */
export async function importPairs(store, input, actorId, session) {
  const body = fields(input);
  const modelId = idText(body.modelId);
  const source = text(body.source, 200);
  if (
    !Array.isArray(body.rows) ||
    !body.rows.length ||
    body.rows.length > maxImportRows
  )
    throw new ApiError(
      400,
      "INVALID_IMEI_IMPORT",
      "هر بار بین ۱ و ۱۰۰۰ ردیف IMEI وارد کنید.",
    );
  // Serialize imports before reading the global number index. A racing import
  // retries its transaction and reports committed duplicates as row errors.
  await store.counters.updateOne(
    { _id: "imei-import" },
    { $inc: { value: 1 } },
    { session },
  );
  const model = await activeReference(
    catalogStore(store.database),
    "models",
    modelId,
    session,
  );
  const slots = Number(model.data.imeiSlots);
  const mode = body.mode ?? "pair";
  if (!["pair", "list", "hamta"].some((value) => value === mode))
    throw new ApiError(
      400,
      "INVALID_IMEI_IMPORT",
      "نوع فهرست IMEI معتبر نیست.",
    );
  const reportId = new ObjectId();
  const at = new Date();
  /** @type {Import["errors"]} */
  const errors = [];
  /** @type {Pair[]} */
  const candidates = [];
  let previousRow = 0;
  for (const item of body.rows) {
    const row = fields(item);
    if (
      !Number.isSafeInteger(row.row) ||
      Number(row.row) <= previousRow ||
      Number(row.row) > 1048576 ||
      !Array.isArray(row.cells)
    )
      throw new ApiError(
        400,
        "INVALID_IMEI_IMPORT",
        "ساختار ردیف ورودی معتبر نیست.",
      );
    const cells = row.cells;
    const rowNumber = Number(row.row);
    previousRow = rowNumber;
    if (cells.length !== (mode === "pair" ? slots : 1)) {
      errors.push({ row: rowNumber, code: "SLOTS" });
      continue;
    }
    const numbers = cells.map(normalizeImei);
    if (!numbers.every((number) => number !== null)) {
      errors.push({ row: rowNumber, code: "CHECK_DIGIT" });
      continue;
    }
    if (new Set(numbers).size !== numbers.length) {
      errors.push({ row: rowNumber, code: "SAME_PAIR" });
      continue;
    }
    const rawCode =
      typeof row.hamtaCode === "string"
        ? latinDigits(row.hamtaCode).trim()
        : "";
    if (
      mode === "hamta" &&
      !/^[\p{L}\p{N}][\p{L}\p{N}\-_/]{0,63}$/u.test(rawCode)
    ) {
      errors.push({ row: rowNumber, code: "HAMTA_CODE" });
      continue;
    }
    candidates.push({
      _id: new ObjectId(),
      modelId,
      modelName: model.name,
      numbers,
      ...(mode === "hamta" ? { hamtaCodes: { [numbers[0]]: rawCode } } : {}),
      importId: String(reportId),
      row: rowNumber,
      status: "free",
      at,
    });
  }
  /** @type {Map<string,Pair>} */
  const used = new Map();
  if (candidates.length) {
    const numbers = [...new Set(candidates.flatMap(({ numbers }) => numbers))];
    const existing = await store.pairs
      .find({ numbers: { $in: numbers } }, { session })
      .toArray();
    for (const pair of existing)
      for (const number of pair.numbers) used.set(number, pair);
  }
  /** @type {Pair[]} */
  const accepted = [];
  let updated = 0;
  let existing = 0;
  const reconciliation = [];
  for (const pair of candidates) {
    const number = pair.numbers[0];
    const saved = pair.numbers.map((value) => used.get(value)).find(Boolean);
    if (saved) {
      if (mode === "pair") errors.push({ row: pair.row, code: "DUPLICATE" });
      else if (saved.modelId !== modelId)
        errors.push({ row: pair.row, code: "MODEL_MISMATCH" });
      else if (mode === "list") {
        existing++;
        reconciliation.push({
          row: pair.row,
          imei: number,
          status: saved.hamtaCodes?.[number] ? "HAS_HAMTA" : "MISSING_HAMTA",
        });
      } else {
        const code = pair.hamtaCodes?.[number];
        const previous = saved.hamtaCodes?.[number];
        if (previous && previous !== code) {
          errors.push({ row: pair.row, code: "HAMTA_CONFLICT" });
          reconciliation.push({
            row: pair.row,
            imei: number,
            status: "HAMTA_CONFLICT",
          });
        } else if (previous) {
          existing++;
          reconciliation.push({
            row: pair.row,
            imei: number,
            status: "SAME_HAMTA",
          });
        } else if (code) {
          saved.hamtaCodes = { ...saved.hamtaCodes, [number]: code };
          if (!accepted.includes(saved))
            await store.pairs.updateOne(
              { _id: saved._id },
              { $set: { hamtaCodes: saved.hamtaCodes } },
              { session },
            );
          updated++;
          reconciliation.push({
            row: pair.row,
            imei: number,
            status: "HAMTA_ADDED",
          });
        }
      }
      continue;
    }
    for (const value of pair.numbers) used.set(value, pair);
    accepted.push(pair);
  }
  if (accepted.length) await store.pairs.insertMany(accepted, { session });
  const report = {
    _id: reportId,
    source,
    modelId,
    modelName: model.name,
    accepted: accepted.length,
    updated,
    existing,
    reconciliation,
    errors: errors.sort((a, b) => a.row - b.row),
    actorId,
    at,
  };
  await store.imports.insertOne(report, { session });
  return publicRow(report);
}
