import "../imei/imei.css";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import {
  emptyOptions,
  hamtaLabels,
  imeiCount,
  imeiDate,
  pairLabels,
  mismatchLabels,
} from "../imei/api.js";
import {
  ImeiOrderRow,
  ImeiPairRow,
  imeiHeaders,
  imeiReport,
} from "../imei/List.jsx";
import { ImeiDialog } from "../imei/Dialog.jsx";
import { ImportEditor, ImportReport, OrderEditor } from "../imei/Editors.jsx";
import {
  CorrectionEditor,
  HamtaDemo,
  HamtaEvidenceEditor,
  HamtaEditor,
} from "../imei/HamtaEditor.jsx";

/** @typedef {import("../imei/api.js").Pair|import("../imei/api.js").Order|import("../imei/api.js").Unit} Row */
/** @typedef {import("../imei/api.js").Unit} Unit */
const tabs = /** @type {const} */ ([
  ["pool", "فهرست IMEI مجاز"],
  ["hamta", "فعال‌سازی همتا"],
  ["orders", "برنامه و دستور تولید"],
]);
const empty = /** @type {{data:Row[],count:number}} */ ({ data: [], count: 0 });
const zero = {
  pool: 0,
  free: 0,
  allocated: 0,
  pending: 0,
  activated: 0,
  error: 0,
  hamta: 0,
  orders: 0,
};
const verificationLabels = {
  "": "همتا: همه",
  confirmed: "تأیید همتا گرفته",
  unconfirmed: "بدون تأیید همتا",
};
const compactPoolLabels = {
  ...pairLabels,
  void: "ابطال",
  submitted: "ارسال‌شده",
};

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function ImeiPage({ profile }) {
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("tab");
  const tab =
    requestedTab === "status"
      ? "hamta"
      : (tabs.find(([key]) => key === requestedTab)?.[0] ?? "pool");
  const [q, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [verification, setVerification] = useState("");
  const [page, setPage] = useState(0);
  const [rev, update] = useState(0);
  const [panel, setPanel] = useState(
    /** @type {""|"import"|"order"|"imports"|"hamta"|"demo"|"correction"|"evidence"} */ (
      ""
    ),
  );
  const [ids, setIds] = useState(/** @type {string[]} */ ([]));
  const [editing, setEditing] = useState(/** @type {Unit[]} */ ([]));
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const options = useResource("/imei/options", emptyOptions, 0);
  const query = new URLSearchParams({
    page: String(page),
    q,
    status,
    ...(tab === "pool" ? { statusMode: "display" } : {}),
    ...(tab === "pool" && verification ? { verification } : {}),
  });
  const list = useResource("/imei/" + tab + "?" + query, empty, rev);
  const overview = useResource("/imei/overview", zero, rev);
  const counts = overview.data;
  const canTrace = profile.permissions.includes("trace:view");
  const listUnits = list.data.data.filter((row) => "orderCode" in row);
  const selected = listUnits.filter((row) => ids.includes(row.id));
  const eligible = selected.every(
    (item) =>
      (item.hamtaStatus === "pending") ===
      (selected[0]?.hamtaStatus === "pending"),
  );
  const statuses = tab === "pool" ? pairLabels : hamtaLabels;
  const close = () => setPanel("");
  const refresh = () => {
    update((value) => value + 1);
    setIds([]);
  };
  async function print() {
    setPrinting(true);
    setError("");
    try {
      const filters = new URLSearchParams(query);
      filters.delete("page");
      filters.set("all", "true");
      /** @type {{data:Row[]}} */
      const result = await request("/imei/" + tab + "/export?" + filters);
      openReportPrintPreview(
        imeiReport(tab, result.data, [
          ...(status
            ? [pairLabels[/** @type {keyof typeof pairLabels} */ (status)]]
            : []),
          ...(tab === "pool" && verification
            ? [
                verificationLabels[
                  /** @type {keyof typeof verificationLabels} */ (verification)
                ],
              ]
            : []),
          ...(q.trim() ? [q.trim()] : []),
        ]),
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPrinting(false);
    }
  }
  if (requestedTab === "incoming-boards" || requestedTab === "mismatches")
    return <BoardReconciliation key={requestedTab} mode={requestedTab} />;
  return (
    <div className="imei-screen">
      <header className="page-header">
        <h1>مدیریت IMEI و برنامه تولید</h1>
        <div className="toolbar">
          {profile.permissions.includes("imei:pdf") && (
            <button
              className="imei-button"
              disabled={printing || list.loading || Boolean(list.error)}
              onClick={() => void print()}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M6 2h9l5 5v15H6zM14 2v6h6M9 15h1.5a1.5 1.5 0 0 0 0-3H9v5M14 12v5M14 12h2M14 14.5h1.5" />
              </svg>
              PDF
            </button>
          )}
          {options.data.lines.length > 0 && options.data.models.length > 0 && (
            <button className="imei-button" onClick={() => setPanel("order")}>
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M5 12h14M12 5v14" />
              </svg>
              دستور تولید
            </button>
          )}
          {tab === "hamta" && options.data.demo && (
            <button onClick={() => setPanel("demo")}>شبیه‌سازی همتا</button>
          )}
          {tab === "hamta" && selected.length > 0 && (
            <button
              className="primary"
              disabled={!eligible}
              onClick={() => {
                setEditing(selected);
                setPanel("hamta");
              }}
            >
              ثبت گروهی نتیجه
            </button>
          )}
          {tab === "pool" && options.data.canViewImports && (
            <button className="imei-button" onClick={() => setPanel("imports")}>
              سوابق ورود
            </button>
          )}
          {options.data.canImport && options.data.models.length > 0 && (
            <button
              className="imei-button primary"
              onClick={() => setPanel("import")}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 17h2" />
              </svg>
              بارگذاری IMEI مجاز
            </button>
          )}
        </div>
      </header>
      <div className="toolbar">
        <button
          className="imei-button"
          onClick={() => setParams({ tab: "incoming-boards" })}
        >
          IMEI بردهای ورودی
        </button>
        <button
          className="imei-button"
          onClick={() => setParams({ tab: "mismatches" })}
        >
          عدم تطابق IMEI سبد
        </button>
      </div>
      <dl className="panel status-strip imei-status">
        {[
          ["IMEI آزاد", counts.free, "", ""],
          ["تخصیص‌یافته (در تولید)", counts.allocated, "", ""],
          ["در انتظار ثبت همتا", counts.pending, "پس از QC نهایی", "pending"],
          ["فعال در همتا", counts.activated, "", ""],
          [
            "خطا / پیگیری",
            counts.error,
            counts.error ? "نیازمند اقدام" : "بدون خطا",
            counts.error ? "error" : "quiet",
          ],
        ].map(([label, count, hint, tone]) => (
          <div className={"imei-stat " + tone} key={label}>
            <dt>{label}</dt>
            <dd>
              {typeof count === "number" && !overview.loading && !overview.error
                ? imeiCount(count)
                : "—"}
            </dd>
            {hint && <dd className="status-hint">{hint}</dd>}
          </div>
        ))}
      </dl>
      <nav className="imei-tabs" aria-label="مدیریت IMEI">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            className={tab === key ? "active" : ""}
            onClick={() => {
              setParams(key === "pool" ? {} : { tab: key });
              setQuery("");
              setStatus("");
              setVerification("");
              setPage(0);
              setIds([]);
              setError("");
            }}
          >
            {label}{" "}
            {!overview.loading && !overview.error && (
              <span>{imeiCount(counts[key])}</span>
            )}
          </button>
        ))}
      </nav>
      <section className="panel">
        <div
          className={
            "imei-table-heading " +
            (tab === "orders" ? "imei-orders-heading" : "")
          }
        >
          {tab !== "pool" && (
            <div>
              <h2>
                {tab === "orders"
                  ? "دستورهای تولید"
                  : "ثبت گوشی‌های تولیدشده در سامانه همتا"}
              </h2>
              {tab === "hamta" && (
                <p>
                  گوشی پس از تأیید QC نهایی آماده ثبت است و کد رهگیری در پروندهٔ
                  گوشی ذخیره می‌شود.
                </p>
              )}
            </div>
          )}
          <div className="toolbar imei-filter-bar">
            {tab !== "orders" && (
              <div
                className="imei-segment"
                role="group"
                aria-label="وضعیت IMEI"
              >
                {Object.entries({
                  "": "همه",
                  ...(tab === "pool" ? compactPoolLabels : statuses),
                }).map(([key, label]) => (
                  <button
                    key={key}
                    aria-pressed={status === key}
                    onClick={() => {
                      setStatus(key);
                      setPage(0);
                      setIds([]);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <div className="toolbar imei-filter-controls">
              {tab === "pool" && (
                <div
                  className="imei-segment"
                  role="group"
                  aria-label="تأیید همتا"
                >
                  {Object.entries(verificationLabels).map(([key, label]) => (
                    <button
                      key={key}
                      aria-pressed={verification === key}
                      onClick={() => {
                        setVerification(key);
                        setPage(0);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <input
                aria-label="جست‌وجو"
                maxLength={100}
                placeholder={
                  tab === "orders" ? "جست‌وجوی دستور…" : "جست‌وجوی IMEI"
                }
                value={q}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                  setIds([]);
                }}
              />
            </div>
          </div>
        </div>
        {(error || list.error || options.error || overview.error) && (
          <p className="panel-pad" role="alert">
            {error || list.error || options.error || overview.error}
          </p>
        )}
        {!eligible && (
          <p className="panel-pad" role="status">
            گوشی‌های آمادهٔ ثبت اولیه و گوشی‌های نیازمند تطبیق را جدا انتخاب
            کنید.
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {imeiHeaders[tab].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.data.data.map((row) => {
                if ("orderCode" in row)
                  return (
                    <tr key={row.id}>
                      <td>
                        {row.canApprove && row.hamtaStatus !== "activated" && (
                          <input
                            type="checkbox"
                            aria-label={"انتخاب " + row.code}
                            checked={ids.includes(row.id)}
                            onChange={(event) => {
                              setIds(
                                event.target.checked
                                  ? [...ids, row.id]
                                  : ids.filter((id) => id !== row.id),
                              );
                            }}
                          />
                        )}
                      </td>
                      <td>
                        <bdi className="imei-mono">{row.numbers[0]}</bdi>
                      </td>
                      <td>
                        <bdi className="imei-mono">{row.numbers[1] ?? "—"}</bdi>
                      </td>
                      <td>{row.modelName}</td>
                      <td>{imeiDate(row.qcPassedAt)}</td>
                      <td>
                        {row.hamtaStatus && (
                          <span className={"imei-badge " + row.hamtaStatus}>
                            {hamtaLabels[row.hamtaStatus]}
                          </span>
                        )}
                        {row.hamtaReason && <div>{row.hamtaReason}</div>}
                      </td>
                      <td>
                        <bdi className="imei-mono">
                          {row.trackingCode ?? "—"}
                        </bdi>
                      </td>
                      <td>
                        {row.canApprove &&
                          (row.hamtaStatus === "activated" ? (
                            <button
                              onClick={() => {
                                setEditing([row]);
                                setPanel("correction");
                              }}
                            >
                              ارجاع اصلاحیه
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setEditing([row]);
                                setPanel("hamta");
                              }}
                            >
                              ثبت نتیجه
                            </button>
                          ))}

                        {row.evidenceFile ? (
                          <a
                            href={
                              "/api/v1/imei/units/" + row.id + "/hamta-evidence"
                            }
                            download
                          >
                            {row.evidenceFile.name}
                          </a>
                        ) : (
                          row.canApprove &&
                          row.hamtaStatus === "activated" && (
                            <button
                              onClick={() => {
                                setEditing([row]);
                                setPanel("evidence");
                              }}
                            >
                              پیوست شاهد
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                return "colorName" in row ? (
                  <ImeiOrderRow key={row.id} order={row} />
                ) : (
                  <ImeiPairRow key={row.id} pair={row} canTrace={canTrace} />
                );
              })}
            </tbody>
          </table>
        </div>
        {list.loading ? (
          <p className="panel-pad" role="status">
            در حال دریافت…
          </p>
        ) : (
          !list.data.count && <p className="panel-pad">رکوردی پیدا نشد.</p>
        )}
        {list.data.count > 12 && (
          <Pagination
            page={page}
            count={list.data.count}
            onPage={(next) => {
              setPage(next);
              setIds([]);
            }}
          />
        )}
      </section>
      {panel === "import" && (
        <ImportEditor
          options={options.data}
          close={close}
          updated={() => {
            setParams({});
            setQuery("");
            setStatus("");
            setVerification("");
            setPage(0);
            refresh();
          }}
        />
      )}
      {panel === "order" && (
        <OrderEditor
          options={options.data}
          close={close}
          created={() => {
            close();
            setParams({ tab: "orders" });
            setPage(0);
            setQuery("");
            setStatus("");
            setVerification("");
            refresh();
          }}
        />
      )}
      {panel === "imports" && <ImportHistory close={close} />}
      {panel === "hamta" && (
        <HamtaEditor
          units={editing}
          close={close}
          saved={() => {
            close();
            refresh();
          }}
        />
      )}
      {panel === "demo" && <HamtaDemo close={close} />}
      {panel === "evidence" && (
        <HamtaEvidenceEditor
          unit={editing[0]}
          close={close}
          saved={() => {
            close();
            refresh();
          }}
        />
      )}
      {panel === "correction" && (
        <CorrectionEditor unit={editing[0]} close={close} />
      )}
    </div>
  );
}

/** @param {{mode:"incoming-boards"|"mismatches"}} props */
function BoardReconciliation({ mode }) {
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(0);
  const [q, setQuery] = useState("");
  const [onlyMismatch, setOnlyMismatch] = useState(false);
  const incoming = mode === "incoming-boards";
  const options = new URLSearchParams({
    q,
    page: String(page),
    status: onlyMismatch ? "mismatch" : "",
  });
  const report = useResource(
    "/imei/" + mode + "?" + options,
    /** @type {{data:{id?:string,imei:string,reason:string,cartonCode?:string,shipmentCode?:string,modelName?:string,lineName?:string,at:string}[],count:number}} */ ({
      data: [],
      count: 0,
    }),
    0,
  );
  return (
    <div className="imei-screen">
      <header className="page-header">
        <h1>{incoming ? "IMEI بردهای ورودی" : "عدم تطابق IMEI سبد"}</h1>
        <button
          className="imei-button"
          onClick={() => {
            const next = new URLSearchParams(params);
            next.delete("tab");
            setParams(next);
          }}
        >
          فهرست IMEI مجاز
        </button>
      </header>
      <section className="panel">
        <div className="toolbar panel-pad">
          <label>
            جست‌وجوی IMEI{" "}
            <input
              value={q}
              dir="ltr"
              maxLength={40}
              onChange={(event) => {
                setPage(0);
                setQuery(event.target.value);
              }}
            />
          </label>
          {incoming && (
            <label>
              <input
                type="checkbox"
                checked={onlyMismatch}
                onChange={(event) => {
                  setPage(0);
                  setOnlyMismatch(event.target.checked);
                }}
              />{" "}
              فقط مغایرت‌ها
            </label>
          )}
          <span>{report.data.count.toLocaleString("fa-IR")} رکورد</span>
        </div>
        {report.error && (
          <p role="alert" className="panel-pad">
            {report.error}
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>IMEI</th>
                <th>{incoming ? "محموله" : "مدل"}</th>
                <th>{incoming ? "کارتن" : "خط تولید"}</th>
                <th>وضعیت تطبیق</th>
                <th>زمان ثبت</th>
              </tr>
            </thead>
            <tbody>
              {report.data.data.map((row) => (
                <tr
                  key={row.id ?? row.imei}
                  className={row.reason === "MATCHED" ? "" : "qc-result-fail"}
                >
                  <td>
                    <bdi>{row.imei || "—"}</bdi>
                  </td>
                  <td>{row.shipmentCode ?? row.modelName ?? "—"}</td>
                  <td>{row.cartonCode ?? row.lineName ?? "—"}</td>
                  <td>{mismatchLabels[row.reason] ?? row.reason}</td>
                  <td>{imeiDate(row.at, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!report.loading && !report.error && report.data.count === 0 && (
          <p className="panel-pad">موردی یافت نشد.</p>
        )}
        {report.data.count > 12 && (
          <Pagination
            reference
            page={page}
            count={report.data.count}
            onPage={setPage}
          />
        )}
      </section>
    </div>
  );
}

/** @param {{close:()=>void}} props */
function ImportHistory({ close }) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(
    /** @type {import("../imei/api.js").ImportReport|null} */ (null),
  );
  const history = useResource(
    "/imei/imports?page=" + page,
    /** @type {{data:import("../imei/api.js").ImportReport[],count:number}} */ ({
      data: [],
      count: 0,
    }),
    0,
  );
  return (
    <ImeiDialog title="سوابق ورود فهرست IMEI" onClose={close}>
      {history.error && <p role="alert">{history.error}</p>}
      {selected ? (
        <>
          <ImportReport report={selected} />
          <button onClick={() => setSelected(null)}>بازگشت به سوابق</button>
        </>
      ) : (
        <>
          {history.loading ? (
            <p role="status">در حال دریافت…</p>
          ) : (
            !history.data.count && <p>سابقه‌ای پیدا نشد.</p>
          )}
          <ul>
            {history.data.data.map((item) => (
              <li key={item.id}>
                <button onClick={() => setSelected(item)}>
                  {item.source} · {item.modelName} ·{" "}
                  {item.accepted.toLocaleString("fa")} ثبت
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={page} count={history.data.count} onPage={setPage} />
        </>
      )}
      <button onClick={close}>بستن</button>
    </ImeiDialog>
  );
}
