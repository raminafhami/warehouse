import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { assemblyDate, assemblyNumber, outcomes } from "../assembly/api.js";
import {
  AssemblyBadge,
  AssemblyScan,
  PhoneSummary,
} from "../assembly/Workbench.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";
import { caseStatus, OpenDefect } from "./DefectActions.jsx";

/** @param {{test:import('../assembly/api.js').Test,prior?:import('../assembly/api.js').Result,retest:boolean,correct:boolean,busy:boolean,save:(action:string,body:object)=>Promise<boolean>}} props */
function TestForm({ test, prior, retest, correct, busy, save }) {
  const [editing, setEditing] = useState(false);
  const [answer, setAnswer] = useState("");
  const [reason, setReason] = useState("");

  /** @param {string} outcome */
  async function submit(outcome) {
    if (!answer || (editing && !reason.trim())) return;
    if (
      await save(editing ? "correct" : "test", {
        testId: test.id,
        answer,
        outcome,
        ...(editing ? { replacesId: prior?.id, reason } : {}),
      })
    ) {
      setEditing(false);
      setAnswer("");
      setReason("");
    }
  }

  return (
    <div className="assembly-test">
      <div>
        <strong>{test.name}</strong>
        <div className="assembly-muted">
          {prior ? (
            <>
              <span className={"assembly-badge " + prior.outcome}>
                {outcomes[prior.outcome]}
              </span>{" "}
              · {prior.answer} · تلاش {assemblyNumber(prior.attempt)}، نسخه{" "}
              {assemblyNumber(prior.revision)}
            </>
          ) : (
            "در انتظار ثبت نتیجه"
          )}
        </div>
      </div>
      <div className="assembly-test-actions">
        {prior && correct && (
          <button
            type="button"
            className="assembly-button small"
            disabled={busy}
            onClick={() => {
              setEditing(!editing);
              setAnswer(editing ? "" : prior.answer);
              setReason("");
            }}
          >
            {editing ? "لغو اصلاح" : "اصلاح نتیجه"}
          </button>
        )}
        {(editing || retest) && (
          <>
            <label>
              <span className="assembly-visually-hidden">
                پاسخ آزمون {test.name}
              </span>
              <select
                value={answer}
                disabled={busy}
                onChange={(event) => setAnswer(event.target.value)}
              >
                <option value="">انتخاب پاسخ</option>
                {test.results.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            {editing && (
              <label>
                <span className="assembly-visually-hidden">علت اصلاح</span>
                <input
                  placeholder="علت اصلاح"
                  disabled={busy}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                />
              </label>
            )}
            {Object.entries(outcomes).map(([outcome, label]) => (
              <button
                key={outcome}
                className={"assembly-button small " + outcome}
                type="button"
                disabled={busy || !answer || (editing && !reason.trim())}
                onClick={() => void submit(outcome)}
              >
                {editing ? "اصلاح به " + label : label}
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

/** @param {{selectedId?:string,onUpdated?:()=>void,canTrace?:boolean}} props */
export function StationVisitPage({ selectedId, onUpdated, canTrace }) {
  const { id: routeId } = useParams();
  const id = selectedId ?? routeId;
  const [revision, reload] = useState(0);
  const record = useResource(
    "/assembly/visits/" + id,
    /** @type {import('../assembly/api.js').VisitDetail|null} */ (null),
    revision,
  );
  const [checks, setChecks] = useState(
    /** @type {Record<number,boolean>} */ ({}),
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const command = useCommand();
  const data = record.data;

  /** @param {string} action @param {object} body */
  async function save(action, body) {
    if (!data || busy || record.loading) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      /** @type {{nextStation?:string|null}} */
      const result = await command("/assembly/visits/" + id + "/" + action, {
        version: data.visit.version,
        ...body,
      });
      if (action === "transfer")
        setNotice(
          result.nextStation
            ? "گوشی به صف ایستگاه «" + result.nextStation + "» منتقل شد."
            : "گوشی در انتظار کنترل کیفیت نهایی است.",
        );
      reload((value) => value + 1);
      onUpdated?.();
      return true;
    } catch (issue) {
      setError(errorMessage(issue));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return (
      <p
        className="panel assembly-empty"
        role={record.error ? "alert" : "status"}
      >
        {record.error || "در حال دریافت اطلاعات ایستگاه…"}
      </p>
    );

  const { visit, settings, access } = data;
  const installing = visit.status === "installing";
  const testing = visit.status === "testing";
  const locked = busy || record.loading;
  const failedChecks = settings.requirements.some(
    (_, index) => checks[index] === false,
  );
  const confirmedChecks = settings.requirements.filter(
    (_, index) => checks[index] === true,
  ).length;
  const allChecks = confirmedChecks === settings.requirements.length;
  const uninstalled =
    data.parts.some((part) => part.state !== "installed") ||
    data.needs.some(
      (need) =>
        !data.parts.some(
          (part) => part.skuId === need.skuId && part.state === "installed",
        ),
    );
  const attempt = data.results[0]?.attempt ?? 1;
  const pendingTests = settings.tests.some(
    (test) =>
      data.results.find((result) => result.testId === test.id)?.outcome !==
      "pass",
  );
  const openDefect = data.defects.some(
    ({ status }) => status !== "resolved" && status !== "retest_failed",
  );
  return (
    <div className="assembly-work">
      {!selectedId && (
        <header className="page-header">
          <h1>{visit.stationName}</h1>
          <div className="toolbar">
            <Link className="assembly-button small" to="/assembly">
              خط مونتاژ
            </Link>
            <button
              className="assembly-button small"
              onClick={() => reload((value) => value + 1)}
            >
              به‌روزرسانی
            </button>
          </div>
        </header>
      )}
      <PhoneSummary
        imei={visit.imei}
        unitCode={visit.unitCode}
        modelName={visit.modelName}
        station={[...new Set([visit.stationCode, visit.stationName])].join(" ")}
        status={visit.status}
        attempt={attempt}
        maxRetests={settings.maxRetests}
        total={data.routeLength}
        completed={visit.index + (visit.status === "transferred" ? 1 : 0)}
        canTrace={canTrace}
      />
      {(error || record.error) && (
        <p className="assembly-alert" role="alert">
          {error || record.error}
        </p>
      )}
      {notice && (
        <p className="assembly-notice" role="status">
          {notice}
        </p>
      )}
      {installing && (
        <section className="panel assembly-card">
          <header>
            <h2>
              عملیات مونتاژ{settings.operation ? "؛ " + settings.operation : ""}
            </h2>
          </header>
          <div className="assembly-card-body">
            {!data.needs.length ? (
              <p className="assembly-muted">این مرحله قطعه جدید ندارد.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>قطعه</th>
                      <th>بارکد مورد انتظار</th>
                      <th>وضعیت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.needs.flatMap((need) => {
                      const parts = data.parts.filter(
                        (part) => part.skuId === need.skuId,
                      );
                      const name = need.skuName ?? need.skuCode;
                      if (!parts.length)
                        return [
                          <tr key={need.skuId}>
                            <td>
                              <strong>{name}</strong>
                            </td>
                            <td>—</td>
                            <td>قطعه در سبد یافت نشد</td>
                          </tr>,
                        ];
                      return parts.map((part) => (
                        <tr key={part.id}>
                          <td>
                            <strong>{name}</strong>
                            {parts.length > 1 ? " × " + part.quantity : ""}
                          </td>
                          <td>
                            <bdi>{part.code}</bdi>
                          </td>
                          <td>
                            <span
                              className={
                                "assembly-badge " +
                                (part.state === "installed"
                                  ? "pass"
                                  : "neutral")
                              }
                            >
                              {part.state === "installed"
                                ? "نصب و تطبیق شد"
                                : "در انتظار اسکن"}
                            </span>
                          </td>
                        </tr>
                      ));
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {data.parts.some((part) => part.state === "allocated") &&
              access.install && (
                <AssemblyScan
                  label="نصب"
                  placeholder="اسکن بارکد قطعه"
                  autoFocus
                  disabled={locked}
                  onScan={(code) => save("install", { code })}
                />
              )}
            {settings.requirements.length > 0 && (
              <section className="assembly-subsection">
                <div className="assembly-between">
                  <h3>پرسش‌های کیفی و سلامت قطعه</h3>
                  <span
                    className={
                      "assembly-badge " + (allChecks ? "pass" : "installing")
                    }
                  >
                    {assemblyNumber(confirmedChecks)} از{" "}
                    {assemblyNumber(settings.requirements.length)} تأیید
                  </span>
                </div>
                {settings.requirements.map((item, index) => (
                  <div
                    className={
                      "assembly-question " +
                      (checks[index] === true
                        ? "yes"
                        : checks[index] === false
                          ? "no"
                          : "")
                    }
                    key={index}
                  >
                    <span>{item}</span>
                    <div
                      className="assembly-actions"
                      role="group"
                      aria-label={item}
                    >
                      {[
                        [true, "بله"],
                        [false, "خیر"],
                      ].map(([value, label]) => (
                        <button
                          key={String(value)}
                          type="button"
                          className="assembly-button small"
                          disabled={locked || !access.complete}
                          aria-pressed={checks[index] === value}
                          onClick={() =>
                            setChecks((previous) => ({
                              ...previous,
                              [index]: value === true,
                            }))
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {failedChecks && (
                  <p role="status" className="assembly-alert">
                    پیش از ثبت تکمیل، ایراد را رفع و همهٔ پرسش‌ها را تأیید کنید.
                  </p>
                )}
              </section>
            )}
            {access.complete && (
              <div className="assembly-subsection">
                <p className="assembly-muted">
                  {uninstalled
                    ? "برای تکمیل مونتاژ، ابتدا همه قطعات این مرحله را نصب کنید."
                    : allChecks
                      ? "شناسه گوشی را دوباره اسکن کنید تا تکمیل مونتاژ ثبت شود."
                      : "پس از تأیید همه پرسش‌های کیفی، شناسه گوشی را اسکن کنید."}
                </p>
                <AssemblyScan
                  label="ثبت تکمیل مونتاژ"
                  placeholder="اسکن مجدد IMEI"
                  disabled={locked || !allChecks || uninstalled}
                  onScan={(code) =>
                    save("complete", {
                      code,
                      checklist: settings.requirements.map(
                        (_, index) => checks[index] === true,
                      ),
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}
      {!installing && (
        <section className="panel assembly-card">
          <header>
            <h2>تست‌های مرحله؛ {visit.stationName}</h2>
            <span className="assembly-badge neutral">
              تلاش {assemblyNumber(attempt)}
            </span>
          </header>
          <div className="assembly-card-body">
            {!settings.tests.length && (
              <p className="assembly-muted">
                برای این ایستگاه تستی تعریف نشده است.
              </p>
            )}
            {settings.tests.map((test) => {
              const prior = data.results.find((row) => row.testId === test.id);
              const defect = data.defects.find((row) => row.testId === test.id);
              const mayOpen =
                !defect ||
                defect.status === "resolved" ||
                defect.status === "retest_failed";
              return (
                <div className="assembly-test-group" key={test.id}>
                  <TestForm
                    test={test}
                    prior={prior}
                    busy={locked}
                    retest={
                      testing &&
                      access.test &&
                      (defect?.status === "retest" ||
                        ((!defect || defect.status === "resolved") &&
                          (!prior ||
                            (prior.outcome !== "pass" &&
                              prior.attempt <= settings.maxRetests))))
                    }
                    correct={
                      testing &&
                      access.correct &&
                      (!defect || defect.status === "resolved")
                    }
                    save={save}
                  />
                  {defect && (
                    <Link
                      className="assembly-case-link"
                      to={"/defects/cases/" + defect.id}
                    >
                      پروندهٔ خرابی · {caseStatus[defect.status]}
                    </Link>
                  )}
                  {testing &&
                    mayOpen &&
                    prior &&
                    ((prior.outcome === "fail" && data.canOpenDefect) ||
                      (prior.outcome === "review" && access.test)) && (
                      <div className="assembly-issue-box">
                        <strong>
                          {prior.outcome === "review"
                            ? "ارجاع به مسئول فنی"
                            : "ثبت عیب قطعه"}
                        </strong>
                        <OpenDefect
                          visitId={visit.id}
                          result={prior}
                          disabled={locked}
                          parts={data.parts.filter(
                            (part) => part.state === "installed",
                          )}
                        />
                      </div>
                    )}
                </div>
              );
            })}
            {testing && access.transfer && (
              <div className="assembly-subsection assembly-between">
                <span className="assembly-muted">
                  {openDefect
                    ? "پرونده‌های باز ایستگاه را تعیین تکلیف کنید."
                    : pendingTests
                      ? "همه تست‌های اجباری باید قبول شوند."
                      : ""}
                </span>
                <button
                  className="assembly-button primary"
                  disabled={locked || pendingTests || openDefect}
                  onClick={() => void save("transfer", {})}
                >
                  تأیید مرحله و انتقال به ایستگاه بعد
                </button>
              </div>
            )}
            {testing && !access.transfer && !pendingTests && (
              <p className="assembly-muted">
                انتقال با تأیید کاربر مجاز انجام می‌شود.
              </p>
            )}
          </div>
        </section>
      )}
      <section className="panel assembly-card">
        <header>
          <h2>تاریخچه مراحل این گوشی</h2>
        </header>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ایستگاه</th>
                <th>ورود</th>
                <th>خروج</th>
                <th>اپراتور</th>
                <th>نتیجه</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((row) => (
                <tr key={row.id}>
                  <td>
                    <bdi>{row.stationCode}</bdi> {row.stationName}
                  </td>
                  <td>{assemblyDate(row.entryAt)}</td>
                  <td>{assemblyDate(row.exitAt)}</td>
                  <td>{row.enteredName ?? "—"}</td>
                  <td>
                    <span
                      className={
                        "assembly-badge " +
                        (row.status === "transferred" ? "pass" : "installing")
                      }
                    >
                      {row.status === "transferred" ? "تأیید" : "جاری"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {data.results.length > 0 && (
        <section className="panel assembly-card">
          <header>
            <h2>سوابق تست‌های این گوشی در ایستگاه</h2>
          </header>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>تست</th>
                  <th>نتیجه</th>
                  <th>تلاش / نسخه</th>
                  <th>زمان</th>
                  <th>علت اصلاح</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((row) => (
                  <tr key={row.id}>
                    <td>{row.testName}</td>
                    <td>
                      {outcomes[row.outcome]} · {row.answer}
                    </td>
                    <td>
                      {assemblyNumber(row.attempt)} /{" "}
                      {assemblyNumber(row.revision)}
                    </td>
                    <td>{assemblyDate(row.at)}</td>
                    <td>{row.reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
