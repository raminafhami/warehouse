import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { accountLabels } from "../inventory/api.js";
import { ChartBars, ChartCard } from "./DashboardPage.jsx";
import { errorMessage, request } from "../request/identity.js";
import "./ReportsPage.css";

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
  material: "کارتن‌های مواد و بچ",
  balances: "موجودی و جانمایی مواد",
  ledger: "گردش و تطبیق دفتر",
  handover: "تحویل به تولید",
  baskets: "سبدهای تولید",
  assembly: "مراجعه‌های مونتاژ",
  stage: "تست مرحله‌ای",
  final: "کنترل کیفیت نهایی",
  defects: "پرونده‌های خرابی",
  returns: "مرجوعی تأمین‌کننده",
  finished: "انبار محصول",
  distribution: "گزارش ارسال به فروشندگان",
  "distribution-delivered": "تعداد گوشی‌های تحویل‌شده",
  "distribution-imei": "فهرست IMEIهای هر فروشنده",
  "distribution-history": "تاریخچه توزیع",
  "distribution-status": "وضعیت سفارش‌های ارسال",
};
const reportGroups = /** @type {const} */ ([
  {
    title: "انبار اولیه",
    icon: "inventory",
    reports: ["shipments", "pallets", "material", "balances", "ledger"],
  },
  { title: "تحویل به تولید", icon: "handover", reports: ["handover"] },
  { title: "آماده‌سازی گوشی", icon: "basket", reports: ["baskets"] },
  { title: "مونتاژ", icon: "assembly", reports: ["assembly"] },
  { title: "کنترل کیفیت", icon: "final-qc", reports: ["stage", "final"] },
  { title: "قطعات معیوب", icon: "defects", reports: ["defects", "returns"] },
  { title: "محصول نهایی", icon: "finished", reports: ["finished"] },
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
/** @param {{lines:Option[],value:string,onChange:(value:string)=>void}} props */
function Lines({ lines, value, onChange }) {
  return (
    <div className="chips dashboard-lines" role="group" aria-label="خط تولید">
      {[{ id: "", name: "همهٔ خطوط" }, ...lines].map((row) => (
        <button
          key={row.id}
          aria-pressed={row.id === value}
          onClick={() => onChange(row.id)}
        >
          {row.name}
        </button>
      ))}
    </div>
  );
}
/** @param {{columns:string[],rows:import('react').ReactNode[][]}} props */
function Table({ columns, rows }) {
  if (!rows.length) return <p>رکوردی پیدا نشد.</p>;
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
export function ReportsPage() {
  const [kind, setKind] = useState("shipments"),
    [lineId, setLine] = useState(""),
    [period, setPeriod] = useState("all"),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const params = new URLSearchParams({ kind, period, lineId, q: query });
  const result = useResource(
    "/reports?" + params + "&page=" + page + "&size=" + reportPageSize,
    /** @type {Report} */ ({
      lines: [],
      columns: [],
      items: [],
      count: 0,
      dated: true,
      quantity: null,
      canPrint: false,
      canExport: false,
      snapshot: null,
    }),
    0,
  );
  const overview = useResource(
    "/reports/overview?" + new URLSearchParams({ period, lineId, q: query }),
    /** @type {Record<"production"|"balances"|"defects"|"suppliers"|"productionByLine",{label:string,value:number,group?:string}[]>} */ ({
      production: [],
      productionByLine: [],
      balances: [],
      defects: [],
      suppliers: [],
    }),
    0,
  );
  const data = result.data,
    title = reportLabels[/** @type {keyof typeof reportLabels} */ (kind)];
  const group =
    reportGroups.find((group) => group.reports.some((key) => key === kind)) ??
    reportGroups[0];
  const periods = {
    1: "امروز",
    7: "۷ روز",
    30: "۳۰ روز",
    all: "کل دوره",
  };
  const lineLabel =
    data.lines.find((row) => row.id === lineId)?.name ??
    (lineId ? "خط انتخاب‌شده" : "همهٔ خطوط");
  const periodLabel = data.dated
    ? periods[/** @type {keyof typeof periods} */ (period)]
    : kind === "distribution-status"
      ? "همهٔ وضعیت‌ها"
      : "ماندهٔ کنونی";
  const context = [
    lineLabel,
    periodLabel,
    ...(query ? ["جست‌وجو " + query] : []),
  ];
  /** @param {string} key */
  function selectReport(key) {
    setKind(key);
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
          row.map((value) => localCell(value) || "—"),
        ),
      });
    } catch (failure) {
      setPrintError(errorMessage(failure));
    } finally {
      setPrinting(false);
    }
  }
  return (
    <div className="page-stack insights-print">
      <header className="page-header">
        <h1>گزارشات و خروجی PDF</h1>
        <div className="toolbar">
          <Lines
            lines={data.lines}
            value={lineId}
            onChange={(value) => {
              setLine(value);
              setPage(0);
            }}
          />
          {data.dated && (
            <div
              className="chips dashboard-lines"
              role="group"
              aria-label="بازهٔ تاریخ"
            >
              {Object.entries(periods).map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={key === period}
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
      {overview.error && <p role="alert">{overview.error}</p>}
      <div className="dashboard-charts">
        <ChartCard
          title="تولید روزانه"
          subtitle={
            period === "all" ? "گوشی تکمیل‌شده · ۳۰ روز اخیر" : "گوشی تکمیل‌شده"
          }
        >
          <ChartBars
            vertical
            stacked
            rows={(
              overview.data.productionByLine ?? overview.data.production
            ).map((point) => ({
              ...point,
              label: chartDate.format(new Date(point.label + "T12:00:00Z")),
            }))}
          />
        </ChartCard>
        <ChartCard title="موجودی قطعات" subtitle="مانده فعلی بر اساس کد کالا">
          <ChartBars rows={overview.data.balances} />
        </ChartCard>
        <ChartCard
          title="خرابی‌ها"
          subtitle={
            period === "all" ? "به تفکیک وضعیت · ۳۰ روز اخیر" : "به تفکیک وضعیت"
          }
        >
          <ChartBars
            rows={overview.data.defects.map((point) => ({
              ...point,
              label: localCell(point.label),
            }))}
          />
        </ChartCard>
        <ChartCard
          title="ورود قطعه به تفکیک تأمین‌کننده"
          subtitle="تعداد قطعه دریافتی"
        >
          <ChartBars rows={overview.data.suppliers} />
        </ChartCard>
      </div>
      <div className="split-detail">
        <nav className="panel report-groups" aria-label="دسته‌های گزارشات">
          {reportGroups.map((entry) => (
            <button
              key={entry.title}
              type="button"
              aria-pressed={entry === group}
              onClick={() => selectReport(entry.reports[0])}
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
            className="panel panel-pad report-filters"
            aria-label={"گزارشات " + group.title}
          >
            <div
              className="chips dashboard-lines"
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
            <label>
              جست‌وجوی گزارش{" "}
              <input
                value={query}
                dir="ltr"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
                maxLength={100}
              />
            </label>
          </section>
          <section className="panel report-results">
            <header className="panel-heading report-results-heading">
              <div>
                <h2>{title}</h2>
                <p className="insights-context">{context.join(" · ")}</p>
              </div>
              <div className="toolbar">
                <span className="badge">
                  {data.count.toLocaleString("fa-IR")} ردیف
                </span>
                {data.canPrint && (
                  <button
                    type="button"
                    disabled={printing || result.loading || !!result.error}
                    onClick={() => void print()}
                  >
                    PDF
                  </button>
                )}
                {data.canExport && (
                  <a
                    href={"/api/v1/reports?" + params + "&export=csv"}
                    download
                  >
                    CSV
                  </a>
                )}
              </div>
            </header>
            {printError && (
              <p className="panel-pad" role="alert">
                {printError}
              </p>
            )}
            {data.quantity !== null && (
              <p>مجموع مقدار در ردیف‌های فیلترشده {data.quantity}</p>
            )}
            {result.error && <p role="alert">{result.error}</p>}
            {result.loading ? (
              <p role="status">در حال دریافت گزارش…</p>
            ) : (
              <Table
                columns={data.columns.map((row) => row.label)}
                rows={data.items.map((row) =>
                  row.map((value) => localCell(value) || "—"),
                )}
              />
            )}
            <Pagination
              page={page}
              count={data.count}
              size={reportPageSize}
              onPage={setPage}
            />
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
/** @param {{demo?:boolean}} props */
export function TracePage({ demo }) {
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
  return (
    <div className="page-stack">
      <h1>رهگیری یکپارچه</h1>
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
          <input
            name="q"
            aria-label="شناسه یا نام"
            defaultValue={query}
            maxLength={100}
            required={mode !== "material-lot"}
            placeholder="اسکن شناسه گوشی، سبد، کارتن محصول، قطعه، کارتن قطعه، محموله یا بچ"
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
      <section
        className={
          query || mode || partTypeId
            ? "trace-shortcuts"
            : "panel panel-pad trace-shortcuts trace-empty"
        }
      >
        {!query && !mode && !partTypeId && <p>یک شناسه را اسکن یا وارد کنید</p>}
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
      {kind === "material" && options.error && (
        <p role="alert">{options.error}</p>
      )}
      {result.error && <p role="alert">{result.error}</p>}
      {(query || partTypeId) &&
        !result.loading &&
        !result.error &&
        !result.data.some((group) => group.count) && (
          <p>شناسه‌ای در محدودهٔ دسترسی پیدا نشد.</p>
        )}
      {result.data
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
            <Pagination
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
/** @typedef {{actors:Record<string,string>}&Partial<Record<keyof typeof sections,Record<string,unknown>[]>>} TraceDetail */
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
  ["سوابق و گردش", ["history", "ledger"]],
]);
export function TraceDetailPage() {
  const { kind, id } = useParams();
  const [selectedPhase, setSelectedPhase] = useState("");
  const resource = useResource(
    "/trace/" + kind + "/" + id,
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
    phases.find((phase) => phase.label === selectedPhase && phase.count) ??
    phases.find((phase) => phase.count);
  return (
    <div className="page-stack">
      <header className="page-header">
        <h1>زنجیرهٔ رهگیری</h1>
        <Link to="/trace">جست‌وجوی دیگر</Link>
      </header>
      <nav className="tabs" aria-label="مراحل رهگیری">
        {phases.map(({ label, count }) => (
          <button
            key={label}
            aria-pressed={currentPhase?.label === label}
            disabled={!count}
            onClick={() => setSelectedPhase(label)}
          >
            {label}
            <span className="tab-count">{count.toLocaleString("fa")}</span>
          </button>
        ))}
      </nav>
      {Object.entries(sections).map(([key, [title, columns]]) => {
        if (
          key !== "units" &&
          !currentPhase?.keys.some((value) => value === key)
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
