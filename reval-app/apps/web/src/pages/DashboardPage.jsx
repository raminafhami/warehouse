import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import productionImage from "../assets/login-production.webp";
import { Icon } from "../components/Icon.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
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
/** @typedef {{stationKeys:{code:string,name:string}[],technical:{id:string,imei?:string,code:string,test?:string}[],technicalCount:number,rework:{code:string,imei?:string,lineId:string}[],reworkCount:number,waitingPack:number,waitingCarton:number,waitingPlacement:number,stockToShip:number,shipmentDiscrepancies:{id:string,code:string,reason?:string}[],shipmentDiscrepancyCount:number,shipmentsReceived?:number,lineCartons:number,waitingHandovers:number,imeiPending:number,imeiErrors:number,freePairs:number|null,newDefects:number,defectiveParts:number,lowStock:{id:string,line:string,items:{name:string,balance:string}[]}[]}} DashboardDetails */
/** @typedef {{lines:{id:string,name:string}[],canPrint:boolean,actions:{waitingBaskets:number,openDefects:number,incomingIssues:number|null,readyForFinal:number},production:{_id:{day:string,line:string},count:number}[],quality:{_id:string,count:number,passed:number}[],stations:{_id:{line:string,station:string,code?:string},count:number}[],defects:{_id:string,count:number}[],work:{_id:{line:string,status:string},count:number}[],trendDays:number,defectDays:number,summaryDays:number,dayKeys:string[],details:DashboardDetails,finalByLine:{_id:string,value:number}[],finishedStock?:number,rawStock?:string,sharedRawStock?:string}} Dashboard */
/** @type {Dashboard} */
const empty = {
  lines: [],
  canPrint: false,
  trendDays: 14,
  defectDays: 30,
  summaryDays: 7,
  dayKeys: [],
  finalByLine: [],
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
  details: {
    stationKeys: [],
    technical: [],
    technicalCount: 0,
    rework: [],
    reworkCount: 0,
    waitingPack: 0,
    waitingCarton: 0,
    waitingPlacement: 0,
    stockToShip: 0,
    shipmentDiscrepancies: [],
    shipmentDiscrepancyCount: 0,
    lineCartons: 0,
    waitingHandovers: 0,
    imeiPending: 0,
    imeiErrors: 0,
    freePairs: null,
    newDefects: 0,
    defectiveParts: 0,
    lowStock: [],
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

const lineColors = ["#2a78d6", "#eb6834", "#1baf7a", "#9866bd", "#be8b26"];

/** @param {{rows:{key:string,line:string,count:number}[],lines:string[],visibleLines?:string[],categories:{key:string,label:string}[],labelStep?:number}} props */
export function StackedChart({
  rows,
  lines,
  visibleLines = lines,
  categories,
  labelStep = 1,
}) {
  if (!categories.length || !visibleLines.length)
    return <p className="chart-empty">داده‌ای برای نمایش وجود ندارد.</p>;
  const series = [
    ...new Set([...visibleLines, ...rows.map((row) => row.line)]),
  ];
  const groups = new Map(
    categories.map(({ key, label }) => [key, { label, counts: new Map() }]),
  );
  for (const { key, line, count } of rows) {
    const category = groups.get(key);
    if (!category) continue;
    const { counts } = category;
    counts.set(line, count);
  }
  const columns = [...groups].map(([key, { label, counts }]) => ({
    key,
    label,
    values: series.map((line) => counts.get(line) ?? 0),
  }));
  const totals = columns.map(({ values }) =>
    values.reduce((sum, value) => sum + value, 0),
  );
  const peak = Math.max(...totals);
  const step = Math.max(1, Math.ceil(peak / 4));
  const max = step * 4;
  const color = (/** @type {string} */ line) =>
    lineColors[
      (lines.indexOf(line) < 0 ? series.indexOf(line) : lines.indexOf(line)) %
        lineColors.length
    ];
  return (
    <>
      <ul className="chart-legend station-legend" aria-label="خط‌های تولید">
        {series.map((line) => (
          <li key={line}>
            <i style={{ backgroundColor: color(line) }} />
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
            {columns.map(({ key, label, values }, index) => {
              const description = series
                .map((line, i) => line + " · " + fa.format(values[i]))
                .join("، ");
              return (
                <li
                  key={key}
                  tabIndex={0}
                  title={description}
                  aria-label={label + "، " + description}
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
                              backgroundColor: color(series[i]),
                            }}
                          />
                        ),
                    )}
                    {totals[index] > 0 && (
                      <b style={{ bottom: (totals[index] / max) * 100 + "%" }}>
                        {fa.format(totals[index])}
                      </b>
                    )}
                  </div>
                  <span className="station-chart-label" dir="auto">
                    {index % labelStep === 0 || index === columns.length - 1
                      ? label
                      : " "}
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

/** @param {{rows:{label:string,value:number,group?:string}[],ratio?:boolean,vertical?:boolean,stacked?:boolean,color?:string,unit?:string}} props */
export function ChartBars({
  rows,
  ratio = false,
  vertical = false,
  stacked = false,
  color,
  unit = "",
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
                        color ??
                        colors[
                          Math.max(0, groups.indexOf(part.group)) %
                            colors.length
                        ],
                    }}
                  />
                ))}
              </div>
              <b>
                {value}
                {unit && " " + unit}
              </b>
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

/** @param {{days:string[],rows:Dashboard["quality"]}} props */
function QualityTrend({ days, rows }) {
  const values = new Map(
    rows.map((item) => [
      item._id,
      item.count ? item.passed / item.count : null,
    ]),
  );
  const x = (/** @type {number} */ index) =>
    42 + (days.length > 1 ? (index * 456) / (days.length - 1) : 228);
  const y = (/** @type {number} */ value) => 14 + (1 - value) * 156;
  const points = days.map((day, index) => ({
    day,
    value: values.get(day),
    x: x(index),
  }));
  if (!points.some((point) => point.value != null))
    return <p className="chart-empty">برای این بازه تست نهایی ثبت نشده است.</p>;
  let open = false;
  const path = points
    .map((point) => {
      if (point.value == null) {
        open = false;
        return "";
      }
      const segment = (open ? "L" : "M") + point.x + "," + y(point.value);
      open = true;
      return segment;
    })
    .join(" ");
  return (
    <div className="dashboard-quality-trend">
      <ul className="chart-legend station-legend">
        <li>
          <i style={{ backgroundColor: lineColors[0] }} /> قبولی
        </li>
      </ul>
      <svg
        viewBox="0 0 520 206"
        role="img"
        aria-label="نمودار نرخ قبولی روزانه QC نهایی"
      >
        {[1, 0.75, 0.5, 0.25, 0].map((value) => (
          <g key={value}>
            <line
              x1="42"
              x2="498"
              y1={y(value)}
              y2={y(value)}
              className="dashboard-gridline"
            />
            <text x="34" y={y(value) + 4} textAnchor="end">
              {percent.format(value)}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke={lineColors[0]} strokeWidth="2.5" />
        {points.map(({ day, value, x }, index) => (
          <g key={day}>
            {value != null && (
              <circle
                cx={x}
                cy={y(value)}
                r="3.5"
                fill={lineColors[0]}
                tabIndex={0}
              >
                <title>
                  {shortDate.format(new Date(day + "T12:00:00Z"))} ·{" "}
                  {percent.format(value)}
                </title>
              </circle>
            )}
            {(days.length <= 8 ||
              index % 2 === 0 ||
              index === days.length - 1) && (
              <text x={x} y="191" textAnchor="middle">
                {shortDate.format(new Date(day + "T12:00:00Z"))}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function DashboardPage({ profile }) {
  const [params, setParams] = useSearchParams();
  const lineId = params.get("line") ?? "";
  const period = ["1", "7", "30"].includes(params.get("period") ?? "")
    ? String(params.get("period"))
    : "all";
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const [hover, setHover] = useState("");
  const [refresh, reload] = useState(0);
  const filters = new URLSearchParams({
    ...(lineId ? { lineId } : {}),
    period,
  });
  const options = useResource(
    "/dashboard/options",
    /** @type {Dashboard["lines"]} */ ([]),
    0,
  );
  const result = useResource("/dashboard?" + filters, empty, refresh);
  const data = result.data;
  const can = (/** @type {string} */ permission) =>
    profile.permissions.includes(permission);
  const lineOptions = options.loading ? data.lines : options.data;
  const lines = lineOptions.map((line) => line.name);
  const visibleLines = lineOptions
    .filter((line) => !lineId || line.id === lineId)
    .map((line) => line.name);
  const selectedLine = lineOptions.find((line) => line.id === lineId);
  const details = data.details;

  /** @param {string} key @param {string} value */
  function filter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setPrintError("");
    setParams(next, { replace: true });
  }
  /** @param {number} days */
  const daysLabel = (days) =>
    days === 1 ? "امروز" : fa.format(days) + " روز اخیر";
  const summaryLabel = daysLabel(data.summaryDays);
  const summaryFrom = data.dayKeys.at(-data.summaryDays) ?? "";
  const productionTotal = data.production
    .filter((row) => row._id.day >= summaryFrom)
    .reduce((sum, row) => sum + row.count, 0);
  const qualitySummary = data.quality.filter((row) => row._id >= summaryFrom);
  const checkTotal = qualitySummary.reduce((sum, row) => sum + row.count, 0);
  const passedTotal = qualitySummary.reduce((sum, row) => sum + row.passed, 0);
  const rate = checkTotal ? percent.format(passedTotal / checkTotal) : "—";
  const stationTotal = data.stations.reduce((sum, row) => sum + row.count, 0);
  const reworkCount = details.technicalCount + details.reworkCount;
  const openBaskets = data.work.filter((row) =>
    ["preparing", "ready", "handed_over"].includes(row._id.status),
  );
  const baskets = openBaskets.reduce((sum, row) => sum + row.count, 0);
  const unfinishedBaskets = openBaskets
    .filter((row) => row._id.status === "preparing")
    .reduce((sum, row) => sum + row.count, 0);
  const raw = data.rawStock ?? data.sharedRawStock;
  const discrepancyNote = details.shipmentDiscrepancyCount
    ? fa.format(details.shipmentDiscrepancyCount) + " مغایرت باز"
    : "قطعه در انبار";

  /** @param {string} path @param {string} [contextLine] */
  function destination(path, contextLine = lineId) {
    if (
      contextLine &&
      ["/assembly", "/basket"].includes(path.split("?")[0]) &&
      !path.includes("line=")
    )
      return (
        path +
        (path.includes("?") ? "&" : "?") +
        new URLSearchParams({ line: contextLine })
      );
    return path;
  }
  const stages = /** @type {const} */ ([
    [
      "ورود و انبار مواد",
      "/inventory",
      "inventory:view",
      raw,
      14,
      40,
      "shipments",
      discrepancyNote,
    ],
    [
      "آماده‌سازی سبد",
      "/basket",
      "basket:view",
      baskets,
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
      reworkCount ? fa.format(reworkCount) + " نیازمند رسیدگی" : "بدون توقف",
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
      "/finished?tab=stock",
      "finished:view",
      data.finishedStock,
      87,
      38,
      "finished",
      fa.format(details.stockToShip) + " آماده ارسال",
    ],
  ]);
  const kpis = /** @type {const} */ ([
    [
      "گوشی در خط تولید",
      stationTotal,
      fa.format(data.actions.readyForFinal) + " گوشی منتظر QC نهایی",
      "assembly",
      "assembly:view",
      "/assembly",
    ],
    [
      "تکمیل‌شده",
      productionTotal,
      summaryLabel + " · قبولی QC نهایی " + rate,
      "final-qc",
      "finalQc:view",
      "/final-qc",
    ],
    [
      "موجودی انبار محصول",
      data.finishedStock,
      fa.format(details.stockToShip) + " گوشی آماده ارسال",
      "finished",
      "finished:view",
      "/finished?tab=stock",
    ],
    [
      "مردود و ارجاع فنی",
      reworkCount,
      fa.format(details.newDefects) + " پرونده خرابی در " + summaryLabel,
      "defects",
      "stageQc:view",
      "/stage-qc?tab=technical",
    ],
    [
      "محموله‌های دریافتی",
      details.shipmentsReceived,
      details.shipmentDiscrepancyCount ? discrepancyNote : "در " + summaryLabel,
      "shipments",
      "shipments:view",
      "/shipments",
    ],
    [
      "موجودی مواد اولیه",
      raw,
      "قطعه در انبار",
      "inventory",
      "inventory:view",
      "/inventory",
    ],
    [
      "کارتن در اختیار تولید",
      details.lineCartons,
      details.waitingHandovers
        ? fa.format(details.waitingHandovers) + " حواله منتظر تأیید"
        : "قابل‌برداشت در خط",
      "handover",
      "handover:view",
      "/handover",
    ],
    [
      "سبد در جریان",
      baskets,
      "در حال آماده‌سازی یا تحویل",
      "basket",
      "basket:view",
      "/basket",
    ],
    [
      "قطعه معیوب در خط",
      details.defectiveParts,
      "منتظر تحویل به انبار معیوبی",
      "defects",
      "defects:view",
      "/defects?tab=parts",
    ],
  ])
    .filter((row) => can(row[4]))
    .slice(0, 4);

  /** @type {{key:string,title:string,text:string,tone:string,to:string}[]} */
  const alerts = [];
  if (can("stageQc:view") || can("defects:view"))
    for (const issue of details.technical)
      alerts.push({
        key: "technical-" + issue.id,
        title: "ارجاع به مسئول فنی",
        tone: "bad",
        text:
          "گوشی " +
          (issue.imei || issue.code) +
          " در خط متوقف است و منتظر تصمیم فنی است.",
        to: can("defects:view")
          ? "/defects/cases/" + issue.id
          : "/stage-qc?tab=technical",
      });
  if (can("finalQc:view"))
    for (const issue of details.rework)
      alerts.push({
        key: "rework-" + issue.code,
        title: "مردود در QC نهایی",
        tone: "bad",
        text:
          "گوشی " +
          (issue.imei || issue.code) +
          " برای اصلاح به ایستگاه ارجاع شده است.",
        to: can("assembly:view")
          ? destination("/assembly", issue.lineId)
          : "/final-qc",
      });
  if (can("handover:view"))
    for (const item of details.lowStock)
      alerts.push({
        key: "stock-" + item.id,
        title: "موجودی " + item.line + " کم است",
        tone: "warn",
        text:
          item.items
            .map((row) => row.name + " " + metricCount(row.balance))
            .join("، ") + " (کمتر از حداقل کنار خط).",
        to: "/handover",
      });
  if (can("shipments:view"))
    for (const issue of details.shipmentDiscrepancies)
      alerts.push({
        key: "shipment-" + issue.id,
        title: "مغایرت دریافت باز",
        tone: "warn",
        text:
          "محموله " + issue.code + (issue.reason ? " · " + issue.reason : ""),
        to: "/shipments/" + issue.id,
      });
  /** @type {[string, string, string, number, string, string][]} */
  const pending = [
    [
      "handover:view",
      "حواله در انتظار تأیید خط",
      "حواله هنوز در خط تأیید نشده است.",
      details.waitingHandovers,
      "/handover?tab=deliveries",
      "info",
    ],
    [
      "basket:view",
      "سبد ناقص",
      "سبد در حال آماده‌سازی است.",
      unfinishedBaskets,
      "/basket",
      "info",
    ],
    [
      "assembly:approve",
      "سبد منتظر دریافت",
      "سبد تحویل مونتاژ شده و منتظر تأیید دریافت است.",
      data.actions.waitingBaskets,
      "/basket?mode=incoming",
      "info",
    ],
    [
      "imei:view",
      "ثبت در همتا",
      "گوشی تولیدشده در انتظار ثبت در همتاست.",
      details.imeiPending,
      "/imei?tab=hamta",
      "info",
    ],
    [
      "finalQc:view",
      "در انتظار بسته‌بندی",
      "گوشی QC نهایی را گذرانده و آماده بسته‌بندی است.",
      details.waitingPack,
      "/final-qc?view=packing",
      "info",
    ],
    [
      "finished:view",
      "جعبه منتظر کارتن‌بندی",
      "جعبهٔ گوشی آمادهٔ قرار گرفتن در کارتن است.",
      details.waitingCarton,
      "/finished?tab=packing",
      "info",
    ],
    [
      "finished:view",
      "کارتن جانمایی‌نشده",
      "کارتن بسته‌شده هنوز جانمایی نشده است.",
      details.waitingPlacement,
      "/finished?tab=placement",
      "warn",
    ],
    [
      "imei:view",
      "خطای IMEI",
      "شناسه نیازمند پیگیری است.",
      details.imeiErrors,
      "/imei",
      "bad",
    ],
    [
      "defects:view",
      "قطعه معیوب تحویل‌نشده",
      "قطعه هنوز به انبار معیوبی تحویل نشده است.",
      details.defectiveParts,
      "/defects?tab=parts",
      "warn",
    ],
  ];
  for (const [permission, title, text, count, to, tone] of pending)
    if (count > 0 && can(permission))
      alerts.push({
        key: title,
        title,
        text: fa.format(count) + " " + text,
        to,
        tone,
      });
  if (can("imei:view") && details.freePairs !== null && details.freePairs < 20)
    alerts.push({
      key: "free-imei",
      title: "IMEI آزاد کم است",
      text:
        "فقط " + fa.format(details.freePairs) + " IMEI آزاد باقی مانده است.",
      to: "/imei",
      tone: "warn",
    });
  const hiddenAlerts =
    Math.max(0, details.technicalCount - details.technical.length) +
    Math.max(0, details.reworkCount - details.rework.length) +
    Math.max(
      0,
      details.shipmentDiscrepancyCount - details.shipmentDiscrepancies.length,
    );
  const totalAlerts = alerts.length + hiddenAlerts;

  const dayCategories = data.dayKeys.map((day) => ({
    key: day,
    label: shortDate.format(new Date(day + "T12:00:00Z")),
  }));
  const stationCategories = [
    ...new Map([
      ...details.stationKeys.map(
        (station) => /** @type {const} */ ([station.code, station.name]),
      ),
      ...data.stations.map(
        (station) =>
          /** @type {const} */ ([
            station._id.code ?? station._id.station,
            station._id.station,
          ]),
      ),
    ]).entries(),
  ].map(([key, label]) => ({ key, label }));
  const lineWork = visibleLines.map((line) => ({
    label: line,
    value:
      openBaskets
        .filter((row) => row._id.line === line)
        .reduce((sum, row) => sum + row.count, 0) +
      data.stations
        .filter((row) => row._id.line === line)
        .reduce((sum, row) => sum + row.count, 0) +
      (data.finalByLine.find((row) => row._id === line)?.value ?? 0),
    group: line,
  }));
  const tasks = /** @type {const} */ ([
    [
      "shipments",
      "ورود محموله",
      "/shipments",
      "ثبت یا تکمیل دریافت محموله",
      details.shipmentDiscrepancyCount,
    ],
    [
      "handover",
      "تحویل به تولید",
      "/handover",
      "پیگیری حواله‌های تحویل قطعات",
      details.waitingHandovers,
    ],
    [
      "basket",
      "آماده‌سازی سبد",
      "/basket",
      "آماده‌سازی قطعات گوشی",
      unfinishedBaskets,
    ],
    [
      "assembly",
      "خط مونتاژ",
      "/assembly",
      "اسکن ورود و انجام عملیات ایستگاه",
      stationTotal,
    ],
    [
      "final-qc",
      "QC نهایی و بسته‌بندی",
      "/final-qc",
      "تأیید کیفیت و برچسب جعبه",
      data.actions.readyForFinal,
    ],
    [
      "finished",
      "انبار محصول",
      "/finished",
      "کارتن‌بندی و جانمایی محصول",
      details.waitingCarton,
    ],
  ])
    .filter(([icon]) => {
      const module = icon === "final-qc" ? "finalQc" : icon;
      return (
        can(module + ":view") &&
        (can(module + ":create") || can(module + ":scan"))
      );
    })
    .slice(0, 4);
  const compactRole =
    profile.permissions.filter((permission) => permission.endsWith(":view"))
      .length <= 7;
  const charts =
    can("finalQc:view") || can("assembly:view") || can("reports:view");

  async function print() {
    setPrintError("");
    setPrinting(true);
    try {
      await request(
        "/dashboard?" +
          new URLSearchParams({
            ...Object.fromEntries(filters),
            print: "true",
          }),
      );
      openReportPrintPreview({
        title: "خلاصه داشبورد",
        context: [summaryLabel, selectedLine?.name ?? "همه خطوط"],
        headers: ["شاخص", "مقدار", "توضیح"],
        rows: kpis.map(([label, count, note]) => [
          label,
          metricCount(count),
          note,
        ]),
      });
    } catch (issue) {
      setPrintError(errorMessage(issue));
    } finally {
      setPrinting(false);
    }
  }

  return (
    <div className="page-stack insights-print dashboard-reference">
      <header className="page-header dashboard-header">
        <div>
          <h1>داشبورد</h1>
          <div className="insights-context">
            {profile.name} · {profile.roleName} ·{" "}
            <details className="dashboard-period">
              <summary aria-label="بازهٔ تاریخ">
                {date.format(new Date())}
                {period !== "all" ? " · " + summaryLabel : ""}
              </summary>
              <div className="panel dashboard-period-menu">
                {[
                  ["", "بازهٔ پیش‌فرض"],
                  ["1", "امروز"],
                  ["7", "۷ روز اخیر"],
                  ["30", "۳۰ روز اخیر"],
                ].map(([value, name]) => (
                  <button
                    key={value}
                    aria-pressed={(period === "all" ? "" : period) === value}
                    onClick={(event) => {
                      event.currentTarget
                        .closest("details")
                        ?.removeAttribute("open");
                      filter("period", value);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </details>
          </div>
        </div>
        <div className="toolbar">
          <div
            className="dashboard-filter-buttons"
            role="group"
            aria-label="خط تولید"
          >
            {[{ id: "", name: "همه خطوط" }, ...lineOptions].map((line) => (
              <button
                key={line.id}
                aria-pressed={line.id === lineId}
                onClick={() =>
                  line.id === lineId
                    ? reload((value) => value + 1)
                    : filter("line", line.id)
                }
              >
                {line.name}
              </button>
            ))}
          </div>
          {can("dashboard:pdf") && (
            <button
              className="dashboard-pdf"
              disabled={result.loading || Boolean(result.error) || printing}
              onClick={() => void print()}
            >
              <Icon name="pdf" size={15} /> PDF
            </button>
          )}
        </div>
      </header>
      {result.loading && (
        <span className="dashboard-sr" role="status">
          در حال دریافت داشبورد…
        </span>
      )}
      {(result.error || printError) && (
        <p role="alert">{result.error || printError}</p>
      )}
      <section className="hero" aria-label="نمای زنده تولید">
        <header className="hero-head">
          <div className="hero-sum">
            <span>
              <b>{result.loading ? "—" : fa.format(productionTotal)}</b>{" "}
              تکمیل‌شده در {summaryLabel}
            </span>
            <span>
              <b>{rate}</b> قبولی QC نهایی
            </span>
          </div>
        </header>
        <div className="hero-scroll">
          <div className="hero-stage">
            <img src={productionImage} alt="" draggable={false} />
            {stages.map(([label, to, permission, count, x, y]) => {
              const accessible = can(permission);
              const props = {
                className:
                  "hotspot" +
                  (hover === to ? " on" : "") +
                  (!accessible ? " off" : "") +
                  (x < 20 ? " edge-start" : x > 80 ? " edge-end" : ""),
                style: { left: x + "%", top: y + "%" },
                "aria-label": label,
              };
              const content = (
                <>
                  <span className="hs-ring" />
                  <b className="hs-n">
                    {accessible && !result.loading ? metricCount(count) : "—"}
                  </b>
                  <span className="hs-tip">{label}</span>
                </>
              );
              return accessible ? (
                <Link
                  key={to}
                  to={destination(to)}
                  {...props}
                  onMouseEnter={() => setHover(to)}
                  onMouseLeave={() => setHover("")}
                  onFocus={() => setHover(to)}
                  onBlur={() => setHover("")}
                >
                  {content}
                </Link>
              ) : (
                <span key={to} {...props}>
                  {content}
                </span>
              );
            })}
          </div>
        </div>
        <ol className="hero-steps">
          {stages.map(
            ([label, to, permission, count, , , icon, note], index) => {
              const accessible = can(permission);
              const className =
                "hero-step" +
                (hover === to ? " on" : "") +
                (!accessible ? " off" : "");
              const content = (
                <>
                  <span className="hst-ic">
                    <Icon name={icon} size={17} />
                  </span>
                  <span className="hst-t">
                    <small>مرحله {fa.format(index + 1)}</small>
                    <b>{label}</b>
                    <span>{accessible ? note : "بدون دسترسی"}</span>
                  </span>
                  <strong className="hst-n">
                    {accessible && !result.loading ? metricCount(count) : "—"}
                  </strong>
                </>
              );
              return (
                <li key={to}>
                  {accessible ? (
                    <Link
                      className={className}
                      to={destination(to)}
                      onMouseEnter={() => setHover(to)}
                      onMouseLeave={() => setHover("")}
                      onFocus={() => setHover(to)}
                      onBlur={() => setHover("")}
                    >
                      {content}
                    </Link>
                  ) : (
                    <span className={className}>{content}</span>
                  )}
                </li>
              );
            },
          )}
        </ol>
      </section>
      {compactRole && tasks.length > 0 && (
        <div className="dashboard-tasks">
          {tasks.map(([icon, label, to, text, count]) => (
            <Link
              className="panel dashboard-task"
              to={destination(to)}
              key={icon}
            >
              <Icon name={icon} size={22} />
              <span>
                <b>{label}</b>
                <small>{text}</small>
              </span>
              <strong>{fa.format(count)}</strong>
            </Link>
          ))}
        </div>
      )}
      {kpis.length > 0 && (
        <div className="dashboard-kpis">
          {kpis.map(([label, count, note, icon, , to]) => (
            <Link className="panel kpi" key={label} to={destination(to)}>
              <div className="k-top">
                {label}
                <span className="k-ic">
                  <Icon name={icon} size={17} />
                </span>
              </div>
              <strong className="k-num">
                {result.loading ? "—" : metricCount(count)}
              </strong>
              <span className="k-sub">{note}</span>
            </Link>
          ))}
        </div>
      )}
      <div className="dashboard-charts">
        {can("assembly:view") && (
          <ChartCard
            title="گوشی در هر ایستگاه"
            subtitle="به تفکیک خط تولید · همین حالا"
            action={
              <Link
                className="dashboard-chart-action"
                to={destination("/assembly")}
              >
                مشاهده خط
              </Link>
            }
          >
            <StackedChart
              lines={lines}
              visibleLines={visibleLines}
              categories={stationCategories}
              rows={data.stations.map((row) => ({
                key: row._id.code ?? row._id.station,
                line: row._id.line,
                count: row.count,
              }))}
            />
          </ChartCard>
        )}
        <ChartCard
          title="نیازمند اقدام"
          subtitle={totalAlerts ? fa.format(totalAlerts) + " مورد" : undefined}
        >
          {alerts.length ? (
            <ul className="dashboard-alerts">
              {alerts.slice(0, 6).map((row) => (
                <li key={row.key}>
                  <Link to={destination(row.to)}>
                    <span
                      className={"dashboard-alert-dot " + row.tone}
                      aria-hidden="true"
                    />
                    <span>
                      <strong>{row.title}</strong>
                      <small>{row.text}</small>
                    </span>
                    <span
                      className="dashboard-alert-chevron"
                      aria-hidden="true"
                    >
                      ‹
                    </span>
                  </Link>
                </li>
              ))}
              {totalAlerts > 6 && (
                <li className="dashboard-alert-more">
                  و {fa.format(totalAlerts - 6)} مورد دیگر
                </li>
              )}
            </ul>
          ) : (
            <p className="chart-empty">موردی برای رسیدگی نیست</p>
          )}
        </ChartCard>
      </div>
      {charts && (
        <div className="dashboard-charts">
          <ChartCard
            title="تولید روزانه به تفکیک خط"
            subtitle={"گوشی تکمیل‌شده · " + daysLabel(data.trendDays)}
          >
            <StackedChart
              lines={lines}
              visibleLines={visibleLines}
              categories={dayCategories}
              rows={data.production.map((row) => ({
                key: row._id.day,
                line: row._id.line,
                count: row.count,
              }))}
            />
          </ChartCard>
          <ChartCard
            title="نرخ قبولی QC نهایی"
            subtitle={"درصد تست‌های قبول · " + daysLabel(data.trendDays)}
          >
            <QualityTrend days={data.dayKeys} rows={data.quality} />
          </ChartCard>
          <ChartCard
            title="گوشی در جریان تولید"
            subtitle="هر خط · از آماده‌سازی سبد تا QC نهایی"
          >
            <ChartBars rows={lineWork} />
          </ChartCard>
          <ChartCard
            title="خرابی‌ها به تفکیک قطعه"
            subtitle={"پرونده‌های خرابی · " + daysLabel(data.defectDays)}
          >
            <ChartBars
              rows={data.defects.map((row) => ({
                label: row._id,
                value: row.count,
              }))}
            />
          </ChartCard>
        </div>
      )}
    </div>
  );
}
