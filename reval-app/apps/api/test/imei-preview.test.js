import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseTextRows,
  previewImportRows,
} from "../../web/src/imei/importFile.js";

test("IMEI preview maps header columns and preserves original row numbers and leading zeroes", () => {
  const rows = parseTextRows(
    'note,IMEI2,IMEI1\n"Warehouse, line ""A""",490154203237518,012345678901237\n\nB,,490154203237519',
  );
  assert.deepEqual(rows, [
    { row: 2, cells: ["012345678901237", "490154203237518"] },
    { row: 4, cells: ["490154203237519"] },
  ]);
  assert.deepEqual(
    previewImportRows(rows, 2).map((row) => row.valid),
    [true, false],
  );
});

test("IMEI preview handles localized numbers, model slots and repeated numbers in one pair", () => {
  const rows = parseTextRows(
    "۴۹۰۱۵۴۲۰۳۲۳۷۵۱۸\n490154203237518,490154203237518\n490154203237519",
  );
  assert.deepEqual(
    previewImportRows(rows, 1).map((row) => row.valid),
    [true, false, false],
  );
  assert.deepEqual(
    previewImportRows(rows, 2).map((row) => row.valid),
    [false, false, false],
  );
});
