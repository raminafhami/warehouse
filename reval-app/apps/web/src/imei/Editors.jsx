import { useState } from "react";
import { errorMessage } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";
import { errorLabels } from "./api.js";
import { ImeiDialog } from "./Dialog.jsx";
import {
  parseTextRows,
  previewImportRows,
  readImportFile,
} from "./importFile.js";

/** @param {{options:import("./api.js").Options,close:()=>void,updated:()=>void}} props */
export function ImportEditor({ options, close, updated }) {
  const command = useCommand();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [modelId, setModelId] = useState(options.models[0]?.id ?? "");
  const [pasted, setPasted] = useState("");
  const [mode, setMode] = useState("pair");
  const [page, setPage] = useState(0);
  const [file, setFile] = useState(
    /** @type {{name:string, rows:ReturnType<typeof parseTextRows>} | null} */ (
      null
    ),
  );
  const [reading, setReading] = useState(false);
  const [report, setReport] = useState(
    /** @type {import("./api.js").ImportReport|null} */ (null),
  );
  const rows = file?.rows ?? parseTextRows(pasted, mode);
  const model = options.models.find((entry) => entry.id === modelId);
  const preview = previewImportRows(
    rows,
    mode === "pair" ? model?.imeiSlots : 1,
  );
  const validCount = preview.filter((row) => row.valid).length;
  const pageCount = Math.ceil(preview.length / 5);

  /** @param {import("react").ChangeEvent<HTMLInputElement>} event */
  async function chooseFile(event) {
    const input = event.currentTarget;
    const selected = input.files?.[0];
    input.value = "";
    if (!selected) return;
    setReading(true);
    setFile(null);
    setError("");
    setPage(0);
    try {
      const imported = await readImportFile(selected, mode);
      if (!imported.length || imported.length > 1000) {
        setError("هر بار بین ۱ و ۱۰۰۰ ردیف IMEI وارد کنید.");
        return;
      }
      setFile({ name: selected.name, rows: imported });
      if (imported.some((row) => row.hamtaCode !== undefined)) setMode("hamta");
      else if (imported.every((row) => row.cells.length === 1)) setMode("list");
    } catch (cause) {
      setError(
        cause instanceof Error && /^[\u0600-\u06ff]/.test(cause.message)
          ? cause.message
          : "فایل خوانده نشد. قالب و شیت اول را بررسی کنید.",
      );
    } finally {
      setReading(false);
    }
  }
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function save(event) {
    event.preventDefault();
    if (reading || busy) return;
    setBusy(true);
    setError("");
    try {
      if (!rows.length || rows.length > 1000) {
        setError("هر بار بین ۱ و ۱۰۰۰ ردیف IMEI وارد کنید.");
        return;
      }
      /** @type {import("./api.js").ImportReport} */
      const result = await command("/imei/imports", {
        modelId,
        source: file?.name ?? "ورود دستی",
        mode,
        rows,
      });
      setReport(result);
      updated();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ImeiDialog
      title="بارگذاری فهرست IMEI مجاز"
      onClose={close}
      busy={busy || reading}
      wide
    >
      {report ? (
        <>
          <ImportReport report={report} />
          <div className="imei-dialog-actions">
            <button onClick={close}>بستن</button>
          </div>
        </>
      ) : (
        <form onSubmit={save} className="imei-editor-form">
          <div className="imei-form-grid">
            <label>
              نوع فهرست
              <select
                value={mode}
                onChange={(event) => {
                  setMode(event.target.value);
                  setFile(null);
                  setPage(0);
                }}
              >
                <option value="pair">فقط IMEI مطابق تعداد سیم‌کارت مدل</option>
                <option value="list">فقط IMEI برد (یک ستون)</option>
                <option value="hamta">IMEI و کد همتا (دو ستون)</option>
              </select>
            </label>
            <label>
              مدل گوشی
              <select
                name="modelId"
                required
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
              >
                <option value="">انتخاب مدل</option>
                {options.models.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.code}) ·{" "}
                    {item.imeiSlots.toLocaleString("fa")} IMEI
                  </option>
                ))}
              </select>
            </label>
            <label className="imei-file-label">
              فایل اکسل IMEI
              <small>
                XLSX، CSV یا TXT · ستون‌های IMEI1 و IMEI2 خودکار تشخیص داده
                می‌شوند
              </small>
              <input
                name="file"
                type="file"
                accept=".xlsx,.csv,.txt"
                onChange={(event) => void chooseFile(event)}
                disabled={reading || busy}
              />
            </label>
          </div>
          {reading && <p role="status">در حال خواندن…</p>}
          {file ? (
            <div className="toolbar">
              <bdi>{file.name}</bdi>
              <button
                type="button"
                disabled={reading || busy}
                onClick={() => {
                  setFile(null);
                  setPage(0);
                  setError("");
                }}
              >
                حذف فایل
              </button>
            </div>
          ) : (
            <label>
              یا فهرست را وارد کنید
              <small>
                هر گوشی در یک سطر. دو شناسه را با ویرگول یا در دو ستون وارد
                کنید.
              </small>
              <textarea
                name="rows"
                rows={5}
                maxLength={85000}
                dir="ltr"
                className="imei-mono"
                value={pasted}
                onChange={(event) => {
                  setPasted(event.target.value);
                  setPage(0);
                  setError("");
                }}
              />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {rows.length > 1000 && (
            <p role="alert">هر بار حداکثر ۱۰۰۰ ردیف IMEI وارد کنید.</p>
          )}
          {preview.length > 0 && (
            <section aria-label="پیش‌نمایش IMEI">
              <p aria-live="polite">
                پیش‌نمایش: {preview.length.toLocaleString("fa")} ردیف ·{" "}
                {validCount.toLocaleString("fa")} معتبر (رقم کنترلی Luhn) ·{" "}
                {(preview.length - validCount).toLocaleString("fa")} نامعتبر
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>IMEI1</th>
                      <th>{mode === "hamta" ? "کد همتا" : "IMEI2"}</th>
                      <th>اعتبار</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(page * 5, page * 5 + 5).map((row) => (
                      <tr key={row.row}>
                        <td>
                          <bdi className="imei-mono">{row.cells[0] || "—"}</bdi>
                        </td>
                        <td>
                          <bdi className="imei-mono">
                            {(mode === "hamta"
                              ? row.hamtaCode
                              : row.cells[1]) || "—"}
                          </bdi>
                        </td>
                        <td>
                          <span
                            className={
                              row.valid ? "badge active" : "badge warn"
                            }
                          >
                            {row.valid ? "معتبر" : "نامعتبر"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pageCount > 1 && (
                <div className="pagination">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage(page - 1)}
                  >
                    قبلی
                  </button>
                  <span>
                    {(page + 1).toLocaleString("fa")} از{" "}
                    {pageCount.toLocaleString("fa")}
                  </span>
                  <button
                    type="button"
                    disabled={page + 1 >= pageCount}
                    onClick={() => setPage(page + 1)}
                  >
                    بعدی
                  </button>
                </div>
              )}
            </section>
          )}
          <div className="imei-dialog-actions">
            <button type="button" onClick={close} disabled={busy || reading}>
              بستن
            </button>
            <button
              className="imei-button primary"
              disabled={busy || reading || !rows.length || rows.length > 1000}
            >
              اعتبارسنجی و افزودن
              {rows.length ? " (" + rows.length.toLocaleString("fa") + ")" : ""}
            </button>
          </div>
        </form>
      )}
    </ImeiDialog>
  );
}

/** @param {{report:import("./api.js").ImportReport}} props */
export function ImportReport({ report }) {
  const duplicates = report.errors.filter(
    (issue) => issue.code === "DUPLICATE",
  ).length;
  return (
    <>
      <p role="status" className="imei-import-result">
        {report.accepted.toLocaleString("fa")} گوشی افزوده شد ·{" "}
        {(report.updated ?? 0).toLocaleString("fa")} کد همتا تکمیل شد ·{" "}
        {(report.existing ?? 0).toLocaleString("fa")} رکورد موجود بدون تغییر ·{" "}
        {(report.errors.length - duplicates).toLocaleString("fa")} نامعتبر ·{" "}
        {duplicates.toLocaleString("fa")} تکراری
      </p>
      <p>
        {report.modelName} · {report.source}
      </p>
      {!!report.reconciliation?.length && (
        <details>
          <summary>نتیجهٔ تطبیق به تفکیک IMEI</summary>
          <ul>
            {report.reconciliation.map((item) => (
              <li key={item.row}>
                ردیف {item.row.toLocaleString("fa-IR")} · <bdi>{item.imei}</bdi>{" "}
                ·{" "}
                {
                  {
                    HAS_HAMTA: "کد همتا دارد",
                    MISSING_HAMTA: "کد همتا ندارد",
                    HAMTA_CONFLICT: "کد همتای متفاوت",
                    SAME_HAMTA: "کد همتای یکسان",
                    HAMTA_ADDED: "کد همتا تکمیل شد",
                  }[
                    /** @type {"HAS_HAMTA"|"MISSING_HAMTA"|"HAMTA_CONFLICT"|"SAME_HAMTA"|"HAMTA_ADDED"} */ (
                      item.status
                    )
                  ]
                }
              </li>
            ))}
          </ul>
        </details>
      )}
      {report.errors.length > 0 && (
        <ol>
          {report.errors.map(({ row, code }, index) => (
            <li key={index}>
              ردیف {row.toLocaleString("fa")} · {errorLabels[code]}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** @param {{options:import("./api.js").Options,close:()=>void,created:(id:string)=>void}} props */
export function OrderEditor({ options, close, created }) {
  const command = useCommand();
  const [modelId, setModel] = useState(options.models[0]?.id ?? "");
  const [colorId, setColor] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const model = options.models.find((entry) => entry.id === modelId);
  const colors = options.colors.filter((item) =>
    model?.colorIds.includes(item.id),
  );
  const selectedColor = colors.some((item) => item.id === colorId)
    ? colorId
    : (colors[0]?.id ?? "");
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      /** @type {import("./api.js").Order} */
      const order = await command("/imei/orders", {
        modelId,
        colorId: selectedColor,
        count: Number(form.get("count")),
        lineId: form.get("lineId"),
      });
      created(order.id);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ImeiDialog title="ثبت دستور تولید" onClose={close} busy={busy}>
      <form onSubmit={save} className="imei-editor-form">
        <div className="imei-form-grid">
          <label>
            مدل
            <select
              name="modelId"
              value={modelId}
              onChange={(event) => {
                setModel(event.target.value);
                setColor("");
              }}
              required
            >
              <option value="">انتخاب مدل</option>
              {options.models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            رنگ
            <select
              name="colorId"
              value={selectedColor}
              onChange={(event) => setColor(event.target.value)}
              required
            >
              <option value="">انتخاب رنگ</option>
              {colors.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            تعداد
            <input
              name="count"
              type="number"
              required
              min={1}
              max={1000000}
              defaultValue={50}
            />
          </label>
          <label>
            خط تولید
            <select
              name="lineId"
              required
              defaultValue={options.lines[0]?.id ?? ""}
            >
              <option value="">انتخاب خط</option>
              {options.lines.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="imei-dialog-actions">
          <button type="button" onClick={close} disabled={busy}>
            انصراف
          </button>
          <button
            className="imei-button primary"
            disabled={busy || !selectedColor}
          >
            ثبت
          </button>
        </div>
      </form>
    </ImeiDialog>
  );
}
