import { openPrintPreview } from "../components/PrintPreview.jsx";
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
  const successes = useResource("/audit?size=1&result=success", empty, 0);
  const rejections = useResource("/audit?size=1&result=rejected", empty, 0);

  async function printAudit() {
    setPrintError("");
    try {
      await request("/audit/export?" + query);
      openPrintPreview();
    } catch (error) {
      setPrintError(errorMessage(error));
    }
  }

  return (
    <>
      <header className="page-header">
        <h1>تاریخچه فعالیت‌ها و گزارش ممیزی</h1>
        {exportAllowed && (
          <button
            disabled={events.loading || Boolean(events.error)}
            onClick={() => void printAudit()}
          >
            PDF
          </button>
        )}
      </header>
      <StatusStrip
        items={[
          {
            label: "نتایج فیلترشده",
            value: events.loading ? undefined : events.data.count,
          },
          {
            label: "عملیات موفق",
            value:
              successes.loading || successes.error
                ? undefined
                : successes.data.count,
          },
          {
            label: "عملیات ردشده",
            value:
              rejections.loading || rejections.error
                ? undefined
                : rejections.data.count,
          },
          {
            label: "ردیف‌های این صفحه",
            value: events.loading ? undefined : events.data.data.length,
          },
        ]}
      />
      <section className="panel">
        <div className="toolbar panel-pad">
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
          <div className="toolbar filter-controls">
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
        {(events.error || actors.error || printError) && (
          <p className="panel-pad" role="alert">
            {events.error || actors.error || printError}
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>زمان</th>
                <th>کاربر</th>
                <th>بخش</th>
                <th>عملیات</th>
                <th>رکورد مرتبط</th>
                <th>قبلی ← جدید</th>
                <th>نتیجه</th>
              </tr>
            </thead>
            <tbody>
              {events.data.data.map((item) => (
                <tr key={item._id}>
                  <td>{clock.format(new Date(item.at))}</td>
                  <td>{item.actorName ?? "—"}</td>
                  <td>{moduleNames[item.module] ?? item.module}</td>
                  <td>{actionNames[item.action] ?? item.action}</td>
                  <td>
                    <small dir="ltr">{item.entityId ?? "—"}</small>
                  </td>
                  <td>
                    {item.before || item.after ? (
                      <details>
                        <summary>مشاهده</summary>
                        <div className="audit-changes">
                          <div>
                            <strong>قبلی</strong>
                            <pre dir="ltr">
                              {JSON.stringify(item.before ?? null, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <strong>جدید</strong>
                            <pre dir="ltr">
                              {JSON.stringify(item.after ?? null, null, 2)}
                            </pre>
                          </div>
                        </div>
                      </details>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <span
                      className={
                        item.result === "success" ? "badge active" : "badge"
                      }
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
        <Pagination page={page} count={events.data.count} onPage={setPage} />
      </section>
    </>
  );
}
