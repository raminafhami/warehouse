import "../basket/basket-workbench.css";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { basketStatus, partStatus } from "../basket/api.js";
import { PartPicking, RemovePartEditor } from "../basket/PartEditors.jsx";
import { BarcodeLabel } from "../components/BarcodeLabel.jsx";
import { Icon } from "../components/Icon.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";

const empty = /** @type {import("../basket/api.js").Detail|null} */ (null);
/** @typedef {import("../basket/api.js").Part} Part */
/** @typedef {import("../basket/api.js").PartLabel} PartLabel */
/** @typedef {import("../basket/api.js").Need} Need */

/** @param {{selectedId?:string,reportInHeader?:boolean,onUpdated?:()=>void,onHandedOver?:()=>void}} props */
export function BasketDetailPage({
  selectedId,
  reportInHeader,
  onUpdated,
  onHandedOver,
}) {
  const { id: routeId } = useParams();
  const id = selectedId ?? routeId;
  const [params] = useSearchParams();
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imeiCode, setImeiCode] = useState("");
  const [skuId, setSku] = useState("");
  const [selectedSlot, setSlot] = useState("");
  const [removing, setRemoving] = useState(/** @type {Part|null} */ (null));
  const [feedback, setFeedback] = useState(
    /** @type {{ok:boolean,message:string}|null} */ (null),
  );
  const [preview, setPreview] = useState(
    /** @type {"imei"|{title:string,labels:PartLabel[]}|null} */ (null),
  );
  const path = "/basket/" + id;
  const resource = useResource(path, empty, revision);
  const command = useCommand();
  const update = () => {
    refresh((value) => value + 1);
    onUpdated?.();
  };
  const data = resource.data;
  /** @param {string} endpoint @param {Record<string,unknown>} [fields] */
  async function act(endpoint, fields = {}) {
    if (!data) return false;
    setBusy(true);
    setError("");
    setFeedback(null);
    try {
      /** @type {{labels?:PartLabel[],part?:Part,remaining?:string}} */
      const result = await command(path + endpoint, {
        version: data.basket.version,
        ...fields,
      });
      if (endpoint === "/imei/print") setPreview("imei");
      if (endpoint === "/imei/scan") {
        setImeiCode("");
        setFeedback({
          ok: true,
          message: "IMEI تأیید شد؛ پرونده تولید ایجاد شد.",
        });
      }
      if (result.labels?.length) {
        setPreview({
          title: fields.skuId
            ? "برچسب قطعه · " + result.labels[0].skuCode
            : "چاپ برچسب همه قطعات",
          labels: result.labels,
        });
      }
      if (endpoint === "/parts/scan" && result.part) {
        const name =
          data.basket.needs.find((need) => need.skuId === result.part?.skuId)
            ?.skuName ?? result.part.skuCode;
        const remaining = Number(result.remaining ?? "0").toLocaleString(
          "fa-IR",
          { maximumFractionDigits: 6 },
        );
        setFeedback({
          ok: true,
          message:
            "ثبت شد. " +
            name +
            " به IMEI متصل و در سبد قرار گرفت. باقی‌مانده کارتن " +
            result.part.cartonCode +
            "، " +
            remaining,
        });
        setSku("");
        setSlot("");
      }
      if (endpoint === "/ready")
        setFeedback({
          ok: true,
          message: "تکمیل سبد تأیید شد. وضعیت سبد آماده تحویل است.",
        });
      update();
      if (endpoint === "/handover") onHandedOver?.();
      return true;
    } catch (cause) {
      if (endpoint === "/parts/scan" || endpoint === "/imei/scan") {
        setFeedback({ ok: false, message: errorMessage(cause) });
      } else {
        setError(errorMessage(cause));
      }
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function print() {
    if (!data) return;
    setError("");
    try {
      await request(path + "/export");
      openReportPrintPreview({
        title: "برگه سبد " + data.basket.code,
        context: [
          data.basket.modelName + " · " + data.basket.colorName,
          data.basket.lineName,
          data.unit.numbers.join(" · "),
        ],
        headers: ["قطعه", "شناسه اختصاصی", "کارتن مبدأ", "وضعیت"],
        rows: data.basket.needs.flatMap((need) => {
          const parts = data.parts.filter(
            (part) =>
              part.skuId === need.skuId &&
              !["void", "returned"].includes(part.state),
          );
          const drafts = data.drafts.filter(
            (part) => part.skuId === need.skuId,
          );
          const name = need.skuName ?? need.skuCode;
          return parts.length || drafts.length
            ? [
                ...parts.map((part) => [
                  name,
                  part.code,
                  part.cartonCode,
                  part.state === "printed"
                    ? "برداشت نشده"
                    : partStatus[part.state],
                ]),
                ...drafts.map((part) => [name, part.code, "—", "برداشت نشده"]),
              ]
            : [[name, "—", "—", "برداشت نشده"]];
        }),
      });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  const incoming = params.get("mode") === "incoming";
  const back = !selectedId && (
    <Link to={incoming ? "/basket?mode=incoming" : "/basket"}>
      {incoming ? "سبدهای مونتاژ" : "فهرست سبدها"}
    </Link>
  );
  if (!data)
    return (
      <>
        <header className="page-header">
          <h1>سبد تولید</h1>
          {back}
        </header>
        {resource.error ? (
          <p role="alert">{resource.error}</p>
        ) : (
          <p role="status">در حال دریافت…</p>
        )}
      </>
    );
  const { basket, unit, parts, drafts, coverage, access } = data;
  const preparing = basket.status === "preparing";
  const canConfirm =
    basket.status !== "cancelled" &&
    unit.state === "allocated" &&
    !unit.imeiError;
  const locked = busy || resource.loading;
  const complete = (/** @type {Need} */ need) =>
    Number(coverage[need.skuId]?.allocated ?? "0") >= Number(need.quantity);
  const total = basket.needs.reduce(
    (sum, need) => sum + (need.discrete ? Number(need.quantity) : 1),
    0,
  );
  const completed = basket.needs.reduce(
    (sum, need) =>
      sum +
      (need.discrete
        ? Number(coverage[need.skuId]?.allocated ?? "0")
        : Number(complete(need))),
    0,
  );
  const current =
    basket.needs.find((need) => need.skuId === skuId && !complete(need)) ??
    basket.needs.find((need) => !complete(need));
  const currentSku = current?.skuId;
  const bound = parts.find(
    (part) => part.skuId === currentSku && part.state === "printed",
  );
  const currentDrafts = drafts.filter((label) => label.skuId === currentSku);
  const currentLabel =
    currentDrafts.find((label) => label.id === selectedSlot) ??
    bound ??
    currentDrafts[0];
  const slotRows = basket.needs.flatMap((need) => {
    const assigned = parts.filter(
      (part) =>
        part.skuId === need.skuId && !["returned", "void"].includes(part.state),
    );
    const planned = drafts.filter((label) => label.skuId === need.skuId);
    if (!need.discrete) {
      return [
        {
          key: need.skuId,
          need,
          labels: [...assigned, ...planned],
          sources: assigned,
          picked: complete(need),
          selectable: !complete(need),
        },
      ];
    }
    const outstanding = Math.max(
      0,
      Math.min(
        2000,
        Number(need.quantity) -
          [...assigned, ...planned].reduce(
            (sum, part) => sum + Number(part.quantity),
            0,
          ),
      ),
    );
    return [
      ...assigned.map((label) => ({
        key: label.id,
        need,
        labels: [label],
        sources: label.state === "printed" ? [] : [label],
        picked: label.state !== "printed",
        selectable: label.state === "printed",
      })),
      ...planned.map((label) => ({
        key: label.id,
        need,
        labels: [label],
        sources: [],
        picked: false,
        selectable: true,
      })),
      ...Array.from({ length: outstanding }, (_, index) => ({
        key: need.skuId + ":" + index,
        need,
        labels: [],
        sources: [],
        picked: false,
        selectable: true,
      })),
    ];
  });
  const currentRow =
    slotRows.find((row) => row.key === currentLabel?.id) ??
    slotRows.find((row) => row.need.skuId === currentSku && row.selectable);
  const currentIndex = currentRow ? slotRows.indexOf(currentRow) : 0;
  const labelSrc = "/api/v1" + path + "/labels/";
  const feedbackPanel = feedback && (
    <div
      className={
        "basket-scan-result" + (feedback.ok ? " success" : " basket-alert")
      }
      role={feedback.ok ? "status" : "alert"}
    >
      <strong>{feedback.ok ? "اسکن موفق" : "عملیات متوقف شد"}</strong>
      <span>{feedback.message}</span>
    </div>
  );
  return (
    <div className="basket-workbench basket-detail-scope">
      {access.pdf && reportInHeader && (
        <form
          hidden
          id={"basket-report-" + id}
          onSubmit={(event) => {
            event.preventDefault();
            if (!locked) void print();
          }}
        />
      )}
      {!reportInHeader && (
        <header className="page-header">
          <h1>
            سبد <bdi>{basket.code}</bdi>
          </h1>
          <div className="toolbar">
            {back}
            {access.pdf && (
              <button disabled={locked} onClick={() => void print()}>
                PDF
              </button>
            )}
          </div>
        </header>
      )}
      {(error || resource.error) && (
        <p className="basket-alert" role="alert">
          {error || resource.error}
        </p>
      )}
      <section className="panel basket-work-summary">
        <dl className="basket-summary-fields">
          {[unit.numbers[0], unit.numbers[1]].map((number, index) => (
            <div key={index}>
              <dt>IMEI{index + 1}</dt>
              <dd>
                <bdi>{number ?? "—"}</bdi>
              </dd>
            </div>
          ))}
          <div>
            <dt>مدل</dt>
            <dd>
              {basket.modelName} · {basket.colorName} · BOM v
              {basket.bomRevision.toLocaleString("fa")}
            </dd>
          </div>
          <div>
            <dt>شناسه سبد</dt>
            <dd>
              <bdi>{basket.code}</bdi>
            </dd>
          </div>
          <div>
            <dt>شناسه داخلی گوشی</dt>
            <dd>
              <bdi>{basket.unitCode}</bdi>
            </dd>
          </div>
          <div>
            <dt>دستور تولید</dt>
            <dd>
              <bdi>{basket.orderCode}</bdi>
            </dd>
          </div>
          <div>
            <dt>خط تولید</dt>
            <dd>{basket.lineName}</dd>
          </div>
        </dl>
        {basket.handedAt && (
          <p>
            تحویل به مونتاژ {new Date(basket.handedAt).toLocaleString("fa-IR")}
          </p>
        )}
        {basket.receivedAt && (
          <p>
            دریافت در مونتاژ{" "}
            {new Date(basket.receivedAt).toLocaleString("fa-IR")}
          </p>
        )}
        <div className="basket-progress">
          <div>
            <span className={"basket-badge " + basket.status}>
              {basketStatus[basket.status]}
            </span>
            <b>
              {completed.toLocaleString("fa-IR")} از{" "}
              {total.toLocaleString("fa-IR")} قطعه
            </b>
          </div>
          <progress
            className={
              total > 0 && completed === total ? "complete" : undefined
            }
            aria-label="تکمیل اقلام سبد"
            value={completed}
            max={Math.max(1, total)}
          />
        </div>
      </section>
      {(!unit.confirmed || unit.imeiError) && (
        <section className="panel basket-imei-step">
          <header className="panel-heading">
            <h2>گام ۱: چاپ برچسب IMEI و تأیید با اسکن</h2>
          </header>
          <div className="basket-step-body basket-imei-layout">
            <div className="basket-imei-controls">
              <div className="basket-imei-checks">
                {[
                  ["format", "فرمت ۱۵ رقمی"],
                  ["checksum", "رقم کنترلی Luhn"],
                  ["listed", "در فهرست مجاز"],
                  ["unused", "قبلاً استفاده نشده"],
                ].map(([key, label]) => {
                  const value =
                    unit.checks[/** @type {keyof typeof unit.checks} */ (key)];
                  return (
                    <span
                      key={key}
                      className={
                        "basket-badge " + (value ? "received" : "cancelled")
                      }
                      aria-label={label + (value ? "، معتبر" : "، نامعتبر")}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
              {unit.imeiError && <p role="alert">{unit.imeiError}</p>}
              {canConfirm && access.create && (
                <div className="basket-part-form">
                  <label>۱. برچسب IMEI را چاپ کنید و روی سبد بچسبانید</label>
                  <button
                    className={"basket-button" + (unit.printed ? "" : " dark")}
                    disabled={locked}
                    onClick={() =>
                      unit.printed
                        ? setPreview("imei")
                        : void act("/imei/print")
                    }
                  >
                    <Icon name="printer" />
                    {unit.printed ? "چاپ مجدد برچسب IMEI" : "چاپ برچسب IMEI"}
                  </button>
                </div>
              )}
              {canConfirm && access.scan && (
                <form
                  className="basket-part-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (unit.printed && !locked)
                      void act("/imei/scan", { code: imeiCode });
                  }}
                >
                  <label htmlFor="basket-scan-imei">
                    ۲. برچسب چسبانده‌شده را با اسکنر بخوانید
                  </label>
                  <div className="basket-scan">
                    <Icon name="scan" />
                    <input
                      key={String(unit.printed)}
                      id="basket-scan-imei"
                      name="imeiCode"
                      placeholder="برچسب IMEI را اسکن کنید"
                      aria-label="اسکن IMEI"
                      dir="ltr"
                      required
                      maxLength={40}
                      disabled={!unit.printed}
                      autoFocus={unit.printed}
                      value={imeiCode}
                      onChange={(event) => setImeiCode(event.target.value)}
                    />
                    <button
                      className="basket-button primary"
                      disabled={!unit.printed || locked}
                    >
                      تأیید اسکن IMEI
                    </button>
                  </div>
                  {access.demo && unit.printed && (
                    <div className="basket-scan-examples">
                      <button
                        type="button"
                        onClick={() => setImeiCode(unit.numbers[0])}
                      >
                        IMEI صحیح
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setImeiCode(
                            unit.numbers[0] === "356938035643809"
                              ? "490154203237518"
                              : "356938035643809",
                          )
                        }
                      >
                        IMEI اشتباه
                      </button>
                    </div>
                  )}
                </form>
              )}
              {!unit.confirmed && feedbackPanel}
            </div>
            {canConfirm && unit.numbers[0] && (
              <div className="basket-imei-preview">
                <div className="basket-progress-row">
                  <b>{basket.modelName}</b>
                  <span>{basket.colorName}</span>
                </div>
                <img
                  src={labelSrc + "imei/1?preview=1&pair=" + unit.labelVersion}
                  alt={"بارکد " + unit.numbers[0]}
                />
                <bdi>{unit.numbers[0]}</bdi>
                <small>
                  سبد <bdi>{basket.code}</bdi> · برچسب ۵۰×۳۰ میلی‌متر
                </small>
              </div>
            )}
          </div>
        </section>
      )}
      {unit.confirmed && (
        <div className="basket-work-layout confirmed">
          <section className="panel">
            <header className="panel-heading">
              <div>
                <h2>قطعات مورد نیاز سبد</h2>
                <p>
                  شناسه هر قطعه: IMEI + کد نوع + شماره یکتا · قطعات هم‌نوع شناسه
                  مستقل دارند
                </p>
              </div>
              {unit.confirmed && access.create && (
                <button
                  className="basket-button small"
                  disabled={
                    locked ||
                    !preparing ||
                    !basket.needs.length ||
                    completed === total
                  }
                  onClick={() => void act("/parts/print")}
                >
                  <Icon name="printer" />
                  چاپ برچسب همه قطعات
                </button>
              )}
            </header>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "#",
                      "قطعه",
                      "قطعه BOM",
                      "شناسه اختصاصی",
                      "برچسب",
                      "کارتن مبدأ",
                      "وضعیت",
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {slotRows.map((row, index) => {
                    const active = preparing && row.key === currentRow?.key;
                    const selectable =
                      preparing &&
                      row.selectable &&
                      (access.create || access.scan);
                    const select = () => {
                      setSku(row.need.skuId);
                      setSlot(row.labels[0]?.id ?? "");
                      setFeedback(null);
                    };
                    return (
                      <tr
                        key={row.key}
                        className={active ? "basket-current-need" : undefined}
                        onClick={selectable ? select : undefined}
                      >
                        <td>{(index + 1).toLocaleString("fa-IR")}</td>
                        <td>
                          {selectable ? (
                            <button
                              className="basket-need-link"
                              onClick={(event) => {
                                event.stopPropagation();
                                select();
                              }}
                            >
                              {row.need.skuName ?? row.need.skuCode}
                            </button>
                          ) : (
                            <strong>
                              {row.need.skuName ?? row.need.skuCode}
                            </strong>
                          )}
                        </td>
                        <td>
                          <bdi>{row.need.skuCode}</bdi>
                        </td>
                        <td>
                          {row.labels.length
                            ? row.labels.map((label) => (
                                <div key={label.id}>
                                  <bdi>{label.code}</bdi>
                                </div>
                              ))
                            : "—"}
                        </td>
                        <td>
                          <span
                            className={
                              "basket-badge " +
                              (row.labels.some(
                                (label) =>
                                  !("printed" in label) || label.printed,
                              )
                                ? "ready"
                                : "")
                            }
                          >
                            {row.labels.some(
                              (label) => !("printed" in label) || label.printed,
                            )
                              ? "چاپ شد"
                              : "چاپ نشده"}
                          </span>
                        </td>
                        <td>
                          {row.sources.length
                            ? row.sources.map((part) => (
                                <div key={part.id}>
                                  <bdi>{part.cartonCode}</bdi>
                                </div>
                              ))
                            : "—"}
                        </td>
                        <td>
                          <span
                            className={
                              "basket-badge " +
                              (row.picked
                                ? "received"
                                : active
                                  ? "preparing"
                                  : "")
                            }
                          >
                            {row.picked
                              ? "در سبد"
                              : active
                                ? "در حال برداشت"
                                : "برداشت نشده"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          {unit.confirmed && (
            <div className="basket-side">
              {preparing && current && (access.create || access.scan) && (
                <aside className="panel basket-next">
                  <div className="basket-step-body">
                    <div className="basket-progress-row">
                      <span>قطعه بعدی</span>
                      <span className="basket-badge preparing">
                        {(currentIndex + 1).toLocaleString("fa-IR")} از{" "}
                        {total.toLocaleString("fa-IR")}
                      </span>
                    </div>
                    <h2>{current.skuName ?? current.skuCode}</h2>
                    <p>
                      <bdi>{current.skuCode}</bdi>
                      {current.specification
                        ? " · " + current.specification
                        : ""}
                    </p>
                    <PartPicking
                      key={current.skuId + ":" + (currentLabel?.id ?? "")}
                      basket={basket}
                      need={current}
                      label={currentLabel}
                      bound={bound?.id === currentLabel?.id ? bound : undefined}
                      previous={parts.find(
                        (part) => part.state === "allocated",
                      )}
                      locked={locked}
                      access={access}
                      onPrint={() =>
                        void act("/parts/print", {
                          skuId: current.skuId,
                          labelId: currentLabel?.id,
                        })
                      }
                      onScan={(code, custodyId) =>
                        act("/parts/scan", {
                          skuId: current.skuId,
                          code,
                          custodyId,
                          labelId: currentLabel?.id,
                        })
                      }
                    />
                  </div>
                </aside>
              )}
              {feedbackPanel}
              <aside className="panel basket-completion">
                <header className="panel-heading">
                  <h2>کنترل تکمیل سبد</h2>
                </header>
                <div className="basket-step-body">
                  <div className="basket-progress-row">
                    <span>قطعات ثبت‌شده در سبد</span>
                    <b>
                      {completed.toLocaleString("fa-IR")} از{" "}
                      {total.toLocaleString("fa-IR")}
                    </b>
                  </div>
                  {access.approve && (
                    <button
                      className="basket-button primary"
                      disabled={
                        locked ||
                        !preparing ||
                        !basket.needs.length ||
                        completed !== total
                      }
                      onClick={() => void act("/ready")}
                    >
                      تأیید تکمیل سبد
                    </button>
                  )}
                  {access.transfer && (
                    <button
                      className="basket-button success"
                      disabled={locked || basket.status !== "ready"}
                      onClick={() => void act("/handover")}
                    >
                      تحویل سبد به مونتاژ
                    </button>
                  )}
                  {basket.status === "handed_over" && access.receive && (
                    <button
                      className="basket-button primary"
                      disabled={locked}
                      onClick={() => void act("/receive")}
                    >
                      تأیید دریافت در مونتاژ
                    </button>
                  )}
                </div>
              </aside>
            </div>
          )}
        </div>
      )}
      {parts.length > 0 && access.edit && preparing && (
        <details className="panel basket-history-parts">
          <summary>برچسب‌ها و منشأ قطعات</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>برچسب</th>
                  <th>قطعه</th>
                  <th>کارتن مبدأ</th>
                  <th>مقدار</th>
                  <th>وضعیت</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {parts.map((part) => (
                  <tr key={part.id}>
                    <td dir="ltr">{part.code}</td>
                    <td dir="ltr">{part.skuCode}</td>
                    <td dir="ltr">{part.cartonCode}</td>
                    <td>{part.quantity}</td>
                    <td>
                      {partStatus[part.state]}
                      {part.reason && <div>{part.reason}</div>}
                    </td>
                    <td>
                      {(part.state === "allocated" ||
                        part.state === "printed") && (
                        <div className="toolbar">
                          {access.create && (
                            <button
                              disabled={locked}
                              onClick={() =>
                                setPreview({
                                  title: "برچسب قطعه · " + part.skuCode,
                                  labels: [part],
                                })
                              }
                            >
                              چاپ مجدد برچسب
                            </button>
                          )}
                          {preparing && access.edit && (
                            <button
                              disabled={locked}
                              onClick={() => setRemoving(part)}
                            >
                              {part.state === "printed"
                                ? "ابطال برچسب"
                                : "برگشت به خط"}
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {removing && (
        <RemovePartEditor
          basket={basket}
          part={removing}
          close={() => setRemoving(null)}
          saved={() => {
            setRemoving(null);
            update();
          }}
        />
      )}
      {preview === "imei" && (
        <BarcodeLabel
          title="برچسب IMEI گوشی"
          code={unit.numbers[0]}
          src={labelSrc + "imei/1?pair=" + unit.labelVersion}
          production={{
            height: 30,
            entries: {
              [unit.numbers[0]]: {
                title: basket.modelName,
                subtitle: basket.colorName,
                footer: "سبد " + basket.code,
              },
            },
          }}
          onClose={() => setPreview(null)}
        />
      )}
      {preview && preview !== "imei" && preview.labels.length > 0 && (
        <BarcodeLabel
          title={preview.title}
          code={preview.labels[0].code}
          src={labelSrc + "parts/" + preview.labels[0].id}
          additional={preview.labels.slice(1).map((part) => ({
            code: part.code,
            src: labelSrc + "parts/" + part.id,
          }))}
          production={{
            height: 25,
            entries: Object.fromEntries(
              preview.labels.map((part) => [
                part.code,
                {
                  title:
                    basket.needs.find((need) => need.skuId === part.skuId)
                      ?.skuName ?? part.skuCode,
                  subtitle: part.skuCode,
                  footer: basket.modelName,
                },
              ]),
            ),
          }}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
