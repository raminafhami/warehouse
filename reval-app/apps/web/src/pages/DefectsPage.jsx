import {
  openPrintPreview,
  openReportPrintPreview,
} from "../components/PrintPreview.jsx";
import { Icon } from "../components/Icon.jsx";
import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { partStatus } from "../basket/api.js";
import { Pagination } from "../components/Pagination.jsx";
import { StatusStrip } from "../components/StatusStrip.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import "./TraceQuality.css";
import { useCommand } from "../request/useCommand.js";
import { caseStatus } from "./DefectActions.jsx";

/** @typedef {import('./DefectActions.jsx').Defect & {at:string,imei?:string,stationName:string|null,stationCode?:string,supplierName?:string,part:{code:string,skuCode:string}|null,replacement?:{code:string,skuCode:string}|null,actorName:string|null,canDecide?:boolean}} Defect */
/** @typedef {import('../basket/api.js').Part & {returnId?:string,defectId?:string,canSelect:boolean,canPrint:boolean}} Part */
/** @typedef {{id:string,code:string,supplierName:string,at:string,status:keyof typeof returnStatus,version:number,parts:{id:string,code:string,skuCode:string,quantity:string}[],events:{action:keyof typeof returnStatus,reference?:string,at:string}[],canTransfer:boolean,canPrint:boolean}} Return */
const eventDate = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});
const returnStatus = {
  prepared: "آمادهٔ ارسال",
  dispatched: "ارسال‌شده",
  delivered: "تحویل تأمین‌کننده",
};
const tabs = {
  cases: "پرونده‌های خرابی",
  parts: "دریافت در انبار معیوبی",
  returns: "مرجوعی به تأمین‌کننده",
};

/** @param {{technical?:boolean,replacements?:boolean,permissions?:string[],onUpdated?:()=>void}} props */
export function DefectsPage({
  technical = false,
  replacements = false,
  permissions = [],
  onUpdated,
}) {
  const [url] = useSearchParams();
  const [tab, setTab] = useState(
      /** @type {keyof typeof tabs} */ (
        !technical &&
        !replacements &&
        ["parts", "store"].includes(url.get("tab") ?? "")
          ? "parts"
          : !technical && !replacements && url.get("tab") === "returns"
            ? "returns"
            : "cases"
      ),
    ),
    [page, setPage] = useState(0),
    [revision, reload] = useState(0),
    [selected, select] = useState(/** @type {string[]} */ ([])),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const navigate = useNavigate(),
    command = useCommand();
  const {
    data,
    loading,
    error: loadError,
  } = useResource(
    "/defects/" +
      tab +
      "?page=" +
      page +
      (technical
        ? "&technical=true"
        : replacements
          ? "&replacements=true"
          : ""),
    /** @type {{items:(Defect|Part|Return)[],count:number,canPrint?:boolean}} */ ({
      items: [],
      count: 0,
    }),
    revision,
  );
  const normal = !technical && !replacements;
  const cases = useResource(
    normal ? "/defects/cases?size=1" : null,
    /** @type {{count:number}} */ ({ count: 0 }),
    revision,
  );
  const parts = useResource(
    normal ? "/defects/parts?size=1" : null,
    /** @type {{count:number,states?:Record<string,number>}} */ ({ count: 0 }),
    revision,
  );
  const returns = useResource(
    normal ? "/defects/returns?size=1" : null,
    { count: 0 },
    revision,
  );
  /** @param {import('react').FormEvent<HTMLFormElement>} event */
  async function receive(event) {
    event.preventDefault();
    const form = event.currentTarget,
      code = new FormData(form).get("code");
    setBusy(true);
    setError("");
    try {
      await command("/defects/receive", { code });
      form.reset();
      reload((value) => value + 1);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    setBusy(true);
    setError("");
    try {
      /** @type {Return} */
      const row = await command("/defects/returns", { partIds: selected });
      navigate("/defects/returns/" + row.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  const heading = technical
    ? "ارجاع‌های فنی"
    : replacements
      ? "پرونده‌های تعویض قطعه"
      : tabs[tab];
  const states = parts.data.states ?? {};
  const defectColumns = [
    "پرونده",
    "IMEI",
    "قطعه",
    "نوع",
    "ایستگاه",
    "عیب",
    "تأمین‌کننده",
    "وضعیت",
    "زمان",
  ];
  async function print() {
    setError("");
    try {
      /** @type {{items:Defect[],count:number}} */
      const report = await request("/defects/cases?print=true");
      openReportPrintPreview({
        title: "گزارش قطعات معیوب",
        headers: defectColumns,
        context: report.count > report.items.length ? ["۵۰۰ ردیف اخیر"] : [],
        rows: report.items.map((row) => [
          row.id,
          row.imei ?? row.unitCode,
          row.part?.code ?? "—",
          row.part?.skuCode ?? "—",
          row.stationCode ?? row.stationName ?? "—",
          row.reason,
          row.supplierName ?? "—",
          caseStatus[row.status],
          eventDate.format(new Date(row.at)),
        ]),
      });
    } catch (error) {
      setError(errorMessage(error));
    }
  }
  /** @param {import('react').FormEvent<HTMLFormElement>} event @param {Defect} row */
  async function returnToStation(event, row) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason");
    setBusy(true);
    setError("");
    try {
      await command("/defects/cases/" + row.id + "/decide", {
        version: row.version,
        decision: "rework",
        reason,
      });
      reload((value) => value + 1);
      onUpdated?.();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  if (technical)
    return (
      <div className="page-stack qc-reference">
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
        {!loading && !data.items.length && (
          <section className="panel trace-empty">
            <Icon name="stage-qc" /> ارجاع فنی بازی وجود ندارد
          </section>
        )}
        {data.items.flatMap((row) =>
          "unitCode" in row
            ? [
                <section key={row.id} className="panel">
                  <header className="panel-heading">
                    <div>
                      <h2>
                        <bdi>{row.imei ?? row.unitCode}</bdi> · ارجاع به مسئول
                        فنی
                      </h2>
                      <p>{row.stationName ?? "—"}</p>
                    </div>
                    <Link
                      to={
                        "/trace?q=" +
                        encodeURIComponent(row.imei ?? row.unitCode)
                      }
                    >
                      پرونده گوشی
                    </Link>
                  </header>
                  <div className="panel-pad page-stack">
                    <p className="trace-related">
                      {row.reason} · {row.part?.code ?? "—"} ·{" "}
                      {row.actorName ?? "—"} ·{" "}
                      {eventDate.format(new Date(row.at))}
                    </p>
                    {row.canDecide && (
                      <form
                        className="toolbar"
                        onSubmit={(event) => void returnToStation(event, row)}
                      >
                        <label>
                          تصمیم مسئول فنی
                          <input
                            name="reason"
                            required
                            maxLength={500}
                            placeholder="شرح تصمیم و علت بازگشت"
                          />
                        </label>
                        <button className="primary" disabled={busy}>
                          ثبت تصمیم و بازگشت به ایستگاه
                        </button>
                      </form>
                    )}
                    <Link to={"/defects/cases/" + row.id}>
                      جزئیات پرونده و سایر تصمیم‌ها
                    </Link>
                  </div>
                </section>,
              ]
            : [],
        )}
        {data.count > 12 && (
          <Pagination
            reference
            page={page}
            count={data.count}
            onPage={setPage}
          />
        )}
      </div>
    );
  return (
    <div className="page-stack qc-reference">
      {normal && (
        <header className="page-header">
          <h1>قطعات معیوب، انبار معیوبی و مرجوعی</h1>
          {permissions.includes("defects:pdf") && (
            <button className="trace-output" onClick={() => void print()}>
              <Icon name="pdf" /> PDF
            </button>
          )}
        </header>
      )}
      {normal && (
        <StatusStrip
          items={[
            {
              label: tabs.cases,
              value:
                cases.loading || cases.error ? undefined : cases.data.count,
            },
            {
              label: "منتظر تحویل به معیوبی",
              value:
                parts.loading || parts.error
                  ? undefined
                  : (states.defective ?? 0),
            },
            {
              label: "در انبار معیوبی",
              value:
                parts.loading || parts.error
                  ? undefined
                  : (states.defect_store ?? 0),
            },
            {
              label: "مرجوع‌شده به تأمین‌کننده",
              value:
                parts.loading || parts.error
                  ? undefined
                  : (states.supplier_return ?? 0),
            },
          ]}
        />
      )}
      {normal && (
        <div className="tabs">
          {Object.entries(tabs).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                setTab(/** @type {keyof typeof tabs} */ (id));
                setPage(0);
                select([]);
                setError("");
              }}
            >
              {label}
              <span className="tab-count">
                {(id === "cases"
                  ? cases.data.count
                  : id === "parts"
                    ? (states.defective ?? 0)
                    : returns.data.count
                ).toLocaleString("fa-IR")}
              </span>
            </button>
          ))}
        </div>
      )}
      <section className="panel panel-pad page-stack">
        <h2>{heading}</h2>
        {tab === "parts" && (
          <div className="toolbar">
            {permissions.includes("defects:scan") && (
              <form className="toolbar" onSubmit={receive}>
                <label>
                  بارکد قطعهٔ معیوب <input name="code" required dir="ltr" />
                </label>
                <button disabled={busy}>دریافت در قرنطینه</button>
              </form>
            )}
            {permissions.includes("defects:create") && (
              <button
                disabled={busy || loading || !selected.length}
                onClick={() => void create()}
              >
                ایجاد سند مرجوعی
              </button>
            )}
            {data.canPrint && (
              <button onClick={() => openPrintPreview()}>
                PDF قطعات معیوب
              </button>
            )}
          </div>
        )}
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
        {!loading && !data.count && <p>رکوردی پیدا نشد.</p>}
        {!!data.items.length && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {(tab === "parts"
                    ? ["برچسب", "کالا و مقدار", "وضعیت", "سند"]
                    : tab === "returns"
                      ? ["سند", "تأمین‌کننده", "تعداد اقلام", "تاریخ", "وضعیت"]
                      : normal
                        ? defectColumns
                        : [
                            "گوشی",
                            "شناسه قطعه",
                            replacements ? "قطعه جایگزین" : "نوع قطعه",
                            "ایستگاه",
                            "نوع عیب",
                            "ثبت‌کننده",
                            "وضعیت رسیدگی",
                          ]
                  ).map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => {
                  if ("unitCode" in row)
                    if (normal)
                      return (
                        <tr key={row.id}>
                          <td>
                            <Link to={"/defects/cases/" + row.id}>
                              <bdi>{row.id.slice(-8)}</bdi>
                            </Link>
                          </td>
                          <td>
                            <Link
                              to={
                                "/trace?q=" +
                                encodeURIComponent(row.imei ?? row.unitCode)
                              }
                            >
                              <bdi>{row.imei ?? row.unitCode}</bdi>
                            </Link>
                          </td>
                          <td>
                            <bdi>{row.part?.code ?? "—"}</bdi>
                          </td>
                          <td>{row.part?.skuCode ?? "—"}</td>
                          <td>{row.stationName ?? "—"}</td>
                          <td>{row.reason}</td>
                          <td>{row.supplierName ?? "—"}</td>
                          <td>
                            <span className="badge">
                              {caseStatus[row.status]}
                            </span>
                          </td>
                          <td>{eventDate.format(new Date(row.at))}</td>
                        </tr>
                      );
                  if ("unitCode" in row)
                    return (
                      <tr key={row.id}>
                        <td>
                          <Link to={"/defects/cases/" + row.id}>
                            {row.imei ?? row.unitCode}
                          </Link>
                        </td>
                        <td>
                          <bdi>{row.part?.code ?? "—"}</bdi>
                        </td>
                        <td>
                          <bdi>
                            {replacements
                              ? (row.replacement?.code ?? "—")
                              : (row.part?.skuCode ?? "—")}
                          </bdi>
                        </td>
                        <td>{row.stationName ?? "—"}</td>
                        <td>
                          {row.testName}
                          <div>{row.reason}</div>
                        </td>
                        <td>
                          {row.actorName ?? "—"}
                          <div>{eventDate.format(new Date(row.at))}</div>
                        </td>
                        <td>
                          <span
                            className={
                              row.status === "resolved"
                                ? "badge active"
                                : "badge warn"
                            }
                          >
                            {caseStatus[row.status]}
                          </span>
                        </td>
                      </tr>
                    );
                  if ("supplierName" in row)
                    return (
                      <tr key={row.id}>
                        <td>
                          <Link to={"/defects/returns/" + row.id}>
                            {row.code}
                          </Link>
                        </td>
                        <td>{row.supplierName}</td>
                        <td>{row.parts.length}</td>
                        <td>{eventDate.format(new Date(row.at))}</td>
                        <td>{returnStatus[row.status]}</td>
                      </tr>
                    );
                  return (
                    <tr key={row.id}>
                      <td>
                        {row.state === "defect_store" &&
                          !row.returnId &&
                          row.canSelect && (
                            <input
                              aria-label={"انتخاب " + row.code}
                              type="checkbox"
                              checked={selected.includes(row.id)}
                              onChange={(event) =>
                                select(
                                  event.target.checked
                                    ? [...selected, row.id]
                                    : selected.filter((id) => id !== row.id),
                                )
                              }
                            />
                          )}{" "}
                        {row.defectId ? (
                          <Link to={"/defects/cases/" + row.defectId}>
                            {row.code}
                          </Link>
                        ) : (
                          row.code
                        )}
                      </td>
                      <td>
                        {row.skuCode} · {row.quantity}
                      </td>
                      <td>{partStatus[row.state]}</td>
                      <td>
                        {row.returnId ? (
                          <Link to={"/defects/returns/" + row.returnId}>
                            سند مرجوعی
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} count={data.count} onPage={setPage} />
      </section>
    </div>
  );
}

export function SupplierReturnPage() {
  const { id } = useParams(),
    path = "/defects/returns/" + id;
  const [revision, reload] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const command = useCommand();
  const {
    data,
    loading,
    error: loadError,
  } = useResource(path, /** @type {Return|null} */ (null), revision);
  if (!data)
    return (
      <p role={loadError ? "alert" : "status"}>
        {loadError || "در حال دریافت سند…"}
      </p>
    );
  const next = data.status === "prepared" ? "dispatched" : "delivered";
  return (
    <div className="page-stack">
      <h1>سند مرجوعی {data.code}</h1>
      <section className="panel panel-pad page-stack">
        <p>
          {data.supplierName} · {returnStatus[data.status]}
        </p>
        {data.canPrint && (
          <div className="toolbar">
            <button onClick={() => openPrintPreview()}>PDF سند مرجوعی</button>
          </div>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>برچسب</th>
                <th>کالا</th>
                <th>مقدار</th>
              </tr>
            </thead>
            <tbody>
              {data.parts.map((part) => (
                <tr key={part.id}>
                  <td>{part.code}</td>
                  <td>{part.skuCode}</td>
                  <td>{part.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.events.map((event) => (
          <p key={event.action}>
            {returnStatus[event.action]} ·{" "}
            {new Date(event.at).toLocaleString("fa-IR")}{" "}
            {event.reference && " · " + event.reference}
          </p>
        ))}
        {data.canTransfer && data.status !== "delivered" && (
          <form
            key={data.status}
            className="toolbar"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError("");
              try {
                await command(path + "/advance", {
                  version: data.version,
                  status: next,
                  reference: new FormData(event.currentTarget).get("reference"),
                });
                reload((value) => value + 1);
              } catch (error) {
                setError(errorMessage(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              {next === "dispatched"
                ? "شمارهٔ حواله یا بارنامه"
                : "مرجع رسید تأمین‌کننده"}{" "}
              <input name="reference" required maxLength={160} />
            </label>
            <button disabled={busy || loading}>
              {next === "dispatched" ? "ثبت ارسال" : "ثبت تحویل تأمین‌کننده"}
            </button>
          </form>
        )}
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
      </section>
    </div>
  );
}
