import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { Icon } from "../components/Icon.jsx";
import "./TraceQuality.css";
import { useState } from "react";
import { Pagination } from "../components/Pagination.jsx";
import { StatusStrip } from "../components/StatusStrip.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";

const empty =
  /** @type {{ data: import("../request/identity.js").Audit[], count: number }} */ ({
    data: [],
    count: 0,
  });
const moduleNames = /** @type {Record<string, string>} */ ({
  auth: "ورود و نشست",
  master: "اطلاعات پایه",
  shipments: "ورود محموله",
  inventory: "موجودی انبار",
  handover: "تحویل به تولید",
  imei: "IMEI و برنامه تولید",
  basket: "آماده‌سازی سبد",
  assembly: "خط مونتاژ",
  stageQc: "کیفیت مرحله‌ای",
  finalQc: "QC نهایی و بسته‌بندی",
  defects: "مرجوعی‌ها",
  finished: "انبار محصول",
  reports: "گزارشات",
  distribution: "توزیع",
  trace: "رهگیری",
  users: "کاربران و دسترسی",
  audit: "سوابق ممیزی",
});
const actionNames = /** @type {Record<string, string>} */ ({
  login: "ورود",
  logout: "خروج",
  "password.change": "تغییر رمز",
  "user.view": "مشاهدهٔ کاربر",
  "user.create": "ایجاد کاربر",
  "user.update": "ویرایش کاربر",
  "user.status": "تغییر وضعیت کاربر",
  "role.create": "ایجاد نقش",
  "role.update": "تغییر مجوز نقش",
  "audit.export": "خروجی ممیزی",
});
const clock = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});
const headings = [
  "زمان",
  "کاربر",
  "نقش",
  "بخش",
  "عملیات",
  "رکورد",
  "قبلی",
  "جدید",
  "نتیجه",
];
/** @param {object|undefined} value */
function diff(value) {
  return value ? JSON.stringify(value) : "—";
}

/** @param {{ exportAllowed: boolean }} props */
export function AuditPage({ exportAllowed }) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [module, setModule] = useState("");
  const [result, setResult] = useState("");
  const [actorId, setActorId] = useState("");
  const [printError, setPrintError] = useState("");
  const query = new URLSearchParams({
    page: String(page),
    q: search,
    module,
    result,
    actorId,
  });
  const events = useResource("/audit?" + query, empty, 0);
  const actors = useResource(
    "/audit/actors",
    /** @type {{id:string,name:string}[]} */ ([]),
    0,
  );
  const summary = useResource(
    "/audit/summary",
    { total: 0, today: 0, rejected: 0, active: 0 },
    0,
  );

  async function printAudit() {
    setPrintError("");
    try {
      /** @type {typeof empty} */
      const report = await request("/audit/export?" + query);
      openReportPrintPreview({
        title: "گزارش ممیزی",
        headers: headings,
        context: [
          "نتیجه " +
            (result === "success"
              ? "موفق"
              : result === "rejected"
                ? "ردشده"
                : "همه"),
          "بخش " + (moduleNames[module] ?? "همه"),
          ...(report.count > report.data.length ? ["۵۰۰ ردیف اخیر"] : []),
        ],
        rows: report.data.map((item) => [
          clock.format(new Date(item.at)),
          item.actorName ?? "—",
          item.roleName ?? "—",
          moduleNames[item.module] ?? item.module,
          actionNames[item.action] ?? item.action,
          item.entityId ?? "—",
          diff(item.before),
          diff(item.after),
          item.result === "success"
            ? "موفق"
            : "ردشده" + (item.reason ? " · " + item.reason : ""),
        ]),
      });
    } catch (error) {
      setPrintError(errorMessage(error));
    }
  }

  return (
    <div className="page-stack qc-reference audit-reference">
      <header className="page-header">
        <h1>تاریخچه فعالیت‌ها و گزارش ممیزی</h1>
        {exportAllowed && (
          <button
            className="trace-output"
            disabled={events.loading || Boolean(events.error)}
            onClick={() => void printAudit()}
          >
            <Icon name="pdf" /> PDF
          </button>
        )}
      </header>
      <StatusStrip
        items={[
          {
            label: "کل رویدادها",
            value:
              summary.loading || summary.error ? undefined : summary.data.total,
          },
          {
            label: "رویدادهای امروز",
            value:
              summary.loading || summary.error ? undefined : summary.data.today,
          },
          {
            label: "عملیات ردشده امروز",
            value:
              summary.loading || summary.error
                ? undefined
                : summary.data.rejected,
            hint: "خطای اسکن، مجوز یا قاعده",
          },
          {
            label: "کاربران فعال امروز",
            value:
              summary.loading || summary.error
                ? undefined
                : summary.data.active,
          },
        ]}
      />
      <section className="panel">
        <div className="qc-filters panel-pad">
          <div className="chips" aria-label="نتیجهٔ عملیات">
            {Object.entries({
              "": "همه",
              success: "موفق",
              rejected: "ردشده",
            }).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={result === id}
                onClick={() => {
                  setResult(id);
                  setPage(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="audit-filter-fields">
            <select
              aria-label="بخش"
              value={module}
              onChange={(event) => {
                setModule(event.target.value);
                setPage(0);
              }}
            >
              <option value="">همه بخش‌ها</option>
              {Object.entries(moduleNames).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="کاربر"
              value={actorId}
              disabled={actors.loading || Boolean(actors.error)}
              onChange={(event) => {
                setActorId(event.target.value);
                setPage(0);
              }}
            >
              <option value="">همه کاربران</option>
              {actors.data.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <input
              aria-label="رکورد، کاربر یا عملیات"
              placeholder="رکورد یا عملیات…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </div>
        </div>
        {(events.error || actors.error || summary.error || printError) && (
          <p className="panel-pad" role="alert">
            {events.error || actors.error || summary.error || printError}
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "زمان",
                  "کاربر",
                  "بخش",
                  "عملیات",
                  "رکورد مرتبط",
                  "قبلی ← جدید",
                  "نتیجه",
                ].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.data.data.map((item) => (
                <tr
                  key={item._id}
                  className={
                    item.result === "rejected" ? "qc-result-fail" : undefined
                  }
                >
                  <td>{clock.format(new Date(item.at))}</td>
                  <td>
                    {item.actorName ?? "—"}{" "}
                    {item.roleName && (
                      <small className="audit-actor-role">
                        ({item.roleName})
                      </small>
                    )}
                  </td>
                  <td>{moduleNames[item.module] ?? item.module}</td>
                  <td>{actionNames[item.action] ?? item.action}</td>
                  <td>
                    <small dir="ltr">{item.entityId ?? "—"}</small>
                  </td>
                  <td>
                    {item.before || item.after ? (
                      <details>
                        <summary className="audit-diff-preview">
                          {diff(item.before)} ← {diff(item.after)}
                        </summary>
                        <pre dir="ltr">
                          {JSON.stringify(
                            {
                              before: item.before ?? null,
                              after: item.after ?? null,
                            },
                            null,
                            2,
                          )}
                        </pre>
                      </details>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <span
                      className={
                        item.result === "success"
                          ? "badge active"
                          : "badge danger"
                      }
                      title={item.reason}
                    >
                      {item.result === "success" ? "موفق" : "ردشده"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {events.loading ? (
          <p className="panel-pad" role="status">
            در حال دریافت…
          </p>
        ) : (
          !events.data.count && <p className="panel-pad">سابقه‌ای پیدا نشد.</p>
        )}
        {events.data.count > 12 && (
          <Pagination
            reference
            page={page}
            count={events.data.count}
            onPage={setPage}
          />
        )}
      </section>
    </div>
  );
}
