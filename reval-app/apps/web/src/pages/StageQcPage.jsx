import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { Icon } from "../components/Icon.jsx";
import { errorMessage, request } from "../request/identity.js";
import "./TraceQuality.css";
import { DefectsPage } from "./DefectsPage.jsx";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { assemblyDate, outcomes } from "../assembly/api.js";
import { Pagination } from "../components/Pagination.jsx";
import { StatusStrip } from "../components/StatusStrip.jsx";
import { useResource } from "../components/useResource.js";

const tabs = {
  results: "نتایج تست‌ها",
  technical: "ارجاع‌های فنی",
  retests: "تعویض‌ها و تست مجدد",
  rates: "نرخ خرابی هر تست",
  testing: "صف کنترل کیفیت",
};
/** @typedef {keyof typeof tabs} Tab */
/** @typedef {import('../assembly/api.js').Visit|import('../assembly/api.js').Result|import('../assembly/api.js').Rate} Row */
/** @param {{pdf:boolean}} props */
export function StageQcPage({ pdf }) {
  const [selected, setSelected] = useSearchParams();
  const requested = selected.get("tab");
  const normalized =
    requested === "review"
      ? "technical"
      : requested === "replacements"
        ? "retests"
        : requested === "stats"
          ? "rates"
          : requested;
  const tab =
    /** @type {Tab|undefined} */ (
      Object.keys(tabs).find((key) => key === normalized)
    ) ?? "results";
  /** @param {Tab} key */
  const setTab = (key) =>
    setSelected(
      key === "results"
        ? {}
        : {
            tab:
              { technical: "review", retests: "replacements", rates: "stats" }[
                /** @type {"technical"|"retests"|"rates"} */ (key)
              ] ?? key,
          },
    );
  const [outcome, setOutcome] = useState("");
  const [search, setSearch] = useState("");
  const [stationId, setStationId] = useState("");
  const [page, setPage] = useState(0);
  const [revision, reload] = useState(0);
  const [printError, setPrintError] = useState("");
  const params = new URLSearchParams({
    page: String(page),
    tab,
    q: search,
    stationId,
  });
  const stations = useResource(
    "/assembly/quality-options",
    /** @type {{id:string,code:string,name:string,lineName:string}[]} */ ([]),
    0,
  );
  if (outcome && tab !== "rates") params.set("outcome", outcome);
  const record = useResource(
    tab === "technical"
      ? null
      : (tab === "testing" ? "/assembly/testing?" : "/assembly/results?") +
          params,
    /** @type {{items:Row[],count:number}} */ ({ items: [], count: 0 }),
    revision,
  );
  const queue = useResource(
    "/assembly/testing?size=1",
    /** @type {{count:number}} */ ({ count: 0 }),
    revision,
  );
  const summary = useResource(
    "/assembly/quality-summary",
    { total: 0, passed: 0, failed: 0, reviews: 0, replacements: 0 },
    revision,
  );
  const format = (/** @type {number} */ value) => value.toLocaleString("fa-IR");
  const resultHeaders = [
    "زمان",
    "IMEI",
    "ایستگاه",
    "تست",
    "بارکد قطعه",
    "نتیجه",
    "تلاش",
    "کاربر",
  ];
  async function print() {
    setPrintError("");
    try {
      const filters = new URLSearchParams({
        tab: "results",
        stationId,
        outcome,
        q: search,
        print: "true",
      });
      /** @type {{items:import("../assembly/api.js").Result[],count:number}} */
      const data = await request("/assembly/results?" + filters);
      openReportPrintPreview({
        title: "گزارش نتایج تست مرحله‌ای",
        headers: resultHeaders,
        context: [
          "نتیجه " +
            (outcomes[/** @type {keyof typeof outcomes} */ (outcome)] ?? "همه"),
          "ایستگاه " +
            (stations.data.find((item) => item.id === stationId)?.name ??
              "همه"),
          ...(data.count > data.items.length ? ["۵۰۰ ردیف اخیر"] : []),
        ],
        rows: data.items.map((row) => [
          assemblyDate(row.at),
          row.imei ?? row.unitCode,
          row.stationName,
          row.testName,
          row.partCode ?? "—",
          outcomes[row.outcome],
          format(row.attempt),
          row.actorName ?? "—",
        ]),
      });
    } catch (error) {
      setPrintError(errorMessage(error));
    }
  }
  const headings = {
    testing: ["گوشی", "مدل", "خط", "ایستگاه", "زمان تکمیل"],
    technical: [],
    results: resultHeaders,
    retests: resultHeaders,
    rates: ["تعریف تست", "تعداد تست", "رد", "تست مجدد", "درصد رد"],
  };
  return (
    <div className="page-stack qc-reference stage-qc-reference">
      <header className="page-header">
        <h1>کنترل کیفیت مرحله‌ای</h1>
        {pdf && tab !== "testing" && (
          <button
            type="button"
            className="trace-output"
            onClick={() => void print()}
          >
            <Icon name="pdf" /> PDF
          </button>
        )}
      </header>
      {(printError || summary.error) && (
        <p role="alert">{printError || summary.error}</p>
      )}
      <StatusStrip
        items={[
          {
            label: "تست‌های ثبت‌شده",
            value:
              summary.loading || summary.error ? undefined : summary.data.total,
          },
          {
            label: "نرخ قبولی",
            value:
              summary.loading || summary.error
                ? undefined
                : (
                    summary.data.passed / Math.max(1, summary.data.total)
                  ).toLocaleString("fa-IR", {
                    style: "percent",
                    maximumFractionDigits: 1,
                  }),
          },
          {
            label: "تست ناموفق",
            value:
              summary.loading || summary.error
                ? undefined
                : summary.data.failed,
            hint:
              summary.loading || summary.error
                ? undefined
                : format(summary.data.replacements) + " تعویض",
          },
          {
            label: "در انتظار تصمیم فنی",
            value:
              summary.loading || summary.error
                ? undefined
                : summary.data.reviews,
            hint: "ارجاع‌شده",
          },
        ]}
      />
      <div className="tabs" aria-label="نمای کیفیت مرحله‌ای">
        {Object.entries(tabs)
          .filter(([id]) => id !== "testing" || tab === "testing")
          .map(([id, label]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                setTab(/** @type {Tab} */ (id));
                setPage(0);
                setOutcome("");
                setSearch("");
              }}
            >
              {label}
              {!summary.loading &&
                !summary.error &&
                ["results", "technical", "retests"].includes(id) && (
                  <span className="tab-count">
                    {format(
                      id === "results"
                        ? summary.data.total
                        : id === "technical"
                          ? summary.data.reviews
                          : summary.data.replacements,
                    )}
                  </span>
                )}
              {id === "testing" && !queue.loading && !queue.error && (
                <span className="tab-count">
                  {queue.data.count.toLocaleString("fa-IR")}
                </span>
              )}
            </button>
          ))}
      </div>
      {tab === "technical" ? (
        <DefectsPage technical onUpdated={() => reload((value) => value + 1)} />
      ) : (
        <section className="panel">
          {tab !== "results" && <h2 className="panel-heading">{tabs[tab]}</h2>}
          {tab === "retests" && <DefectsPage replacements />}
          <div className="qc-filters panel-pad">
            {tab === "rates" && (
              <label>
                جستجو{" "}
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(0);
                  }}
                />
              </label>
            )}
            {(tab === "results" || tab === "retests") && (
              <div className="chips" aria-label="نتیجهٔ تست">
                {Object.entries({ "": "همه", ...outcomes }).map(
                  ([id, label]) => (
                    <button
                      key={id}
                      aria-pressed={outcome === id}
                      onClick={() => {
                        setOutcome(id);
                        setPage(0);
                      }}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
            )}
            <label>
              {tab !== "results" && "ایستگاه"}
              <select
                aria-label="ایستگاه"
                value={stationId}
                disabled={stations.loading || Boolean(stations.error)}
                onChange={(event) => {
                  setStationId(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">همه ایستگاه‌ها</option>
                {stations.data.map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.code} · {station.name} · {station.lineName}
                  </option>
                ))}
              </select>
            </label>
            {tab === "testing" && (
              <button onClick={() => reload(revision + 1)}>به‌روزرسانی</button>
            )}
          </div>
          {(record.error || stations.error) && (
            <p className="panel-pad" role="alert">
              {record.error || stations.error}
            </p>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {headings[tab].map((item) => (
                    <th key={item}>{item}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {record.data.items.map((row) => {
                  if ("total" in row)
                    return (
                      <tr key={row._id.testId + row._id.routingVersionId}>
                        <td>{row._id.name}</td>
                        <td>{format(row.total)}</td>
                        <td>{format(row.failed)}</td>
                        <td>{format(row.retests)}</td>
                        <td>
                          {(row.failed / row.total).toLocaleString("fa-IR", {
                            style: "percent",
                            maximumFractionDigits: 1,
                          })}
                        </td>
                      </tr>
                    );
                  if ("attempt" in row)
                    return (
                      <tr
                        key={row.id}
                        className={
                          row.outcome === "fail" ? "qc-result-fail" : undefined
                        }
                      >
                        <td>{assemblyDate(row.at)}</td>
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
                        <td>{row.stationName}</td>
                        <td>{row.testName}</td>
                        <td>
                          <bdi>{row.partCode ?? "—"}</bdi>
                        </td>
                        <td>
                          <span
                            className={
                              row.outcome === "pass"
                                ? "badge active"
                                : row.outcome === "fail"
                                  ? "badge danger"
                                  : "badge"
                            }
                            title={row.answer}
                          >
                            {outcomes[row.outcome]}
                          </span>
                        </td>
                        <td>
                          {row.attempt > 1 ? (
                            <span
                              className="badge"
                              title={"نسخه " + format(row.revision)}
                            >
                              تست مجدد {format(row.attempt)}
                            </span>
                          ) : (
                            format(row.attempt)
                          )}
                        </td>
                        <td>{row.actorName ?? "—"}</td>
                      </tr>
                    );
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link to={"/assembly/visits/" + row.id}>
                          {row.unitCode}
                        </Link>
                      </td>
                      <td>{row.modelName}</td>
                      <td>{row.lineName}</td>
                      <td>{row.stationName}</td>
                      <td>
                        {row.completedAt
                          ? new Date(row.completedAt).toLocaleString("fa-IR")
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!record.loading && !record.data.count && (
            <p className="panel-pad">رکوردی پیدا نشد.</p>
          )}
          {record.data.count > 12 && (
            <Pagination
              reference
              page={page}
              count={record.data.count}
              onPage={setPage}
            />
          )}
        </section>
      )}
    </div>
  );
}
