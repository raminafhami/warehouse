/** @param {string} value */
function digits(value) {
  return value.replace(/[۰-۹٠-٩]/g, (digit) =>
    String(digit.charCodeAt(0) & 15),
  );
}

/** @param {string} value */
function cell(value) {
  const normalized = digits(value)
    .trim()
    .replace(/^"([^"]*)"$/, "$1");
  return normalized.replace(/[\s-]/g, "").slice(0, 16);
}

/** @param {{row:number,cells:string[],hamtaCode?:string}[]} rows @param {number} [slots] */
export function previewImportRows(rows, slots) {
  return rows.map((row) => ({
    ...row,
    valid:
      (slots
        ? row.cells.length === slots
        : [1, 2].includes(row.cells.length)) &&
      new Set(row.cells).size === row.cells.length &&
      row.cells.every(validImei),
  }));
}

/** @param {string} value */
function validImei(value) {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (const [index, digit] of Array.from(value).entries()) {
    const weighted = Number(digit) * (index % 2 === 0 ? 1 : 2);
    sum += weighted > 9 ? weighted - 9 : weighted;
  }
  return sum % 10 === 0;
}

/** @param {string} line */
function splitDelimitedRow(line) {
  const cells = [];
  let quoted = false;
  let start = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') index++;
      else quoted = !quoted;
    } else if (!quoted && ",;،\t".includes(char)) {
      cells.push(line.slice(start, index));
      start = index + 1;
    }
  }
  cells.push(line.slice(start));
  return cells;
}

/** @param {string} value @param {string} [mode] */
export function parseTextRows(value, mode) {
  return mapRows(
    value
      .replace(/^\uFEFF/, "")
      .split(/\r\n|[\n\r]/)
      .map((line) => {
        if (/[,;،\t]/.test(line)) return splitDelimitedRow(line);
        const tokens = digits(line.trim()).split(/\s+/);
        return tokens.length > 1 &&
          tokens.some((token) => /^\d{15}$/.test(token))
          ? tokens
          : [line];
      }),
    mode,
  );
}

/** @param {File} file @param {string} [mode] */
export async function readImportFile(file, mode) {
  if (file.size > 2 * 1024 * 1024)
    throw new Error("اندازهٔ فایل باید حداکثر ۲ مگابایت باشد.");
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import("read-excel-file/browser");
    const grid = await readSheet(file, 1);
    return mapRows(
      grid.map((row) =>
        row.map((value) => (value == null ? "" : String(value))),
      ),
      mode,
    );
  }
  if (!/\.(?:csv|txt)$/i.test(file.name))
    throw new Error("فایل XLSX، CSV یا TXT انتخاب کنید.");
  return parseTextRows(await file.text(), mode);
}

/** @param {string[][]} grid @param {string} [mode] */
function mapRows(grid, mode) {
  const first = grid.findIndex((row) => row.some((value) => value.trim()));
  if (first === -1) return [];
  const header = grid[first].map((value) =>
    digits(value)
      .replace(/[\s_"-]/g, "")
      .toUpperCase(),
  );
  const imei1 = header.findIndex(
    (value) => value === "IMEI1" || value === "IMEI",
  );
  const imei2 = header.indexOf("IMEI2");
  const hamta = header.findIndex((value) =>
    [
      "همتا",
      "کدهمتا",
      "کدفعالسازی",
      "HAMTA",
      "HAMTACODE",
      "ACTIVATIONCODE",
    ].includes(value),
  );
  return grid.flatMap((row, index) => {
    if ((imei1 >= 0 && index === first) || !row.some((value) => value.trim()))
      return [];
    const pairedWithHamta = hamta >= 0 || mode === "hamta";
    const entries = pairedWithHamta
      ? [row[imei1 < 0 ? 0 : imei1] ?? ""]
      : imei1 < 0
        ? row
        : imei2 < 0
          ? [row[imei1] ?? ""]
          : [row[imei1] ?? "", row[imei2] ?? ""];
    const cells = entries.map(cell);
    while (cells.length > 1 && cells.at(-1) === "") cells.pop();
    return [
      {
        row: index + 1,
        cells: cells.length > 2 ? cells.slice(0, 3) : cells,
        ...(pairedWithHamta
          ? {
              hamtaCode: digits(row[hamta < 0 ? 1 : hamta] ?? "")
                .trim()
                .replace(/^"([^"]*)"$/, "$1"),
            }
          : {}),
      },
    ];
  });
}
