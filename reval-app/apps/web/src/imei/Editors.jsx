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
  const [modelId, setModelId] = useState("");
  const [pasted, setPasted] = useState("");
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
  const rows = file?.rows ?? parseTextRows(pasted);
  const model = options.models.find((entry) => entry.id === modelId);
  const preview = previewImportRows(rows, model?.imeiSlots);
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
      const imported = await readImportFile(selected);
      if (!imported.length || imported.length > 1000) {
        setError("هر بار بین ۱ و ۱۰۰۰ ردیف IMEI وارد کنید.");
        return;
      }
      setFile({ name: selected.name, rows: imported });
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
    >
      {report ? (
        <>
          <ImportReport report={report} />
          <button onClick={close}>بستن</button>
        </>
      ) : (
        <form onSubmit={save}>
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
                  {item.name} · {item.imeiSlots.toLocaleString("fa")} IMEI
                </option>
              ))}
            </select>
          </label>
          <label>
            فایل فهرست
            <input
              name="file"
              type="file"
              accept=".xlsx,.csv,.txt"
              onChange={(event) => void chooseFile(event)}
              disabled={reading || busy}
            />
          </label>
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
              <textarea
                name="rows"
                rows={5}
                maxLength={85000}
                dir="ltr"
                value={pasted}
                onChange={(event) => {
                  setPasted(event.target.value);
                  setPage(0);
                  setError("");
                }}
              />
            </label>
          )}
          <p>
            برای هر گوشی یک ردیف وارد کنید. برای دو شناسه از ویرگول یا دو ستون
            IMEI1 و IMEI2 استفاده کنید. از فایل اکسل شیت اول خوانده می‌شود.
          </p>
          {error && <p role="alert">{error}</p>}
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
                      <th>IMEI2</th>
                      <th>اعتبار</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(page * 5, page * 5 + 5).map((row) => (
                      <tr key={row.row}>
                        <td>
                          <bdi>{row.cells[0] || "—"}</bdi>
                        </td>
                        <td>
                          <bdi>{row.cells[1] || "—"}</bdi>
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
          <div className="toolbar">
            <button className="primary" disabled={busy || reading}>
              ثبت فهرست
            </button>
            <button type="button" onClick={close} disabled={busy || reading}>
              انصراف
            </button>
          </div>
        </form>
      )}
    </ImeiDialog>
  );
}

/** @param {{report:import("./api.js").ImportReport}} props */
export function ImportReport({ report }) {
  return (
    <>
      <p role="status">
        {report.accepted.toLocaleString("fa")} ردیف ثبت شد.{" "}
        {report.errors.length.toLocaleString("fa")} ردیف رد شد.
      </p>
      <p>
        {report.modelName} · {report.source}
      </p>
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
  const [modelId, setModel] = useState("");
  const [colorId, setColor] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const model = options.models.find((entry) => entry.id === modelId);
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
        colorId,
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
      <form onSubmit={save}>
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
            value={colorId}
            onChange={(event) => setColor(event.target.value)}
            required
          >
            <option value="">انتخاب رنگ</option>
            {options.colors
              .filter((item) => model?.colorIds.includes(item.id))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          تعداد
          <input name="count" type="number" required min={1} max={1000000} />
        </label>
        <label>
          خط تولید
          <select name="lineId" required defaultValue="">
            <option value="">انتخاب خط</option>
            {options.lines.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="toolbar">
          <button className="primary" disabled={busy}>
            ثبت دستور
          </button>
          <button type="button" onClick={close} disabled={busy}>
            انصراف
          </button>
        </div>
      </form>
    </ImeiDialog>
  );
}
