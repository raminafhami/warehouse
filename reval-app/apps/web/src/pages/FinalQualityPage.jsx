import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { BarcodeLabel } from "../components/BarcodeLabel.jsx";
import { Icon } from "../components/Icon.jsx";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { assemblyDate } from "../assembly/api.js";
import { Pagination } from "../components/Pagination.jsx";
import { StatusStrip } from "../components/StatusStrip.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import "./TraceQuality.css";
import { useCommand } from "../request/useCommand.js";

const statusLabels = {
  testing: "در صف آزمون",
  rework: "ارجاع به اصلاح",
  passed: "تأییدشده",
  packed: "بسته‌بندی‌شده",
};
/** @typedef {{id:string,code:string,imei?:string,modelName:string,colorName:string,lineName:string,status:keyof typeof statusLabels}} Phone */
/** @typedef {{id:string,numbers:string[],modelName:string,qcPassedAt:string,packedAt?:string,approver?:string,hamtaStatus?:string,status:keyof typeof statusLabels}} RecentPhone */

/** @param {{pdf?:boolean}} props */
export function FinalQualityPage({ pdf }) {
  const [query, setQuery] = useState(""),
    [modelId, setModel] = useState(""),
    [page, setPage] = useState(0);
  const [params, setParams] = useSearchParams();
  const [revision, reload] = useState(0);
  const [recentPage, setRecentPage] = useState(0);
  const [printError, setPrintError] = useState("");
  const view =
    params.get("view") === "packing" || params.get("tab") === "pack"
      ? "packing"
      : "testing";
  const filters = new URLSearchParams({
    q: query,
    modelId,
    page: String(page),
    view,
  });
  const record = useResource(
    "/final-qc?" + filters,
    /** @type {{items:Phone[],models:{id:string,name:string}[],count:number,packedToday:number,statuses:Partial<Record<keyof typeof statusLabels,number>>}} */ ({
      items: [],
      models: [],
      count: 0,
      packedToday: 0,
      statuses: {},
    }),
    revision,
  );
  const recent = useResource(
    "/final-qc/recent?size=6&page=" + recentPage,
    /** @type {{items:RecentPhone[],count:number}} */ ({ items: [], count: 0 }),
    revision,
  );
  const selectedId = params.get("phone") ?? record.data.items[0]?.id;
  const stats = record.data.statuses;
  async function print() {
    setPrintError("");
    try {
      /** @type {{items:RecentPhone[],count:number}} */
      const report = await request("/final-qc/recent?print=true");
      openReportPrintPreview({
        title: "گزارش کیفیت نهایی و بسته‌بندی",
        headers: [
          "IMEI1",
          "IMEI2",
          "مدل",
          "تأیید QC",
          "تأییدکننده",
          "بسته‌بندی",
        ],
        context: report.count > report.items.length ? ["۵۰۰ ردیف اخیر"] : [],
        rows: report.items.map((row) => [
          row.numbers[0],
          row.numbers[1] ?? "—",
          row.modelName,
          assemblyDate(row.qcPassedAt),
          row.approver ?? "—",
          row.packedAt ? assemblyDate(row.packedAt) : "در انتظار",
        ]),
      });
    } catch (error) {
      setPrintError(errorMessage(error));
    }
  }
  return (
    <div className="page-stack qc-reference final-quality-reference">
      <header className="page-header">
        <h1>کنترل کیفیت نهایی و بسته‌بندی</h1>
        {pdf && (
          <button className="trace-output" onClick={() => void print()}>
            <Icon name="pdf" /> PDF
          </button>
        )}
      </header>
      {printError && <p role="alert">{printError}</p>}
      <StatusStrip
        items={[
          { label: "صف QC نهایی", value: stats.testing ?? 0 },
          { label: "مردود · در حال اصلاح", value: stats.rework ?? 0 },
          { label: "در انتظار بسته‌بندی", value: stats.passed ?? 0 },
          { label: "بسته‌بندی‌شده (امروز)", value: record.data.packedToday },
        ].map((item) => ({
          ...item,
          value: record.loading || record.error ? undefined : item.value,
        }))}
      />
      <div className="tabs">
        {
          /** @type {const} */ ([
            ["testing", "تست نهایی"],
            ["packing", "بسته‌بندی و برچسب جعبه"],
          ]).map(([key, title]) => (
            <button
              key={key}
              aria-pressed={key === view}
              onClick={() => {
                setParams({ view: key });
                setPage(0);
              }}
            >
              {title}
              {!record.loading && !record.error && (
                <span className="tab-count">
                  {(key === "testing"
                    ? (stats.testing ?? 0)
                    : (stats.passed ?? 0)
                  ).toLocaleString("fa")}
                </span>
              )}
            </button>
          ))
        }
      </div>
      <div className="split-detail">
        <section className="panel page-stack">
          <div className="panel-heading">
            <h2>
              {view === "testing" ? "صف کنترل کیفیت نهایی" : "صف بسته‌بندی"}
            </h2>
          </div>
          <div className="toolbar panel-pad">
            <label>
              جستجوی گوشی یا خط{" "}
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
            </label>
            <label>
              مدل{" "}
              <select
                value={modelId}
                onChange={(event) => {
                  setModel(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">همهٔ مدل‌ها</option>
                {record.data.models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {record.error && <p role="alert">{record.error}</p>}
          {!record.loading && !record.data.count && (
            <p>گوشی در این صف پیدا نشد.</p>
          )}
          <ul className="record-list">
            {record.data.items.map((phone) => (
              <li key={phone.id}>
                <Link
                  to={"?" + new URLSearchParams({ view, phone: phone.id })}
                  aria-current={selectedId === phone.id ? "true" : undefined}
                >
                  <bdi>{phone.imei ?? phone.code}</bdi>
                  <span className="badge">{statusLabels[phone.status]}</span>
                  <small>
                    {phone.modelName} · {phone.colorName} · {phone.code}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
          {record.data.count > 12 && (
            <Pagination
              reference
              page={page}
              count={record.data.count}
              onPage={setPage}
            />
          )}
        </section>
        {selectedId ? (
          <FinalQualityDetail
            key={selectedId}
            selectedId={selectedId}
            onUpdated={() => reload((value) => value + 1)}
          />
        ) : (
          <section className="panel detail-placeholder">
            {record.loading
              ? "در حال دریافت صف…"
              : "گوشی را از صف انتخاب کنید."}
          </section>
        )}
      </div>
      <section className="panel">
        <header className="panel-heading">
          <h2>گوشی‌های تکمیل‌شده اخیر</h2>
        </header>
        {recent.error && (
          <p className="panel-pad" role="alert">
            {recent.error}
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {["IMEI", "تکمیل", "تأییدکننده", "همتا", "وضعیت گوشی"].map(
                  (item) => (
                    <th key={item}>{item}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {recent.data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={"/trace?q=" + encodeURIComponent(row.numbers[0])}>
                      <bdi>{row.numbers[0]}</bdi>
                    </Link>
                  </td>
                  <td>{assemblyDate(row.qcPassedAt)}</td>
                  <td>{row.approver ?? "—"}</td>
                  <td>
                    {{
                      pending: "در انتظار",
                      submitted: "ارسال‌شده",
                      error: "خطا",
                      activated: "فعال",
                    }[
                      /** @type {"pending"|"submitted"|"error"|"activated"} */ (
                        row.hamtaStatus
                      )
                    ] ?? "—"}
                  </td>
                  <td>{statusLabels[row.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!recent.loading && !recent.error && !recent.data.items.length && (
          <p className="panel-pad">گوشی تکمیل‌شده‌ای یافت نشد.</p>
        )}
        {recent.data.count > 6 && (
          <Pagination
            reference
            page={recentPage}
            size={6}
            count={recent.data.count}
            onPage={setRecentPage}
          />
        )}
      </section>
    </div>
  );
}

/** @typedef {{unit:Omit<Phone,"status">&{numbers:string[]},record:{round:number,version:number,status:keyof typeof statusLabels,labelAt?:string,cartonId?:string}|null,checks:Record<string,string>,packing:string[],steps:{id:string,name:string}[],results:{id:string,round:number,item:string,outcome:"pass"|"fail",at:string}[],rejections:{id:string,round:number,stationId:string,reason:string}[],access:Record<"check"|"approve"|"reject"|"label"|"pack",boolean>}} Detail */

/** @param {{selectedId?:string,onUpdated?:()=>void}} props */
export function FinalQualityDetail({ selectedId, onUpdated }) {
  const { id: routeId } = useParams();
  const id = selectedId ?? routeId;
  const path = "/final-qc/" + id;
  const [revision, reload] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState(false),
    [packingChecks, setPackingChecks] = useState(
      /** @type {Record<number, boolean>} */ ({}),
    );
  const command = useCommand();
  const {
    data,
    loading,
    error: loadError,
  } = useResource(path, /** @type {Detail|null} */ (null), revision);
  if (!data)
    return (
      <p role={loadError ? "alert" : "status"}>
        {loadError || "در حال دریافت پرونده…"}
      </p>
    );
  const { unit, record, access, checks, steps, results, rejections, packing } =
    data;
  const round = record?.round ?? 1,
    status = record?.status ?? "testing";
  const current = results.filter((row) => row.round === round),
    blocked = busy || loading;
  const arranged = packing
    .slice(0, -1)
    .map((_, index) => packingChecks[index] === true);
  const affixedIndex = packing.length - 1;
  const allArranged = arranged.every(Boolean);
  const allPacked = allArranged && packingChecks[affixedIndex] === true;
  /** @param {string} action @param {object} values */
  async function save(action, values) {
    if (blocked) return;
    setBusy(true);
    setError("");
    try {
      await command(path + "/" + action, {
        version: record?.version ?? 0,
        ...values,
      });
      reload((value) => value + 1);
      onUpdated?.();
      if (action === "label") setPreview(true);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  /** @param {string} action @param {import("react").FormEvent<HTMLFormElement>} event */
  function form(action, event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save(
      action,
      action === "pack"
        ? {
            scans: unit.numbers.map((_, index) => values.get("imei" + index)),
            checklist: packing.map((_, index) => packingChecks[index] === true),
          }
        : Object.fromEntries(values),
    );
  }
  return (
    <div className="page-stack">
      <h1>کیفیت نهایی · {unit.code}</h1>
      {!selectedId && <Link to="/final-qc">صف کیفیت نهایی</Link>}
      <section className="panel panel-pad">
        <dl className="basket-summary-fields">
          {unit.numbers.map((number, index) => (
            <div key={number}>
              <dt>IMEI{index + 1}</dt>
              <dd>
                <bdi>{number}</bdi>
              </dd>
            </div>
          ))}
          <div>
            <dt>مدل · رنگ</dt>
            <dd>
              {unit.modelName} · {unit.colorName}
            </dd>
          </div>
          <div>
            <dt>خط تولید</dt>
            <dd>{unit.lineName}</dd>
          </div>
          <div>
            <dt>وضعیت</dt>
            <dd>{statusLabels[status]}</dd>
          </div>
        </dl>
      </section>
      <section
        className={
          status === "passed" ? "page-stack" : "panel panel-pad page-stack"
        }
      >
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
        {status === "testing" && (
          <>
            <header className="page-header">
              <h2>چک‌لیست تست سلامت کلی</h2>
              {access.check && (
                <button
                  disabled={
                    blocked ||
                    current.some((row) => row.outcome === "fail") ||
                    current.length >= Object.keys(checks).length
                  }
                  onClick={() => void save("check-all", {})}
                >
                  ثبت قبول برای همه
                </button>
              )}
            </header>
            {Object.entries(checks).map(([item, label]) => {
              const test = current.find((row) => row.item === item);
              return (
                <div className="toolbar quality-check-row" key={item}>
                  <span>{label}</span>
                  {test ? (
                    <strong
                      className={
                        test.outcome === "pass"
                          ? "badge active"
                          : "badge danger"
                      }
                    >
                      {test.outcome === "pass" ? "قبول" : "رد"}
                    </strong>
                  ) : access.check ? (
                    <>
                      <button
                        disabled={blocked}
                        onClick={() =>
                          void save("check", { item, outcome: "pass" })
                        }
                      >
                        قبول
                      </button>
                      <button
                        disabled={blocked}
                        onClick={() =>
                          void save("check", { item, outcome: "fail" })
                        }
                      >
                        رد
                      </button>
                    </>
                  ) : (
                    <span>در انتظار آزمون</span>
                  )}
                </div>
              );
            })}
            {access.reject && current.some((row) => row.outcome === "fail") && (
              <form
                className="toolbar"
                onSubmit={(event) => form("reject", event)}
              >
                <label>
                  ایستگاه اصلاح{" "}
                  <select name="stationId" required>
                    <option value="">انتخاب کنید</option>
                    {steps.map((step) => (
                      <option key={step.id} value={step.id}>
                        {step.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  علت مردودی <input name="reason" required maxLength={500} />
                </label>
                <button disabled={blocked}>ارجاع برای اصلاح</button>
              </form>
            )}
            {access.approve && (
              <form
                className="toolbar"
                onSubmit={(event) => form("approve", event)}
              >
                <label>
                  اسکن IMEI گوشی <input name="code" required dir="ltr" />
                </label>
                <button
                  disabled={
                    blocked ||
                    Object.keys(checks).length !==
                      current.filter((row) => row.outcome === "pass").length
                  }
                >
                  تأیید کیفیت نهایی
                </button>
              </form>
            )}
          </>
        )}
        {status === "rework" && (
          <p>
            گوشی در صف ایستگاه اصلاح است. پس از تأیید مرحله، تلاش تازه در کیفیت
            نهایی باز می‌شود.
          </p>
        )}
        {status === "packed" && access.label && record?.labelAt && (
          <button disabled={blocked} onClick={() => setPreview(true)}>
            چاپ مجدد برچسب جعبه
          </button>
        )}
        {status === "passed" && (
          <form
            className="quality-packing page-stack"
            onSubmit={(event) => form("pack", event)}
          >
            <fieldset className="page-stack" disabled={blocked || !access.pack}>
              <legend>۱. چیدمان جعبه</legend>
              <p>گوشی و اقلام همراه را داخل جعبه بگذارید و تک‌تک تأیید کنید.</p>
              {packing.slice(0, -1).map((label, index) => (
                <label key={index}>
                  <input
                    type="checkbox"
                    checked={packingChecks[index] === true}
                    onChange={(event) =>
                      setPackingChecks({
                        ...packingChecks,
                        [index]: event.target.checked,
                      })
                    }
                  />{" "}
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset className="page-stack">
              <legend>
                ۲. چاپ برچسب{" "}
                {unit.numbers.length > 1 ? "IMEI1 / IMEI2" : "IMEI"} و چسباندن
                روی جعبه اصلی
              </legend>
              {access.label && (
                <button
                  type="button"
                  disabled={
                    blocked ||
                    (!record?.labelAt && (!access.pack || !allArranged))
                  }
                  onClick={() =>
                    record?.labelAt
                      ? setPreview(true)
                      : void save("label", { checklist: arranged })
                  }
                >
                  {record?.labelAt ? "چاپ مجدد برچسب جعبه" : "چاپ برچسب جعبه"}
                </button>
              )}
              {access.label && !record?.labelAt && !allArranged && (
                <p>پس از تأیید چیدمان جعبه فعال می‌شود.</p>
              )}
              <label>
                <input
                  type="checkbox"
                  disabled={blocked || !access.pack || !record?.labelAt}
                  checked={packingChecks[affixedIndex] === true}
                  onChange={(event) =>
                    setPackingChecks({
                      ...packingChecks,
                      [affixedIndex]: event.target.checked,
                    })
                  }
                />{" "}
                {packing[affixedIndex]}
              </label>
            </fieldset>
            <fieldset
              className="page-stack"
              disabled={
                blocked || !access.pack || !record?.labelAt || !allPacked
              }
            >
              <legend>۳. اسکن برچسب روی جعبه و ثبت بسته‌بندی</legend>
              {unit.numbers.map((_, index) => (
                <label key={index}>
                  اسکن IMEI {index + 1} روی جعبه{" "}
                  <input name={"imei" + index} required dir="ltr" />
                </label>
              ))}
              <button>ثبت بسته‌بندی</button>
            </fieldset>
          </form>
        )}
        {!!rejections.length && (
          <section>
            <h2>سابقهٔ ارجاع</h2>
            {rejections.map((row) => (
              <p key={row.id}>
                تلاش {row.round} ·{" "}
                {steps.find((step) => step.id === row.stationId)?.name} ·{" "}
                {row.reason}
              </p>
            ))}
          </section>
        )}
        {results.some((row) => row.round !== round) && (
          <section>
            <h2>نتیجه‌های تلاش‌های قبلی</h2>
            {results
              .filter((row) => row.round !== round)
              .map((row) => (
                <p key={row.id}>
                  تلاش {row.round} · {checks[row.item]} ·{" "}
                  {row.outcome === "pass" ? "قبول" : "رد"}
                </p>
              ))}
          </section>
        )}
      </section>
      {preview && record?.labelAt && (
        <BarcodeLabel
          title="برچسب جعبه"
          code={unit.numbers[0]}
          src={"/api/v1" + path + "/label/1"}
          additional={unit.numbers.slice(1).map((code, index) => ({
            code,
            src: "/api/v1" + path + "/label/" + (index + 2),
          }))}
          packing={{
            kind: "box",
            model: unit.modelName,
            color: unit.colorName,
            footnote: unit.code,
          }}
          onClose={() => setPreview(false)}
        />
      )}
    </div>
  );
}
