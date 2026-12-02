import { openPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { Link } from "react-router-dom";
import productionImage from "../assets/login-production.webp";
import { Icon } from "../components/Icon.jsx";
import { basketStatus } from "../basket/api.js";
import { useResource } from "../components/useResource.js";
import "./DashboardPage.css";

const fa = new Intl.NumberFormat("fa-IR");
const date = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Tehran",
});
const shortDate = new Intl.DateTimeFormat("fa-IR", {
  month: "numeric",
  day: "numeric",
  timeZone: "Asia/Tehran",
});
const percent = new Intl.NumberFormat("fa-IR", {
  style: "percent",
  maximumFractionDigits: 1,
});
/** @typedef {{lines:{id:string,name:string}[],canPrint:boolean,actions:{waitingBaskets:number,openDefects:number,incomingIssues:number|null,readyForFinal:number},production:{_id:{day:string,line:string},count:number}[],quality:{_id:string,count:number,passed:number}[],stations:{_id:{line:string,station:string},count:number}[],defects:{_id:string,count:number}[],work:{_id:{line:string,status:string},count:number}[],trendDays:number,defectDays:number,finishedStock?:number,rawStock?:string}} Dashboard */
/** @type {Dashboard} */
const empty = {
  lines: [],
  canPrint: false,
  trendDays: 14,
  defectDays: 30,
  production: [],
  quality: [],
  stations: [],
  defects: [],
  work: [],
  actions: {
    waitingBaskets: 0,
    openDefects: 0,
    incomingIssues: null,
    readyForFinal: 0,
  },
};
const colors = ["#3279c7", "#e36c36", "#329d70", "#b6872b", "#7b69ac"];

/** @param {number|string|undefined} value */
function metricCount(value) {
  if (value === undefined) return "—";
  if (typeof value === "number") return fa.format(value);
  const [whole, fraction] = value.split(".");
  return (
    fa.format(BigInt(whole)) +
    (fraction
      ? "٫" + Array.from(fraction, (digit) => fa.format(Number(digit))).join("")
      : "")
  );
}

/** @param {{title:string,subtitle?:string,action?:import("react").ReactNode,children:import("react").ReactNode}} props */
export function ChartCard({ title, subtitle, action, children }) {
  return (
    <section className="panel dashboard-card">
      <header>
        <div>
          <h2>{title}</h2>
          {subtitle && <small>{subtitle}</small>}
        </div>
        {action}
      </header>
      <div className="chart-body">{children}</div>
    </section>
  );
}

const lineColors = ["#2a78d6", "#f26c35", "#16a875", "#9866bd", "#be8b26"];

/** @param {{rows:{station:string,line:string,count:number}[],lines:string[]}} props */
function StationChart({ rows, lines }) {
  if (!rows.length)
    return <p className="chart-empty">داده‌ای برای ایستگاه‌ها ثبت نشده است.</p>;
  const series = [...new Set([...lines, ...rows.map((row) => row.line)])];
  const groups = new Map();
  for (const { station, line, count } of rows) {
    const counts = groups.get(station) ?? new Map();
    counts.set(line, count);
    groups.set(station, counts);
  }
  const columns = [...groups].map(([station, counts]) => ({
    station,
    values: series.map((line) => counts.get(line) ?? 0),
  }));
  const totals = columns.map(({ values }) =>
    values.reduce((sum, value) => sum + value, 0),
  );
  const peak = Math.max(...totals);
  const step = Math.max(1, Math.ceil(peak / 4));
  const max = step * 4;
  return (
    <>
      <ul className="chart-legend station-legend" aria-label="خط‌های تولید">
        {series.map((line, index) => (
          <li key={line}>
            <i
              style={{ backgroundColor: lineColors[index % lineColors.length] }}
            />
            {line}
          </li>
        ))}
      </ul>
      <div className="station-chart">
        <div className="station-axis" aria-hidden="true">
          {[4, 3, 2, 1, 0].map((level) => (
            <span key={level}>{fa.format(step * level)}</span>
          ))}
        </div>
        <div className="station-chart-scroll">
          <ul className="station-columns">
            {columns.map(({ station, values }, index) => {
              const description = series
                .map((line, i) => line + " · " + fa.format(values[i]))
                .join("، ");
              return (
                <li
                  key={station}
                  tabIndex={0}
                  title={description}
                  aria-label={station + "، " + description}
                  className="station-column"
                >
                  <div className="station-stack">
                    {values.map(
                      (value, i) =>
                        value > 0 && (
                          <span
                            key={series[i]}
                            style={{
                              height: (value / max) * 100 + "%",
                              backgroundColor:
                                lineColors[i % lineColors.length],
                            }}
                          />
                        ),
                    )}
                    {index === totals.indexOf(peak) && (
                      <b style={{ bottom: (peak / max) * 100 + "%" }}>
                        {fa.format(peak)}
                      </b>
                    )}
                  </div>
                  <span className="station-chart-label" dir="auto">
                    {station}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </>
  );
}

/** @param {{rows:{label:string,value:number,group?:string}[],ratio?:boolean,vertical?:boolean,stacked?:boolean}} props */
export function ChartBars({
  rows,
  ratio = false,
  vertical = false,
  stacked = false,
}) {
  if (!rows.length)
    return <p className="chart-empty">داده‌ای برای این بازه ثبت نشده است.</p>;
  const groups = [...new Set(rows.map((row) => row.group).filter(Boolean))];
  const grouped = /** @type {Map<string, typeof rows>} */ (new Map());
  if (stacked)
    for (const row of rows) {
      const current = grouped.get(row.label);
      if (current) current.push(row);
      else grouped.set(row.label, [row]);
    }
  const bars = stacked
    ? [...grouped].map(([label, parts]) => ({
        label,
        parts,
        value: parts.reduce((total, row) => total + row.value, 0),
      }))
    : rows.map((row) => ({ label: row.label, value: row.value, parts: [row] }));
  const max = ratio ? 1 : Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <>
      <ul
        className={
          "chart-bars" +
          (vertical ? " vertical" : "") +
          (stacked ? " stacked" : "")
        }
      >
        {bars.map((row, index) => {
          const value = ratio
            ? percent.format(row.value)
            : fa.format(row.value);
          return (
            <li
              key={index}
              title={[
                row.label,
                ...row.parts.map((part) =>
                  [
                    part.group,
                    ratio ? percent.format(part.value) : fa.format(part.value),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                ),
              ].join(" | ")}
            >
              <span>{row.label}</span>
              <div className="chart-track">
                {row.parts.map((part, partIndex) => (
                  <i
                    key={partIndex}
                    style={{
                      [vertical ? "height" : "width"]:
                        `${(part.value / max) * 100}%`,
                      backgroundColor:
                        colors[
                          Math.max(0, groups.indexOf(part.group)) %
                            colors.length
                        ],
                    }}
                  />
                ))}
              </div>
              <b>{value}</b>
            </li>
          );
        })}
      </ul>
      {groups.length > 1 && (
        <div className="toolbar chart-legend">
          {groups.map((group, index) => (
            <span key={group}>
              <i style={{ backgroundColor: colors[index % colors.length] }} />
              {group}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function DashboardPage({ profile }) {
  const [lineId, setLineId] = useState("");
  const [period, setPeriod] = useState("all");
  const result = useResource(
    "/dashboard?" + new URLSearchParams({ lineId, period }),
    empty,
    0,
  );
  const data = result.data;
  const trendLabel =
    data.trendDays === 1 ? "امروز" : fa.format(data.trendDays) + " روز اخیر";
  const defectLabel =
    data.defectDays === 1 ? "امروز" : fa.format(data.defectDays) + " روز اخیر";
  const can = (/** @type {string} */ permission) =>
    profile.permissions.includes(permission);
  /** @param {string} path */
  function destination(path) {
    if (path === "/finished") return "/finished?tab=stock";
    if (lineId && ["/assembly", "/basket"].includes(path.split("?")[0]))
      return (
        path +
        (path.includes("?") ? "&" : "?") +
        new URLSearchParams({ line: lineId })
      );
    return path;
  }
  const stationTotal = data.stations.reduce(
    (total, row) => total + row.count,
    0,
  );
  const productionTotal = data.production.reduce(
    (total, row) => total + row.count,
    0,
  );
  const checkTotal = data.quality.reduce((total, row) => total + row.count, 0);
  const passedTotal = data.quality.reduce(
    (total, row) => total + row.passed,
    0,
  );
  const stages = /** @type {const} */ ([
    [
      "ورود و انبار مواد",
      "/inventory",
      "inventory:view",
      data.rawStock,
      14,
      40,
      "shipments",
      "قطعه در انبار",
    ],
    [
      "آماده‌سازی سبد",
      "/basket",
      "basket:view",
      data.work
        .filter(
          (row) =>
            row._id.status !== "received" && row._id.status !== "cancelled",
        )
        .reduce((sum, row) => sum + row.count, 0),
      33,
      48,
      "basket",
      "سبد در جریان",
    ],
    [
      "خط مونتاژ",
      "/assembly",
      "assembly:view",
      stationTotal,
      53,
      36,
      "assembly",
      "گوشی در ایستگاه",
    ],
    [
      "QC نهایی و بسته‌بندی",
      "/final-qc",
      "finalQc:view",
      data.actions.readyForFinal,
      72,
      52,
      "final-qc",
      "در صف تست نهایی",
    ],
    [
      "انبار محصول",
      "/finished",
      "finished:view",
      data.finishedStock,
      87,
      38,
      "finished",
      "گوشی جانمایی‌شده",
    ],
  ]);
  const kpis = /** @type {const} */ ([
    [
      "گوشی در خط تولید",
      stationTotal,
      fa.format(data.actions.readyForFinal) + " گوشی منتظر QC نهایی",
      "assembly",
      "assembly:view",
    ],
    [
      "تکمیل‌شده",
      productionTotal,
      trendLabel +
        " · قبولی QC نهایی " +
        (checkTotal ? percent.format(passedTotal / checkTotal) : "—"),
      "final-qc",
      "finalQc:view",
    ],
    [
      "موجودی انبار محصول",
      data.finishedStock,
      "گوشی جانمایی‌شده",
      "finished",
      "finished:view",
    ],
    [
      "مردود و ارجاع فنی",
      data.actions.openDefects,
      "پرونده خرابی باز",
      "defects",
      "defects:view",
    ],
  ]);
  const alerts = /** @type {const} */ ([
    [
      "سبد در انتظار دریافت",
      "/basket?mode=incoming",
      "assembly:approve",
      data.actions.waitingBaskets,
    ],
    [
      "گوشی در انتظار کیفیت نهایی",
      "/final-qc",
      "finalQc:view",
      data.actions.readyForFinal,
    ],
    ["پرونده خرابی باز", "/defects", "defects:view", data.actions.openDefects],
    [
      "محموله با مغایرت",
      "/shipments?status=discrepancy",
      "shipments:view",
      data.actions.incomingIssues ?? 0,
    ],
  ]).filter((row) => row[3] > 0 && can(row[2]));

  return (
    <div className="page-stack insights-print">
      <header className="page-header">
        <div>
          <h1>داشبورد</h1>
          <p className="insights-context">
            {profile.name} · {profile.roleName} · {date.format(new Date())}
          </p>
        </div>
        <div className="toolbar">
          <div className="chips dashboard-lines" aria-label="خط تولید">
            {[{ id: "", name: "همه خطوط" }, ...data.lines].map((line) => (
              <button
                key={line.id}
                aria-pressed={line.id === lineId}
                onClick={() => setLineId(line.id)}
              >
                {line.name}
              </button>
            ))}
          </div>
          <label>
            بازهٔ تاریخ{" "}
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
            >
              <option value="all">بازهٔ پیش‌فرض داشبورد</option>
              <option value="1">امروز</option>
              <option value="7">۷ روز اخیر</option>
              <option value="30">۳۰ روز اخیر</option>
            </select>
          </label>
          {data.canPrint && (
            <button onClick={() => openPrintPreview()}>PDF</button>
          )}
        </div>
      </header>
      {result.loading && <p role="status">در حال دریافت داشبورد…</p>}
      {result.error && <p role="alert">{result.error}</p>}
      <section className="hero">
        <header className="hero-head">
          <div className="hero-sum">
            <span>
              <b>{fa.format(productionTotal)}</b> تکمیل‌شده · {trendLabel}
            </span>
            <span>
              <b>
                {checkTotal ? percent.format(passedTotal / checkTotal) : "—"}
              </b>{" "}
              قبولی QC نهایی
            </span>
          </div>
        </header>
        <div className="hero-scroll">
          <div className="hero-stage">
            <img src={productionImage} alt="" />
            {stages.map(
              ([label, to, permission, count, x, y]) =>
                can(permission) && (
                  <Link
                    key={to}
                    to={destination(to)}
                    className="hotspot"
                    aria-label={label}
                    style={{ left: x + "%", top: y + "%" }}
                  >
                    <span className="hs-ring" />
                    <b className="hs-n">{metricCount(count)}</b>
                    <span className="hs-tip">{label}</span>
                  </Link>
                ),
            )}
          </div>
        </div>
        <ol className="hero-steps">
          {stages.map(
            ([label, to, permission, count, , , icon, hint], index) => {
              const content = (
                <>
                  <span className="hst-ic">
                    <Icon name={icon} size={18} />
                  </span>
                  <span className="hst-t">
                    <small>مرحله {fa.format(index + 1)}</small>
                    <b>{label}</b>
                    <span>{hint}</span>
                  </span>
                  <strong className="hst-n">{metricCount(count)}</strong>
                </>
              );
              return (
                <li key={to}>
                  {can(permission) ? (
                    <Link className="hero-step" to={destination(to)}>
                      {content}
                    </Link>
                  ) : (
                    <span className="hero-step off">{content}</span>
                  )}
                </li>
              );
            },
          )}
        </ol>
      </section>
      <div className="dashboard-kpis">
        {kpis.map(([label, count, note, icon, permission]) => {
          const content = (
            <>
              <div className="k-top">
                {label}
                <span className="k-ic">
                  <Icon name={icon} />
                </span>
              </div>
              <strong className="k-num">
                {count === undefined ? "—" : fa.format(count)}
              </strong>
              <span className="k-sub">{note}</span>
            </>
          );
          return can(permission) ? (
            <Link
              className="panel kpi"
              key={label}
              to={destination("/" + icon)}
            >
              {content}
            </Link>
          ) : (
            <div className="panel kpi" key={label}>
              {content}
            </div>
          );
        })}
      </div>
      <div className="dashboard-charts">
        <ChartCard
          title="گوشی در هر ایستگاه"
          subtitle="به تفکیک خط تولید · همین حالا"
          action={
            can("assembly:view") && (
              <Link
                className="dashboard-chart-action"
                to={destination("/assembly")}
              >
                مشاهده خط
              </Link>
            )
          }
        >
          <StationChart
            rows={data.stations.map((row) => ({
              station: row._id.station,
              line: row._id.line,
              count: row.count,
            }))}
            lines={data.lines
              .filter((row) => !lineId || row.id === lineId)
              .map((row) => row.name)}
          />
        </ChartCard>
        <ChartCard
          title="نیازمند اقدام"
          subtitle={
            fa.format(alerts.reduce((sum, row) => sum + row[3], 0)) + " مورد"
          }
        >
          {alerts.length ? (
            <ul className="dashboard-alerts">
              {alerts.map(([label, to, , count]) => (
                <li key={to}>
                  <Link to={destination(to)}>
                    {label}
                    <span className="badge">{fa.format(count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="chart-empty">موردی برای پیگیری وجود ندارد.</p>
          )}
        </ChartCard>
        <ChartCard
          title="تولید روزانه به تفکیک خط"
          subtitle={"گوشی تکمیل‌شده · " + trendLabel}
        >
          <ChartBars
            vertical
            stacked
            rows={data.production.map((row) => ({
              label: shortDate.format(new Date(row._id.day + "T12:00:00Z")),
              group: row._id.line,
              value: row.count,
            }))}
          />
        </ChartCard>
        <ChartCard
          title="نرخ قبولی QC نهایی"
          subtitle={"درصد تست‌های قبول · " + trendLabel}
        >
          <ChartBars
            vertical
            ratio
            rows={data.quality.map((row) => ({
              label: shortDate.format(new Date(row._id + "T12:00:00Z")),
              value: row.passed / row.count,
            }))}
          />
        </ChartCard>
        <ChartCard
          title="گوشی در جریان تولید هر خط"
          subtitle="سبدها به تفکیک وضعیت"
        >
          <ChartBars
            rows={data.work.map((row) => ({
              label: row._id.line,
              group:
                basketStatus[
                  /** @type {keyof typeof basketStatus} */ (row._id.status)
                ] ?? row._id.status,
              value: row.count,
            }))}
          />
        </ChartCard>
        <ChartCard
          title="خرابی‌ها به تفکیک قطعه"
          subtitle={"پرونده‌های خرابی · " + defectLabel}
        >
          <ChartBars
            rows={data.defects.map((row) => ({
              label: row._id,
              value: row.count,
            }))}
          />
        </ChartCard>
      </div>
    </div>
  );
}
