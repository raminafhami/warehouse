import "../handover/handover.css";
import { inventoryNumber } from "../inventory/api.js";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import {
  deliveryStatus,
  handoverDate,
  handoverTime,
  requestStatus,
  useHandoverCommand,
} from "../handover/api.js";
import { errorMessage, request } from "../request/identity.js";
import { HandoverDetailPage } from "./HandoverDetailPage.jsx";

const empty =
  /** @type {{data:(import("../handover/api.js").Request|import("../handover/api.js").DeliveryEntry)[],count:number}} */ ({
    data: [],
    count: 0,
  });
const emptyOptions =
  /** @type {{models:import("../handover/api.js").Option[],warehouses:import("../handover/api.js").Option[],lines:import("../handover/api.js").Option[],pairs:{warehouseId:string,lineId:string}[]}} */ ({
    models: [],
    warehouses: [],
    lines: [],
    pairs: [],
  });

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function HandoverPage({ profile }) {
  const [params, setParams] = useSearchParams();
  const [revision, reload] = useState(0);
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState(false);
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const tab = params.get("tab") === "deliveries" ? "deliveries" : "requests";
  const isDeliveries = tab === "deliveries";
  const resource = useResource(
    "/handover/" + tab + "?page=" + page,
    empty,
    revision,
  );
  const counts = {
    requests: useResource("/handover/requests?size=1", empty, revision),
    deliveries: useResource("/handover/deliveries?size=1", empty, revision),
  };
  const selectedId = params.get("request") ?? resource.data.data[0]?.id;
  async function print() {
    setPrinting(true);
    setError("");
    try {
      /** @type {{data:import("../handover/api.js").DeliveryEntry[]}} */
      const result = await request("/handover/deliveries/export?all=true");
      openReportPrintPreview({
        title: "گزارش حواله‌های تحویل به تولید",
        context: [],
        headers: [
          "حواله",
          "درخواست",
          "کارتن‌ها",
          "قطعات",
          "تحویل‌دهنده",
          "زمان",
          "دریافت‌کننده",
          "وضعیت",
        ],
        rows: result.data.map((item) => [
          item.code,
          item.requestCode,
          item.cartonCodes.join("، "),
          inventoryNumber(item.totalPieces),
          item.issuerName ?? "—",
          handoverTime(item.at),
          item.receiverName ?? "—",
          deliveryStatus[item.status],
        ]),
      });
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setPrinting(false);
    }
  }
  return (
    <div className="handover-screen">
      <header className="page-header">
        <h1>درخواست و تحویل قطعات به تولید</h1>
        <div className="toolbar">
          {profile.permissions.includes("handover:pdf") && (
            <button
              className="handover-button small"
              disabled={printing}
              onClick={() => void print()}
            >
              <svg
                aria-hidden="true"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 2h9l5 5v15H6zM14 2v6h6M9 15h1.5a1.5 1.5 0 0 0 0-3H9v5M14 12v5M14 12h2M14 14.5h1.5" />
              </svg>{" "}
              PDF
            </button>
          )}
          {profile.permissions.includes("handover:create") && (
            <button
              className="handover-button primary"
              onClick={() => setEditor(true)}
            >
              <span aria-hidden="true">＋</span> ثبت درخواست قطعه
            </button>
          )}
        </div>
      </header>
      <div className="handover-tabs" role="tablist" aria-label="تحویل به تولید">
        {
          /** @type {const} */ ([
            ["requests", "درخواست‌ها"],
            ["deliveries", "حواله‌ها"],
          ]).map(([key, label]) => (
            <button
              type="button"
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setParams(key === "deliveries" ? { tab: key } : {});
                setPage(0);
                setError("");
              }}
            >
              {label}
              {!counts[key].loading && !counts[key].error && (
                <span>{inventoryNumber(counts[key].data.count)}</span>
              )}
            </button>
          ))
        }
      </div>
      {(error || resource.error) && (
        <p className="handover-message bad" role="alert">
          {error || resource.error}
        </p>
      )}
      <div className={isDeliveries ? undefined : "handover-split"}>
        <section className="panel handover-list">
          <header className="panel-heading">
            <h2>
              {isDeliveries ? "حواله‌های تحویل به تولید" : "درخواست‌های تولید"}
            </h2>
          </header>
          {resource.loading ? (
            <p className="handover-empty" role="status">
              در حال دریافت…
            </p>
          ) : !resource.data.count && !resource.error ? (
            <p className="handover-empty">موردی یافت نشد.</p>
          ) : isDeliveries ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "حواله",
                      "درخواست",
                      "کارتن‌ها",
                      "قطعات",
                      "مبدأ ← مقصد",
                      "تحویل‌دهنده",
                      "دریافت‌کننده",
                      "وضعیت",
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {resource.data.data.flatMap((item) =>
                    !("requestCode" in item)
                      ? []
                      : [
                          <tr key={item.id}>
                            <td>
                              <Link
                                to={
                                  "/handover/" +
                                  item.requestId +
                                  "?delivery=" +
                                  item.id
                                }
                              >
                                <bdi>{item.code}</bdi>
                              </Link>
                            </td>
                            <td>
                              <bdi>{item.requestCode}</bdi>
                            </td>
                            <td>{inventoryNumber(item.cartonCodes.length)}</td>
                            <td>{inventoryNumber(item.totalPieces)}</td>
                            <td>
                              {item.warehouseName} ← {item.lineName}
                            </td>
                            <td>
                              {item.issuerName ?? "—"} · {handoverTime(item.at)}
                            </td>
                            <td>
                              {item.receiverName
                                ? item.receiverName +
                                  " · " +
                                  handoverTime(item.receivedAt)
                                : "—"}
                            </td>
                            <td>
                              <span className={"handover-badge " + item.status}>
                                {deliveryStatus[item.status]}
                              </span>
                            </td>
                          </tr>,
                        ],
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="handover-requests">
              {resource.data.data.flatMap((row) =>
                "requestCode" in row
                  ? []
                  : [
                      <li key={row.id}>
                        <Link
                          to={"?request=" + row.id}
                          aria-current={
                            row.id === selectedId ? "true" : undefined
                          }
                        >
                          <div>
                            <bdi>{row.code}</bdi>
                            <span
                              className={
                                "handover-badge " +
                                (row.fullyReceived ? "received" : row.status)
                              }
                            >
                              {row.fullyReceived
                                ? "دریافت‌شده"
                                : requestStatus[row.status]}
                            </span>
                          </div>
                          <span>
                            {row.modelName} · {inventoryNumber(row.count)} گوشی
                          </span>
                          <small>
                            {row.lineName}
                            {row.requesterName
                              ? " · " + row.requesterName
                              : ""}{" "}
                            · {handoverDate(row.at)}
                          </small>
                        </Link>
                      </li>,
                    ],
              )}
            </ul>
          )}
          {resource.data.count > 12 && (
            <Pagination
              page={page}
              count={resource.data.count}
              onPage={(value) => {
                setPage(value);
                if (!isDeliveries) setParams({});
              }}
            />
          )}
        </section>
        {!isDeliveries && (
          <div className="handover-stack">
            {selectedId ? (
              <HandoverDetailPage
                key={selectedId}
                profile={profile}
                selectedId={selectedId}
                onUpdated={() => reload((value) => value + 1)}
              />
            ) : (
              <section className="panel handover-empty">
                {resource.loading
                  ? "در حال دریافت درخواست‌ها…"
                  : "درخواستی انتخاب نشده"}
              </section>
            )}
          </div>
        )}
      </div>
      {editor && (
        <RequestEditor
          onClose={() => setEditor(false)}
          onCreated={(id) => {
            setEditor(false);
            setPage(0);
            setParams({ request: id });
            reload((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}

/** @param {{onClose:()=>void,onCreated:(id:string)=>void}} props */
function RequestEditor({ onClose, onCreated }) {
  const options = useResource("/handover/options", emptyOptions, 0);
  const dialog = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const command = useHandoverCommand();
  const [warehouse, setWarehouse] = useState(""),
    [line, setLine] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selectedWarehouse = warehouse || options.data.warehouses[0]?.id || "";
  const lines = options.data.lines.filter((item) =>
    options.data.pairs.some(
      (pair) =>
        pair.warehouseId === selectedWarehouse && pair.lineId === item.id,
    ),
  );
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      /** @type {import("../handover/api.js").Request} */
      const result = await command("/handover/requests", {
        warehouseId: selectedWarehouse,
        lineId: lines.some((item) => item.id === line) ? line : lines[0]?.id,
        modelId: form.get("modelId"),
        count: Number(form.get("count")),
      });
      onCreated(result.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="panel editor handover-editor"
      aria-labelledby="create-material-request"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id="create-material-request">
          ثبت درخواست قطعه بر اساس برنامه تولید
        </h2>
        <button
          className="handover-button small"
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="بستن"
        >
          ×
        </button>
      </header>
      <form onSubmit={save}>
        <div className="handover-form-grid">
          <label>
            مدل گوشی
            <select
              key={options.loading ? "loading" : "available"}
              name="modelId"
              required
              defaultValue={options.data.models[0]?.id ?? ""}
            >
              {!options.data.models.length && (
                <option value="">انتخاب مدل</option>
              )}
              {options.data.models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            تعداد گوشی برنامه‌ریزی‌شده
            <input
              name="count"
              type="number"
              min={1}
              max={1000000}
              defaultValue={20}
              required
            />
          </label>
          {options.data.warehouses.length > 1 && (
            <label>
              انبار مبدأ
              <select
                name="warehouseId"
                value={selectedWarehouse}
                onChange={(e) => {
                  setWarehouse(e.target.value);
                  setLine("");
                }}
                required
              >
                <option value="">انتخاب انبار</option>
                {options.data.warehouses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.code}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            خط تولید مقصد
            <select
              name="lineId"
              value={
                lines.some((item) => item.id === line)
                  ? line
                  : (lines[0]?.id ?? "")
              }
              onChange={(e) => setLine(e.target.value)}
              required
            >
              <option value="">انتخاب خط</option>
              {lines.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.code}
                </option>
              ))}
            </select>
          </label>
        </div>
        {(error || options.error) && (
          <p role="alert">{error || options.error}</p>
        )}
        <footer>
          <button
            className="handover-button"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            انصراف
          </button>
          <button
            className="handover-button primary"
            disabled={
              busy ||
              options.loading ||
              !lines.length ||
              !options.data.models.length
            }
          >
            ثبت درخواست
          </button>
        </footer>
      </form>
    </dialog>
  );
}
