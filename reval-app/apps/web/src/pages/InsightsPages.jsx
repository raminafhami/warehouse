import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { accountLabels } from "../inventory/api.js";
import { ChartBars, ChartCard, StackedChart } from "./DashboardPage.jsx";
import { errorMessage, request } from "../request/identity.js";
import "./ReportsPage.css";
import "./TraceQuality.css";

const time = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});
const chartDate = new Intl.DateTimeFormat("fa-IR", {
  month: "numeric",
  day: "numeric",
  timeZone: "Asia/Tehran",
});
const reportLabels = {
  shipments: "محموله‌های ورودی",
  pallets: "پالت‌ها",
  material: "کارتن‌ها و بچ",
  balances: "موجودی قطعات",
  "inventory-locations": "جانمایی و موقعیت کالا",
  "inventory-moves": "انتقال بین مکان‌ها",
  "warehouse-flow": "ورودی و خروجی انبار",
  "inventory-adjustments": "مغایرت و اصلاح موجودی",
  "receipt-issues": "مغایرت دریافت",
  ledger: "گردش و تطبیق دفتر",
  handover: "درخواست‌های قطعه",
  "handover-deliveries": "حواله‌های تحویل",
  "handover-cartons": "کارتن‌های تحویل‌شده",
  "line-stock": "موجودی در اختیار تولید",
  baskets: "گوشی‌های آماده‌سازی‌شده",
  "basket-ready": "سبدهای تکمیل‌شده",
  "basket-open": "سبدهای ناقص",
  "basket-parts": "قطعات اختصاص‌یافته",
  "basket-operators": "عملکرد اپراتورها",
  "basket-duration": "مدت‌زمان آماده‌سازی",
  assembly: "مراجعه‌های مونتاژ",
  "assembly-queue": "وضعیت گوشی‌ها در هر ایستگاه",
  "assembly-transferred": "گوشی‌های منتقل‌شده از ایستگاه",
  "assembly-delays": "توقف‌ها و تأخیرها",
  "assembly-station-time": "زمان انجام مراحل",
  "assembly-station-count": "تعداد تکمیل‌شده در هر ایستگاه",
  "assembly-operators": "عملکرد خط تولید",
  "production-completed": "گوشی‌های تکمیل‌شده",
  stage: "نتایج تست مرحله‌ای",
  "stage-pass": "تست‌های موفق",
  "stage-fail": "تست‌های ناموفق",
  "stage-review": "تست‌های نیازمند بررسی",
  "stage-retest": "تست‌های مجدد",
  final: "گزارش کیفیت نهایی",
  defects: "پرونده‌های خرابی",
  "defective-parts": "تعداد و نوع قطعات معیوب",
  returns: "اسناد مرجوعی تأمین‌کننده",
  "supplier-returns-open": "قطعات در انتظار مرجوعی",
  "supplier-returns-sent": "قطعات ارسال‌شده برای مرجوعی",
  finished: "کارتن‌ها و موقعیت نگهداری",
  "finished-stock": "موجودی بر اساس مدل",
  "finished-imei": "موجودی بر اساس IMEI",
  "finished-ready": "گوشی‌های آماده ارسال",
  distribution: "ارسال به فروشندگان",
  "distribution-delivered": "تعداد گوشی‌های تحویل‌شده",
  "distribution-imei": "فهرست IMEIهای هر فروشنده",
  "distribution-history": "تاریخچه توزیع",
  "distribution-status": "وضعیت سفارش‌های ارسال",
  audit: "فعالیت کاربران",
  "audit-changes": "تغییرات اطلاعات پایه و دسترسی‌ها",
  "audit-rejected": "عملیات ناموفق و رد‌شده",
};
const reportGroups = /** @type {const} */ ([
  {
    title: "انبار اولیه",
    icon: "inventory",
    reports: [
      "shipments",
      "pallets",
      "material",
      "balances",
      "inventory-locations",
      "inventory-moves",
      "warehouse-flow",
      "inventory-adjustments",
      "receipt-issues",
      "ledger",
    ],
  },
  {
    title: "تحویل به تولید",
    icon: "handover",
    reports: [
      "handover-deliveries",
      "handover-cartons",
      "line-stock",
      "handover",
    ],
  },
  {
    title: "آماده‌سازی گوشی",
    icon: "basket",
    reports: [
      "baskets",
      "basket-ready",
      "basket-open",
      "basket-parts",
      "basket-operators",
      "basket-duration",
    ],
  },
  {
    title: "مونتاژ",
    icon: "assembly",
    reports: [
      "assembly",
      "assembly-queue",
      "assembly-transferred",
      "assembly-station-count",
      "assembly-station-time",
      "assembly-delays",
      "assembly-operators",
      "production-completed",
    ],
  },
  {
    title: "کنترل کیفیت",
    icon: "final-qc",
    reports: [
      "stage",
      "stage-pass",
      "stage-fail",
      "stage-review",
      "stage-retest",
      "final",
    ],
  },
  {
    title: "قطعات معیوب",
    icon: "defects",
    reports: [
      "defective-parts",
      "defects",
      "supplier-returns-open",
      "supplier-returns-sent",
      "returns",
    ],
  },
  {
    title: "محصول نهایی",
    icon: "finished",
    reports: [
      "finished",
      "finished-stock",
      "finished-imei",
      "finished-ready",
      "production-completed",
    ],
  },
  {
    title: "توزیع",
    icon: "shipments",
    reports: [
      "distribution",
      "distribution-delivered",
      "distribution-imei",
      "distribution-history",
      "distribution-status",
    ],
  },
  {
    title: "ممیزی",
    icon: "pdf",
    reports: ["audit", "audit-changes", "audit-rejected"],
  },
]);
const reportPageSize = 15;

const traceLabels = {
  units: "گوشی و IMEI",
  parts: "قطعهٔ نصب‌شده یا معیوب",
  material: "کارتن مواد یا بچ",
  shipments: "محموله",
  pallets: "پالت",
  baskets: "سبد تولید",
  finished: "کارتن محصول",
  suppliers: "تأمین‌کننده",
};
const statuses = {
  approved: "تأییدشده",
  receiving: "در حال دریافت",
  received: "دریافت‌شده",
  accepted: "سالم",
  discrepancy: "مغایرت",
  testing: "در آزمون",
  installing: "در حال مونتاژ",
  transferred: "منتقل‌شده",
  open: "باز",
  placed: "جانمایی‌شده",
  closed: "بسته",
  pass: "قبول",
  fail: "رد",
  review: "نیازمند بررسی",
  used: "مصرف‌شده",
  installed: "نصب‌شده",
  allocated: "تخصیص‌یافته",
  requested: "در انتظار تخصیص",
  shipped: "ارسال‌شده",
  delivered: "تحویل‌شده",
  defective: "معیوب",
  defect_store: "قرنطینهٔ معیوبی",
  supplier_return: "تحویل تأمین‌کننده",
  resolved: "رفع‌شده",
  technical: "در انتظار تصمیم فنی",
  escalated: "ارجاع بالاتر",
  replacing: "در انتظار تعویض",
  rework: "در انتظار اصلاح",
  retest: "در انتظار تست مجدد",
  retest_failed: "تست مجدد ناموفق",
  preparing: "در حال آماده‌سازی",
  ready: "آمادهٔ تحویل",
  handed_over: "تحویل مونتاژ شده",
  rejected: "ردشده",
  success: "موفق",
  cancelled: "لغوشده",
  partial: "ناقص",
};
/** @param {string} value */
function localCell(value) {
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))
    return time.format(new Date(value));
  return (
    statuses[/** @type {keyof typeof statuses} */ (value)] ??
    accountLabels[/** @type {keyof typeof accountLabels} */ (value)] ??
    value
  );
}
/** @typedef {{id:string,name:string}} Option */
/** @param {{columns:string[],rows:import('react').ReactNode[][],showEmptyHeaders?:boolean}} props */
function Table({ columns, rows, showEmptyHeaders }) {
  if (!rows.length && !showEmptyHeaders) return <p>رکوردی پیدا نشد.</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((label) => (
              <th key={label}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((value, i) => (
                <td key={i}>{value ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** @typedef {{lines:Option[],columns:{key:string,label:string}[],items:string[][],count:number,dated:boolean,quantity:string|null,canPrint:boolean,canExport:boolean,snapshot:{sku:string,account:string,current:string,expected:string,difference:string,balanced:boolean}[]|null}} Report */
const emptyReport = /** @type {Report} */ ({
  lines: [],
  columns: [],
  items: [],
  count: 0,
  dated: true,
  quantity: null,
  canPrint: false,
  canExport: false,
  snapshot: null,
});
const emptyOverview =
  /** @type {{days:string[],productionByLine:{label:string,group:string,value:number}[],balanceSeries:{label:string,group:string,value:number}[],defectTypes:{label:string,value:number}[],suppliers:{label:string,value:number}[]}} */ ({
    days: [],
    productionByLine: [],
    balanceSeries: [],
    defectTypes: [],
    suppliers: [],
  });
const emptyChoices =
  /** @type {{choices:Record<string,(Option&{code?:string})[]>,dated?:boolean}} */ ({
    choices: {},
  });
const reportPeriods = [
  ["1", "امروز"],
  ["7", "۷ روز"],
  ["30", "۳۰ روز"],
  ["all", "کل دوره"],
];
const reportDims = [
  ["model", "مدل گوشی"],
  ["supplier", "تأمین‌کننده"],
  ["station", "ایستگاه تولید"],
  ["actor", "کاربر"],
];
const reportStockGroups = ["انبار مواد اولیه", "در اختیار خطوط"];
const reportNumberColumns = new Set([
  "quantity",
  "reserved",
  "palletCount",
  "receivedCartons",
  "count",
  "attempt",
  "round",
  "revision",
  "items",
  "units",
  "issued",
  "line",
  "duration",
  "average",
  "longest",
  "baskets",
  "stages",
  "defects",
  "errors",
]);
const reportNumeral = new Intl.NumberFormat("fa-IR");
/** @param {string|undefined} key @param {string} value */
function reportCell(key, value) {
  if (key === "errorRate" && /^\d+(?:\.\d+)?٪$/.test(value))
    return (
      new Intl.NumberFormat("fa-IR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(Number(value.slice(0, -1))) + "٪"
    );
  if (key && reportNumberColumns.has(key) && /^-?\d+(?:\.\d+)?$/.test(value)) {
    const [whole, fraction] = value.split(".");
    return (
      reportNumeral.format(BigInt(whole)) +
      (fraction
        ? "٫" +
          [...fraction]
            .map((digit) => reportNumeral.format(Number(digit)))
            .join("")
        : "")
    );
  }
  return localCell(value) || "—";
}

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function ReportsPage({ profile }) {
  const [url, setUrl] = useSearchParams();
  const canAudit =
    profile.organizationWide && profile.permissions.includes("audit:view");
  const groups = reportGroups.filter(
    (group) => group.title !== "ممیزی" || canAudit,
  );
  const kindParam = url.get("kind") ?? "";
  const groupParam = url.get("group");
  const group =
    groups.find(
      (item) =>
        item.title === groupParam &&
        item.reports.some((key) => key === kindParam),
    ) ??
    groups.find((item) => item.reports.some((key) => key === kindParam)) ??
    groups[0];
  const kind =
    group.reports.find((key) => key === kindParam) ?? group.reports[0];
  const [lineId, setLine] = useState("");
  const [period, setPeriod] = useState("all");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(
    /** @type {Record<string,string>} */ ({}),
  );
  const [page, setPage] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const shared = [
    "shipments",
    "receipt-issues",
    "pallets",
    "material",
    "balances",
    "inventory-locations",
  ].includes(kind);
  const optionPath = new URLSearchParams({
    kind,
    lineId,
    ...(shared ? { shared: "true" } : {}),
  });
  const params = new URLSearchParams({
    ...Object.fromEntries(optionPath),
    period,
    q: query,
    ...chosen,
  });
  const result = useResource(
    "/reports?" + params + "&page=" + page + "&size=" + reportPageSize,
    emptyReport,
    0,
  );
  const options = useResource(
    "/reports/options?" + optionPath,
    emptyChoices,
    0,
  );
  const lineOptions = useResource(
    "/reports/lines",
    /** @type {Option[]} */ ([]),
    0,
  );
  const overview = useResource(
    "/reports/overview?" + new URLSearchParams({ period, lineId }),
    emptyOverview,
    0,
  );
  const data = result.data;
  const title = "گزارش " + reportLabels[kind];
  const dateEnabled = options.data.dated ?? data.dated;
  const currentLine = lineOptions.data.find((item) => item.id === lineId)?.name;
  const periodLabel = dateEnabled
    ? (reportPeriods.find(([key]) => period === key)?.[1] ?? "کل دوره")
    : "ماندهٔ کنونی";
  const context = [
    ...(shared && lineId
      ? ["اطلاعات مشترک انبار"]
      : [currentLine ?? "همه خطوط"]),
    periodLabel,
    ...reportDims.flatMap(([key, label]) => {
      const current = options.data.choices[key]?.find(
        (item) => item.id === chosen[key],
      );
      return current ? [label + " " + current.name] : [];
    }),
    ...(query ? ["شناسه " + query] : []),
  ];

  /** @param {string} key @param {string} [nextGroup] */
  function selectReport(key, nextGroup = group.title) {
    setUrl({ kind: key, group: nextGroup }, { replace: true });
    setChosen({});
    setQuery("");
    setPage(0);
    setPrintError("");
  }
  async function print() {
    if (printing || result.loading || result.error) return;
    setPrinting(true);
    setPrintError("");
    try {
      /** @type {Pick<Report,"columns"|"items"|"count">} */
      const document = await request("/reports?" + params + "&print=true");
      openReportPrintPreview({
        title,
        context: [...context, document.count.toLocaleString("fa-IR") + " ردیف"],
        headers: document.columns.map((column) => column.label),
        rows: document.items.map((row) =>
          row.map((value, index) =>
            reportCell(document.columns[index]?.key, value),
          ),
        ),
      });
    } catch (issue) {
      setPrintError(errorMessage(issue));
    } finally {
      setPrinting(false);
    }
  }
  const lines = lineOptions.data.map((item) => item.name);
  const visible = lineId && currentLine ? [currentLine] : lines;
  const stockCategories = [
    ...new Set(overview.data.balanceSeries.map((point) => point.label)),
  ].map((label) => ({ key: label, label }));
  const days = overview.data.days;
  const trendLabel =
    days.length === 1
      ? "امروز"
      : (days.length || 30).toLocaleString("fa-IR") + " روز اخیر";
  return (
    <div className="page-stack insights-print reports-screen">
      <header className="page-header">
        <h1>گزارشات و خروجی PDF</h1>
        <div className="toolbar">
          <div className="report-segments" role="group" aria-label="خط تولید">
            {[{ id: "", name: "همه خطوط" }, ...lineOptions.data].map((line) => (
              <button
                key={line.id}
                aria-pressed={line.id === lineId}
                onClick={() => {
                  setLine(line.id);
                  setChosen({});
                  setPage(0);
                }}
              >
                {line.name}
              </button>
            ))}
          </div>
          {dateEnabled && (
            <div
              className="report-segments"
              role="group"
              aria-label="بازهٔ تاریخ"
            >
              {reportPeriods.map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={period === key}
                  onClick={() => {
                    setPeriod(key);
                    setPage(0);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      {(overview.error || lineOptions.error) && (
        <p className="report-error" role="alert">
          {overview.error || lineOptions.error}
        </p>
      )}
      <div className="dashboard-charts report-charts">
        <ChartCard
          title="تولید روزانه"
          subtitle={"گوشی تکمیل‌شده · " + trendLabel}
        >
          <div className="report-daily">
            <StackedChart
              lines={lines}
              visibleLines={visible}
              labelStep={Math.max(1, Math.ceil(days.length / 10))}
              categories={days.map((day) => ({
                key: day,
                label: chartDate.format(new Date(day + "T12:00:00Z")),
              }))}
              rows={overview.data.productionByLine.map((point) => ({
                key: point.label,
                line: point.group,
                count: point.value,
              }))}
            />
          </div>
        </ChartCard>
        <ChartCard
          title="موجودی قطعات"
          subtitle="انبار مواد اولیه در برابر موجودی کنار خط"
        >
          <StackedChart
            lines={reportStockGroups}
            categories={stockCategories}
            rows={overview.data.balanceSeries.map((point) => ({
              key: point.label,
              line: point.group,
              count: point.value,
            }))}
          />
        </ChartCard>
        <ChartCard title="خرابی‌ها به تفکیک قطعه" subtitle="در بازه انتخاب‌شده">
          <ChartBars
            rows={overview.data.defectTypes}
            color="#2a78d6"
            unit="مورد"
          />
        </ChartCard>
        <ChartCard
          title="ورود قطعه به تفکیک تأمین‌کننده"
          subtitle="تعداد قطعه دریافتی در بازه انتخاب‌شده"
        >
          <ChartBars
            rows={overview.data.suppliers}
            color="#2a78d6"
            unit="عدد"
          />
        </ChartCard>
      </div>
      <div className="report-split">
        <nav className="panel report-groups" aria-label="دسته‌های گزارشات">
          {groups.map((entry) => (
            <button
              key={entry.title}
              type="button"
              aria-pressed={entry === group}
              onClick={() => selectReport(entry.reports[0], entry.title)}
            >
              <span className="report-group-icon">
                <Icon name={entry.icon} size={15} />
              </span>
              <span>
                <strong>گزارشات {entry.title}</strong>
                <small>
                  {entry.reports.length.toLocaleString("fa-IR")} گزارش
                </small>
              </span>
            </button>
          ))}
        </nav>
        <div className="page-stack">
          <section
            className="panel report-filters"
            aria-label={"گزارشات " + group.title}
          >
            <div
              className="report-segments"
              role="group"
              aria-label="نوع گزارش"
            >
              {group.reports.map((key) => (
                <button
                  key={key}
                  aria-pressed={key === kind}
                  onClick={() => selectReport(key)}
                >
                  {reportLabels[key]}
                </button>
              ))}
            </div>
            <div className="report-fields">
              {reportDims.map(
                ([key, label]) =>
                  options.data.choices[key] !== undefined && (
                    <label key={key}>
                      {label}
                      <select
                        aria-label={label}
                        value={chosen[key] ?? ""}
                        onChange={(event) => {
                          const value = event.target.value;
                          setChosen((previous) => ({
                            ...previous,
                            [key]: value,
                          }));
                          setPage(0);
                        }}
                      >
                        <option value="">همه</option>
                        {options.data.choices[key].map((item) => (
                          <option key={item.id} value={item.id}>
                            {key === "station" && item.code
                              ? item.code + " · " + item.name
                              : item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ),
              )}
              <label>
                IMEI / پالت / کارتن
                <input
                  aria-label="جست‌وجوی گزارش"
                  dir="ltr"
                  value={query}
                  maxLength={100}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(0);
                  }}
                />
              </label>
            </div>
            {options.error && (
              <p className="report-error" role="alert">
                {options.error}
              </p>
            )}
          </section>
          <section className="panel report-results">
            <header className="panel-heading report-results-heading">
              <div>
                <h2>{title}</h2>
                <p className="insights-context">{context.join(" · ")}</p>
              </div>
              <div className="toolbar">
                <span className="report-count">
                  {data.count.toLocaleString("fa-IR")} ردیف
                </span>
                {data.canPrint && (
                  <button
                    className="report-output"
                    type="button"
                    disabled={printing || result.loading || !!result.error}
                    onClick={() => void print()}
                  >
                    <Icon name="pdf" size={15} /> PDF
                  </button>
                )}
                {data.canExport && (
                  <a
                    className="report-output"
                    href={"/api/v1/reports?" + params + "&export=csv"}
                    download
                  >
                    CSV
                  </a>
                )}
              </div>
            </header>
            {(printError || result.error) && (
              <p className="report-error" role="alert">
                {printError || result.error}
              </p>
            )}
            {data.quantity !== null && (
              <p className="report-quantity">
                مجموع مقدار در ردیف‌های فیلترشده{" "}
                <b>{reportCell("quantity", data.quantity)}</b>
              </p>
            )}
            {result.loading ? (
              <p className="report-empty" role="status">
                در حال دریافت گزارش…
              </p>
            ) : (
              <>
                {data.columns.length > 0 && (
                  <Table
                    showEmptyHeaders
                    columns={data.columns.map((column) => column.label)}
                    rows={data.items.map((row) =>
                      row.map((value, index) => {
                        const key = data.columns[index]?.key;
                        return key &&
                          /(?:imei|code)$/i.test(key) &&
                          !reportNumberColumns.has(key) ? (
                          <bdi>{reportCell(key, value)}</bdi>
                        ) : (
                          reportCell(key, value)
                        );
                      }),
                    )}
                  />
                )}
                {!data.items.length && !result.error && (
                  <p className="report-empty">
                    داده‌ای با این فیلترها وجود ندارد.
                  </p>
                )}
              </>
            )}
            {data.count > reportPageSize && (
              <Pagination
                page={page}
                count={data.count}
                size={reportPageSize}
                onPage={setPage}
              />
            )}
          </section>
          {data.snapshot && (
            <section className="panel panel-pad">
              <h2>تطبیق ماندهٔ حساب‌های انبار با دفتر گردش</h2>
              <Table
                columns={[
                  "کالا",
                  "حساب",
                  "ماندهٔ ثبت‌شده",
                  "خالص دفتر",
                  "اختلاف",
                ]}
                rows={data.snapshot.map((row) => [
                  row.sku,
                  localCell(row.account),
                  row.current,
                  row.expected,
                  row.difference,
                ])}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

const traceShortcuts = [
  {
    mode: "stored-replacement",
    kind: "units",
    label: "IMEI تحویل‌شده با تعویض قطعه",
  },
  { mode: "material-carton", kind: "material", label: "کارتن مواد" },
  { mode: "material-lot", kind: "material", label: "بچ قطعه" },
  { mode: "defective", kind: "parts", label: "قطعه معیوب" },
  { mode: "in-line", kind: "units", label: "گوشی در خط" },
  { mode: "finished-carton", kind: "finished", label: "کارتن محصول" },
];

/** @typedef {{id:string,code?:string,title?:string,status?:string,lot?:string,numbers?:string[]}} Hit */
/** @param {{demo?:boolean,pdf?:boolean}} props */
export function TracePage({ demo, pdf }) {
  const [location, setLocation] = useSearchParams();
  const kind = location.get("kind") ?? "all",
    query = location.get("q") ?? "",
    mode = location.get("mode") ?? "",
    partTypeId = location.get("partTypeId") ?? "",
    page = Number(location.get("page") ?? 0);
  const options = useResource(
    "/trace/options",
    /** @type {{id:string,code:string,name:string}[]} */ ([]),
    0,
  );
  const result = useResource(
    "/trace?" +
      new URLSearchParams({
        q: query,
        kind,
        mode,
        partTypeId,
        page: String(page),
      }),
    /** @type {{kind:string,items:Hit[],count:number}[]} */ ([]),
    0,
  );
  const normalize = (/** @type {string} */ value) => value.trim().toUpperCase();
  const exact =
    query && !result.loading && !result.error && page === 0
      ? result.data.flatMap((group) =>
          group.items
            .filter((hit) =>
              [hit.code, ...(hit.numbers ?? []), hit.lot, hit.title].some(
                (value) => value && normalize(value) === normalize(query),
              ),
            )
            .map((hit) => ({ kind: group.kind, hit })),
        )
      : [];
  const lot =
    !partTypeId &&
    exact.some(
      ({ kind, hit }) =>
        kind === "material" &&
        hit.lot &&
        normalize(hit.lot) === normalize(query),
    );
  const direct = exact.length === 1 ? exact[0] : undefined;
  const detail = lot
    ? { kind: "lots", id: query, label: "بچ " + query }
    : direct
      ? {
          kind: direct.kind,
          id: direct.hit.id,
          label: direct.hit.code ?? query,
        }
      : null;
  return (
    <div className="page-stack trace-screen">
      <header className="page-header">
        <h1>رهگیری یکپارچه</h1>
      </header>
      <div className="panel panel-pad trace-panel">
        <form
          className="toolbar trace-search"
          key={[query, kind, mode, partTypeId].join("|")}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const chosen = mode ? kind : "all";
            setLocation({
              q: String(data.get("q")).trim(),
              kind: chosen,
              ...(mode ? { mode } : {}),
              ...(chosen === "material" && data.get("partTypeId")
                ? { partTypeId: String(data.get("partTypeId")) }
                : {}),
            });
          }}
        >
          <Icon name="scan" size={18} />
          <input
            name="q"
            aria-label="شناسه یا نام"
            defaultValue={query}
            maxLength={100}
            required={mode !== "material-lot"}
            placeholder="IMEI، شناسه گوشی، سبد، کارتن محصول، قطعه، کارتن، پالت، محموله، تأمین‌کننده یا بچ"
          />
          <button
            className="primary"
            disabled={kind === "material" && options.loading}
          >
            جست‌وجو
          </button>
          {kind === "material" && !options.loading && (
            <label className="trace-filter">
              نوع قطعه{" "}
              <select name="partTypeId" defaultValue={partTypeId}>
                <option value="">همهٔ نوع‌ها</option>
                {options.data.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name} · {type.code}
                  </option>
                ))}
              </select>
            </label>
          )}
        </form>
        {demo && (
          <button
            type="button"
            className="trace-demo"
            onClick={() =>
              setLocation({ q: "CTN-1405-8101", kind: "material" })
            }
          >
            اسکن آزمایشی
          </button>
        )}
      </div>
      {(!query || mode) && (
        <section
          className={
            query || mode || partTypeId
              ? "trace-shortcuts"
              : "panel panel-pad trace-shortcuts trace-empty"
          }
        >
          {!query && !mode && !partTypeId && (
            <>
              <Icon name="trace" size={30} />
              <strong>یک شناسه را اسکن یا وارد کنید</strong>
            </>
          )}
          <div className="chips" aria-label="میان‌برهای رهگیری">
            {(mode || kind !== "all") && (
              <button onClick={() => setLocation(query ? { q: query } : {})}>
                جست‌وجوی عمومی
              </button>
            )}
            {traceShortcuts.map((shortcut) => (
              <button
                key={shortcut.mode}
                aria-pressed={mode === shortcut.mode}
                onClick={() =>
                  setLocation({
                    kind: shortcut.kind,
                    mode: shortcut.mode,
                    ...(query ? { q: query } : {}),
                    ...(shortcut.kind === "material" && partTypeId
                      ? { partTypeId }
                      : {}),
                  })
                }
              >
                {shortcut.label}
              </button>
            ))}
          </div>
        </section>
      )}
      {kind === "material" && options.error && (
        <p role="alert">{options.error}</p>
      )}
      {result.error && <p role="alert">{result.error}</p>}
      {(query || partTypeId) &&
        !result.loading &&
        !result.error &&
        !result.data.some((group) => group.count) && (
          <div className="panel trace-empty">
            <Icon name="trace" size={28} />
            <strong>نتیجه‌ای برای «{query || "فیلتر انتخابی"}» یافت نشد</strong>
          </div>
        )}
      {detail && (
        <TraceDetailPage
          key={detail.kind + detail.id}
          inline={detail}
          pdf={pdf}
        />
      )}
      {!detail &&
        result.data
          .filter((group) => group.count)
          .map((group) => (
            <section key={group.kind} className="panel panel-pad">
              <h2>
                {
                  traceLabels[
                    /** @type {keyof typeof traceLabels} */ (group.kind)
                  ]
                }
              </h2>
              <Table
                columns={["شناسه", "شرح", "وضعیت"]}
                rows={group.items.map((row) => [
                  <Link key={row.id} to={"/trace/" + group.kind + "/" + row.id}>
                    {row.code ?? row.title}
                  </Link>,
                  [row.title, row.lot, row.numbers?.join(" / ")]
                    .filter(Boolean)
                    .join(" · "),
                  row.status ? localCell(row.status) : "—",
                ])}
              />
              {group.count > 12 && (
                <Pagination
                  reference
                  page={page}
                  count={group.count}
                  onPage={(value) =>
                    setLocation({
                      q: query,
                      kind: group.kind,
                      mode,
                      partTypeId,
                      page: String(value),
                    })
                  }
                />
              )}
            </section>
          ))}
    </div>
  );
}

const sections = {
  distribution: [
    "توزیع و تحویل",
    {
      code: "سفارش",
      dealerName: "فروشنده",
      status: "وضعیت",
      exitCode: "سند خروج",
      shippedAt: "ارسال",
      receiver: "تحویل‌گیرنده",
      deliveredAt: "زمان تحویل",
    },
  ],
  units: [
    "گوشی‌ها",
    {
      code: "شناسه",
      numbers: "IMEI",
      orderCode: "دستور",
      modelName: "مدل",
      lineName: "خط",
      qcPassedAt: "قبولی نهایی",
      hamtaStatus: "همتا",
    },
  ],
  parts: [
    "قطعات و پیوند تعویض",
    {
      code: "برچسب",
      skuCode: "کالا",
      cartonCode: "کارتن مبدأ",
      state: "وضعیت",
      replacesPartId: "قطعهٔ قبلی",
      installedAt: "زمان نصب",
      installedBy: "نصب‌کننده",
    },
  ],
  finished: [
    "کارتن محصول",
    {
      code: "کارتن",
      status: "وضعیت",
      locationName: "موقعیت",
      closedAt: "بستن",
      placedAt: "جانمایی",
    },
  ],
  baskets: [
    "سبد تولید",
    {
      code: "سبد",
      unitCode: "گوشی",
      status: "وضعیت",
      handedAt: "تحویل",
      receivedAt: "دریافت",
    },
  ],
  material: [
    "کارتن‌های مواد",
    {
      code: "کارتن",
      skuCode: "کالا",
      lot: "بچ",
      quantity: "مقدار",
      state: "وضعیت",
      at: "زمان",
    },
  ],
  pallets: ["پالت", { code: "پالت", at: "زمان" }],
  shipments: [
    "محموله و تأمین‌کننده",
    {
      code: "محموله",
      supplierName: "تأمین‌کننده",
      waybillNumber: "بارنامه",
      createdAt: "زمان",
      status: "وضعیت",
    },
  ],
  requests: [
    "درخواست تحویل",
    { code: "درخواست", status: "وضعیت", actorId: "کاربر", at: "زمان" },
  ],
  deliveries: [
    "حواله‌های خط",
    {
      code: "حواله",
      status: "وضعیت",
      issuerId: "تحویل‌دهنده",
      receiverId: "گیرنده",
      at: "زمان",
    },
  ],
  visits: [
    "مراجعه‌های ایستگاه",
    {
      unitCode: "گوشی",
      stationName: "ایستگاه",
      enteredName: "اپراتور",
      entryAt: "ورود",
      exitAt: "خروج",
      status: "وضعیت",
    },
  ],
  results: [
    "آزمون‌های مرحله‌ای",
    {
      unitCode: "گوشی",
      testName: "تست",
      outcome: "نتیجه",
      attempt: "تلاش",
      revision: "نسخه",
      actorId: "کاربر",
      at: "زمان",
    },
  ],
  finalChecks: [
    "آزمون‌های نهایی",
    {
      unitId: "گوشی",
      item: "تست",
      round: "تلاش",
      outcome: "نتیجه",
      actorId: "کاربر",
      at: "زمان",
    },
  ],
  finalRejections: [
    "ارجاع‌های نهایی",
    { unitId: "گوشی", reason: "علت", actorId: "کاربر", at: "زمان" },
  ],
  defects: [
    "پروندهٔ خرابی",
    {
      unitCode: "گوشی",
      testName: "تست",
      status: "وضعیت",
      reason: "علت",
      actorId: "کاربر",
      at: "زمان",
    },
  ],
  returns: [
    "مرجوعی تأمین‌کننده",
    { code: "سند", supplierName: "تأمین‌کننده", status: "وضعیت", at: "زمان" },
  ],
  history: [
    "تاریخچهٔ شناسه و تولید",
    { action: "عملیات", actorId: "کاربر", at: "زمان" },
  ],
  ledger: [
    "دفتر گردش",
    {
      documentType: "سند",
      from: "مبدأ",
      to: "مقصد",
      quantity: "مقدار",
      actorId: "کاربر",
      at: "زمان",
    },
  ],
};
/** @typedef {{actors:Record<string,string>,originCartonIds:string[],relatedPartIds:string[],limited:boolean}&Partial<Record<keyof typeof sections,Record<string,unknown>[]>>} TraceDetail */
const tracePhases = /** @type {const} */ ([
  [
    "قطعات و منشأ",
    [
      "parts",
      "baskets",
      "material",
      "pallets",
      "shipments",
      "requests",
      "deliveries",
    ],
  ],
  ["مونتاژ و تست‌ها", ["visits", "results", "defects", "returns"]],
  [
    "QC، انبار و توزیع",
    ["finalChecks", "finalRejections", "finished", "distribution"],
  ],
  ["سوابق ممیزی", ["history", "ledger"]],
]);
/** @param {{inline?:{kind:string,id:string,label:string},pdf?:boolean}} props */
export function TraceDetailPage({ inline, pdf }) {
  const route = useParams();
  const kind = inline?.kind ?? route.kind;
  const id = inline?.id ?? route.id;
  const endpoint = "/trace/" + kind + "/" + encodeURIComponent(id ?? "");
  const [selectedPhase, setSelectedPhase] = useState("");
  const [printError, setPrintError] = useState("");
  const resource = useResource(
    endpoint,
    /** @type {TraceDetail|null} */ (null),
    0,
  );
  const data = resource.data;
  if (!data)
    return (
      <p role={resource.error ? "alert" : "status"}>
        {resource.error || "در حال دریافت زنجیره…"}
      </p>
    );
  const phases = tracePhases.map(([label, keys]) => ({
    label,
    count: Object.keys(sections)
      .filter((key) => keys.some((value) => value === key))
      .reduce(
        (count, key) =>
          count +
          (data[/** @type {keyof typeof sections} */ (key)]?.length ?? 0),
        0,
      ),
    keys,
  }));
  const currentPhase =
    phases.find((phase) => phase.label === selectedPhase) ?? phases[0];
  const forward = kind === "units" || kind === "baskets";
  const unit = data.units?.[0];
  const basket = data.baskets?.[0];
  const carton = data.finished?.[0];
  const display = (/** @type {unknown} */ value) =>
    value == null ? "—" : localCell(String(value));
  const imei = (/** @type {Record<string,unknown>|undefined} */ row) =>
    Array.isArray(row?.numbers) ? row.numbers : [];
  const linkedParts = (/** @type {Record<string,unknown>} */ phone) =>
    (data.parts ?? []).filter(
      (part) =>
        part.unitId === phone.id &&
        data.relatedPartIds.includes(String(part.id)),
    );
  const originLabel =
    inline?.label ?? (kind === "lots" ? "بچ " + id : "زنجیرهٔ رهگیری");
  async function printTrace() {
    if (!data) return;
    setPrintError("");
    try {
      await request(endpoint + "?print=true");
      openReportPrintPreview(
        forward
          ? {
              title:
                "پرونده رهگیری گوشی " + (imei(unit)[0] ?? unit?.code ?? ""),
              context: [display(unit?.modelName), display(unit?.lineName)],
              headers: [
                "قطعه",
                "شناسه",
                "کارتن",
                "پالت",
                "محموله",
                "تأمین‌کننده",
                "وضعیت",
              ],
              rows: (data.parts ?? []).map((part) => {
                const origin = data.material?.find(
                  (row) => row.id === part.cartonId,
                );
                const pallet = data.pallets?.find(
                  (row) => row.id === origin?.palletId,
                );
                const shipment = data.shipments?.find(
                  (row) => row.id === origin?.shipmentId,
                );
                return [
                  part.skuCode,
                  part.code,
                  part.cartonCode,
                  pallet?.code,
                  shipment?.code,
                  shipment?.supplierName,
                  part.state,
                ].map(display);
              }),
            }
          : {
              title: "رهگیری معکوس · " + originLabel,
              context: data.limited
                ? [
                    "نتایج محدود به سقف هر زنجیره‌اند. برای بررسی کامل، کارتن‌های مبدأ را جداگانه باز کنید.",
                  ]
                : [],
              headers: ["IMEI", "مدل", "وضعیت", "فروشنده"],
              rows: (data.units ?? []).map((phone) =>
                [
                  imei(phone)[0],
                  phone.modelName,
                  phone.distributionStatus ?? phone.unitStatus,
                  phone.dealerName,
                ].map(display),
              ),
            },
      );
    } catch (error) {
      setPrintError(errorMessage(error));
    }
  }
  const printButton = pdf && (
    <button className="trace-output" onClick={() => void printTrace()}>
      <Icon name="pdf" /> {forward ? "PDF پرونده" : "فهرست فراخوان PDF"}
    </button>
  );
  return (
    <div className="page-stack trace-detail">
      {!inline && (
        <header className="page-header">
          <h1>زنجیرهٔ رهگیری</h1>
          <Link to="/trace">جست‌وجوی دیگر</Link>
        </header>
      )}
      {printError && <p role="alert">{printError}</p>}
      {forward && unit ? (
        <section className="panel trace-phone">
          <header>
            <dl>
              {[
                ["IMEI1", imei(unit)[0]],
                ["IMEI2", imei(unit)[1]],
                ["شناسه داخلی", unit.code],
                [
                  "مدل",
                  [
                    unit.modelName,
                    basket?.colorName,
                    unit.lineName,
                    basket?.bomRevision && "BOM v" + basket.bomRevision,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                ],
                [
                  "شروع / تکمیل تولید",
                  [
                    unit.at && localCell(String(unit.at)),
                    unit.qcPassedAt && localCell(String(unit.qcPassedAt)),
                  ]
                    .filter(Boolean)
                    .join(" ← "),
                ],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt>{label}</dt>
                  <dd>
                    <bdi>{display(value)}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            {printButton}
          </header>
          <div className="trace-timeline">
            {[
              [
                "تأمین‌کنندگان",
                data.shipments
                  ?.map((row) => row.supplierName)
                  .filter(Boolean)
                  .filter((value, index, list) => list.indexOf(value) === index)
                  .join("، "),
              ],
              [
                "محموله‌ها",
                new Intl.NumberFormat("fa-IR").format(
                  data.shipments?.length ?? 0,
                ),
              ],
              [
                "کارتن‌های مبدأ",
                new Intl.NumberFormat("fa-IR").format(
                  data.material?.length ?? 0,
                ),
              ],
              ["سبد", basket?.code],
              [
                "مونتاژ",
                new Intl.NumberFormat("fa-IR").format(
                  data.visits?.filter((row) => row.status === "transferred")
                    .length ?? 0,
                ) + " ایستگاه",
              ],
              [
                "QC نهایی",
                unit.qcPassedAt
                  ? "قبول"
                  : unit.unitStatus === "rework"
                    ? "مردود"
                    : "در انتظار",
              ],
              ["بسته‌بندی", unit.packedAt ? "انجام شد" : "—"],
              ["کارتن محصول", carton?.code],
              ["انبار محصول", carton?.locationName],
              ["فروشنده", unit.dealerName],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <small>{String(label)}</small>
                <strong>{display(value)}</strong>
              </div>
            ))}
          </div>
        </section>
      ) : (
        !forward && (
          <section className="panel trace-reverse">
            <header className="panel-heading">
              <h2>{originLabel}</h2>
              {printButton}
            </header>
            <p className="trace-related">
              {(data.units?.length ?? 0).toLocaleString("fa-IR")} گوشی مرتبط ·{" "}
              {data.relatedPartIds.length.toLocaleString("fa-IR")} قطعه ·{" "}
              {(data.units ?? [])
                .filter((row) =>
                  ["shipped", "delivered"].includes(
                    String(row.distributionStatus),
                  ),
                )
                .length.toLocaleString("fa-IR")}{" "}
              گوشی نزد فروشندگان
            </p>
            {data.limited && (
              <p className="panel-pad" role="status">
                این زنجیره به سقف نمایش رسیده است. برای فراخوان کامل، کارتن‌های
                مبدأ را جداگانه باز کنید.
              </p>
            )}
            <Table
              showEmptyHeaders
              columns={["IMEI", "مدل", "قطعه مرتبط", "وضعیت گوشی", "فروشنده"]}
              rows={(data.units ?? []).map((phone) => [
                <Link
                  to={
                    "/trace?q=" +
                    encodeURIComponent(imei(phone)[0] ?? String(phone.code))
                  }
                >
                  <bdi>{imei(phone)[0] ?? display(phone.code)}</bdi>
                </Link>,
                display(phone.modelName),
                linkedParts(phone).map((part) => (
                  <Link key={String(part.id)} to={"/trace/parts/" + part.id}>
                    <bdi>{display(part.code)}</bdi>
                  </Link>
                )),
                display(phone.distributionStatus ?? phone.unitStatus),
                display(phone.dealerName),
              ])}
            />
          </section>
        )
      )}
      <nav className="tabs" aria-label="مراحل رهگیری">
        {phases.map(({ label, count }) => (
          <button
            key={label}
            aria-pressed={currentPhase?.label === label}
            onClick={() => setSelectedPhase(label)}
          >
            {label}
            <span className="tab-count">{count.toLocaleString("fa")}</span>
          </button>
        ))}
      </nav>
      {Object.entries(sections).map(([key, [title, columns]]) => {
        if (
          key === "units" ||
          !currentPhase.keys.some((value) => value === key)
        )
          return null;
        const rows = data[/** @type {keyof typeof sections} */ (key)] ?? [];
        if (!rows.length || typeof columns !== "object") return null;
        return (
          <section className="panel panel-pad" key={key}>
            <h2>{String(title)}</h2>
            <Table
              columns={Object.values(columns)}
              rows={rows.slice(0, 50).map((row) =>
                Object.keys(columns).map((field) => {
                  const value = row[field];
                  if (field === "replacesPartId" && typeof value === "string")
                    return (
                      <Link to={"/trace/parts/" + value}>
                        {data.parts
                          ?.find((part) => part.id === value)
                          ?.code?.toString() ?? value}
                      </Link>
                    );
                  if (
                    field === "code" &&
                    Object.hasOwn(traceLabels, key) &&
                    typeof row.id === "string" &&
                    row.id !== id
                  )
                    return (
                      <Link to={"/trace/" + key + "/" + row.id}>
                        {String(value)}
                      </Link>
                    );
                  if (
                    typeof value === "string" &&
                    (field.endsWith("Id") || field.endsWith("By"))
                  )
                    return (
                      data.actors[value] ??
                      data.units
                        ?.find((unit) => unit.id === value)
                        ?.code?.toString() ??
                      value
                    );
                  return value == null
                    ? "—"
                    : localCell(
                        Array.isArray(value)
                          ? value.join(" / ")
                          : String(value),
                      );
                }),
              )}
            />
            {rows.length > 50 && (
              <p>
                ۵۰ رکورد نمایش داده شد. برای بررسی جزئی‌تر شناسهٔ مرتبط را باز
                کنید.
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
