import { useState } from "react";
import { FormDialog } from "../components/FormDialog.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { BomFields, bomFromForm } from "./BomFields.jsx";
import { useOptions } from "./useOptions.js";

const empty =
  /** @type {{data:import("./catalog.js").Revision[],count:number,current:import("./catalog.js").Revision|null}} */ ({
    data: [],
    count: 0,
    current: null,
  });
const date = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeZone: "Asia/Tehran",
});
/** @param {{ model:import("./catalog.js").Entry,editable:boolean,actions?:import("react").ReactNode }} props */
export function Versions({ model, editable, actions }) {
  const [type, setType] = useState("bom");
  const [line, setLine] = useState("");
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(0);
  const picks = useOptions(
    type === "bom"
      ? ["skus", "stations", "partTypes", "suppliers"]
      : ["lines", "stations"],
    revision,
    false,
  );
  const versions = useResource(
    "/master/versions?" +
      new URLSearchParams({
        type,
        modelId: model.id,
        page: String(page),
        workspace: "true",
        ...(type === "routing" && line ? { lineId: line } : {}),
      }),
    empty,
    revision,
  );
  const current = versions.data.current;
  const stations = (picks.entries.stations ?? []).filter(
    (item) => item.active && (type === "bom" || item.parentId === line),
  );
  const [rows, setRows] = useState([0]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function publish(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await request("/master/versions", {
        method: "POST",
        body: {
          type,
          modelId: model.id,
          lineId: line || undefined,
          description: form.get("description"),
          ...(type === "bom"
            ? { lines: bomFromForm(form) }
            : { stationIds: rows.map((key) => form.get("station-" + key)) }),
        },
      });
      setEditing(false);
      setPage(0);
      setRevision((value) => value + 1);
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="panel master-card">
        <header className="master-bom-head">
          <div>
            <h2>
              {type === "bom" ? "فهرست قطعات (BOM)" : "مسیر تولید"} ·{" "}
              {model.name}
            </h2>
            {current && (
              <p>
                نسخه معتبر <bdi>v{current.revision}</bdi> از{" "}
                {date.format(new Date(current.createdAt))}، گوشی‌هایی که قبلاً
                وارد تولید شده‌اند با نسخه خودشان باقی می‌مانند.
              </p>
            )}
          </div>
          <div className="toolbar master-bom-actions">
            {actions}
            {editable && model.active && (
              <button
                className="master-button primary"
                disabled={picks.loading || (type === "routing" && !line)}
                onClick={() => {
                  setRows([0]);
                  setError("");
                  setEditing(true);
                }}
              >
                +{" "}
                {type === "bom"
                  ? "ایجاد نسخه جدید BOM"
                  : "ایجاد نسخه جدید مسیر"}
              </button>
            )}
            {type === "routing" && (
              <button
                type="button"
                className="master-button small"
                onClick={() => {
                  setType("bom");
                  setPage(0);
                  setError("");
                }}
              >
                بازگشت به BOM
              </button>
            )}
            {type === "routing" && (
              <select
                aria-label="خط تولید"
                value={line}
                onChange={(event) => {
                  setLine(event.target.value);
                  setPage(0);
                  setError("");
                }}
              >
                <option value="">همهٔ خطوط</option>
                {picks.entries.lines?.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>
        {(versions.error || picks.error) && (
          <p className="master-empty" role="alert">
            {versions.error || picks.error}
          </p>
        )}
        {versions.loading ? (
          <p className="master-empty" role="status">
            در حال دریافت نسخه‌ها…
          </p>
        ) : type === "bom" && current?.lines?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "نوع",
                    "قطعه مشخص",
                    "تأمین‌کننده",
                    "تعداد",
                    "ایستگاه نصب",
                  ].map((item) => (
                    <th key={item}>{item}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {current.lines.map((item) => {
                  const sku = picks.entries.skus?.find(
                    (row) => row.id === item.skuId,
                  );
                  const part = picks.entries.partTypes?.find(
                    (row) => row.id === sku?.data.partTypeId,
                  );
                  const supplier = picks.entries.suppliers?.find(
                    (row) => row.id === sku?.data.supplierId,
                  );
                  const station = picks.entries.stations?.find(
                    (row) => row.code === item.stationCode,
                  );
                  return (
                    <tr key={item.skuId}>
                      <td>
                        {part ? (
                          <>
                            <bdi className="master-code">{part.code}</bdi>{" "}
                            {part.name}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <bdi>{item.skuCode}</bdi> {sku?.name}{" "}
                        {sku?.data.specification && (
                          <small className="master-muted">
                            · {sku.data.specification}
                          </small>
                        )}
                      </td>
                      <td>{supplier?.name ?? "—"}</td>
                      <td>
                        {Number(item.quantity).toLocaleString("fa-IR", {
                          maximumFractionDigits: 6,
                        })}
                      </td>
                      <td>
                        <bdi>{item.stationCode}</bdi>{" "}
                        {station && station.name !== station.code
                          ? station.name
                          : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          !versions.data.count && (
            <p className="master-empty">نسخه‌ای منتشر نشده است.</p>
          )
        )}
      </section>
      {versions.data.count > 0 && (
        <section className="panel master-card">
          <header>
            <h2>
              {type === "bom" ? "تاریخچه نسخه‌های BOM" : "نسخه‌های مسیر تولید"}
            </h2>
          </header>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {(type === "bom"
                    ? [
                        "نسخه",
                        "تاریخ",
                        "توضیح",
                        "تعداد قطعه",
                        "گوشی‌های تولیدشده با این نسخه",
                        "وضعیت",
                      ]
                    : ["نسخه", "تاریخ", "توضیح", "ایستگاه‌ها"]
                  ).map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {versions.data.data.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <bdi>v{item.revision}</bdi>
                    </td>
                    <td>{date.format(new Date(item.createdAt))}</td>
                    <td>{item.description || "—"}</td>
                    {type === "bom" ? (
                      <>
                        <td>
                          {item.lines?.length.toLocaleString("fa-IR") ?? "—"}
                        </td>
                        <td>{item.produced?.toLocaleString("fa-IR") ?? "—"}</td>
                        <td>
                          <span
                            className={
                              "master-pill " +
                              (item.id === current?.id ? "on" : "")
                            }
                          >
                            {item.id === current?.id ? "معتبر" : "بایگانی"}
                          </span>
                        </td>
                      </>
                    ) : (
                      <td>
                        {item.steps
                          ?.map((step) =>
                            [step.stationCode, step.configuration.stationName]
                              .filter(Boolean)
                              .join(" "),
                          )
                          .join("، ") || "—"}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {versions.data.count > 12 && (
            <Pagination
              page={page}
              count={versions.data.count}
              onPage={setPage}
            />
          )}
        </section>
      )}
      {type === "bom" && (
        <div className="master-aux">
          <button
            type="button"
            className="master-button small"
            onClick={() => {
              setType("routing");
              setPage(0);
              setError("");
            }}
          >
            مسیر تولید
          </button>
        </div>
      )}
      {editing && (
        <FormDialog
          title={
            (type === "bom" ? "نسخه جدید BOM" : "نسخه جدید مسیر") +
            " · " +
            model.name
          }
          className="master-dialog master-dialog-wide"
          busy={busy}
          onClose={() => setEditing(false)}
        >
          <form onSubmit={publish}>
            <label>
              توضیح تغییر
              <input name="description" maxLength={500} />
            </label>
            {type === "bom" ? (
              <BomFields
                skus={(picks.entries.skus ?? []).filter((item) => item.active)}
                stations={stations}
                initial={current?.lines}
              />
            ) : (
              <div className="master-bom-fields">
                {rows.map((key, index) => (
                  <div className="master-bom-edit-row" key={key}>
                    <label>
                      ایستگاه {(index + 1).toLocaleString("fa-IR")}
                      <select name={"station-" + key} required>
                        <option value="">انتخاب</option>
                        {stations.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.code} · {item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {rows.length > 1 && (
                      <button
                        type="button"
                        className="master-button small"
                        onClick={() =>
                          setRows((current) =>
                            current.filter((value) => value !== key),
                          )
                        }
                      >
                        حذف ردیف
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  className="master-button small"
                  disabled={rows.length >= 150}
                  onClick={() =>
                    setRows((current) => [...current, Math.max(...current) + 1])
                  }
                >
                  + افزودن ایستگاه
                </button>
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="master-dialog-actions">
              <button
                type="button"
                className="master-button"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                انصراف
              </button>
              <button className="master-button primary" disabled={busy}>
                {type === "bom" ? "ایجاد و فعال‌سازی" : "انتشار نسخه"}
              </button>
            </div>
          </form>
        </FormDialog>
      )}
    </>
  );
}
