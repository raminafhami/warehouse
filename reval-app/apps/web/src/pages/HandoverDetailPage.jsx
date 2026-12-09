import "../handover/handover.css";
import { FormDialog } from "../components/FormDialog.jsx";
import { inventoryNumber } from "../inventory/api.js";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useResource } from "../components/useResource.js";
import {
  deliveryStatus,
  handoverDate,
  handoverTime,
  requestStatus,
  useHandoverCommand,
} from "../handover/api.js";
import { errorMessage, request, RequestError } from "../request/identity.js";

/** @typedef {import("../handover/api.js").Detail} Detail */
/** @typedef {import("../handover/api.js").Delivery} Delivery */
/** @typedef {import("../handover/api.js").Item} Item */
/** @typedef {import("react").FormEvent<HTMLFormElement>} FormEvent */
/** @typedef {(operation:()=>Promise<unknown>,success:string,after?:()=>void)=>Promise<void>} Perform */

/** @param {string[]} quantities */
function sum(quantities) {
  const total = quantities.reduce((value, raw) => {
    const [whole, fraction = ""] = raw.split(".");
    const sign = whole.startsWith("-") ? -1n : 1n;
    return (
      value +
      sign *
        (BigInt(whole.replace("-", "")) * 1000000n +
          BigInt(fraction.padEnd(6, "0")))
    );
  }, 0n);
  return (
    String(total / 1000000n) +
    (total % 1000000n
      ? "." +
        String(total % 1000000n)
          .padStart(6, "0")
          .replace(/0+$/, "")
      : "")
  );
}

/** @param {{profile:import("../request/identity.js").Profile,selectedId?:string,onUpdated?:()=>void}} props */
export function HandoverDetailPage({ profile, selectedId, onUpdated }) {
  const { id } = useParams();
  const [query] = useSearchParams();
  const selectedDelivery = query.get("delivery");
  const base = "/handover/requests/" + (selectedId ?? id);
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [barcode, setBarcode] = useState("");
  const command = useHandoverCommand();
  const resource = useResource(
    base,
    /** @type {Detail|null} */ (null),
    revision,
  );
  const data = resource.data;
  /** @type {Perform} */
  async function perform(operation, success, after) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      after?.();
      setNotice(success);
      setRevision((value) => value + 1);
      onUpdated?.();
    } catch (error) {
      setError(errorMessage(error));
      if (error instanceof RequestError && error.status === 409)
        setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <>
        {!selectedId && <Link to="/handover">بازگشت به درخواست‌ها</Link>}
        {resource.error ? (
          <p role="alert">{resource.error}</p>
        ) : (
          <p role="status">در حال دریافت…</p>
        )}
      </>
    );
  const row = data.request;
  const received =
    row.status === "fulfilled" &&
    data.deliveries.length > 0 &&
    data.deliveries.every((item) => item.status === "received");
  const open = row.status === "open" || row.status === "partial";
  const disabled = busy || resource.loading;

  const cards = [
    ...data.stock,
    ...data.reservations
      .filter(
        (item) =>
          !data.stock.some((stock) => stock.cartonCode === item.cartonCode),
      )
      .map((item) => ({
        id: item.id,
        cartonCode: item.cartonCode,
        skuCode:
          row.needs.find((need) => need.skuId === item.skuId)?.skuCode ?? "",
        available: item.quantity,
        locationCode: undefined,
      })),
  ];
  /** @param {string} code */
  function reserveBarcode(code) {
    if (!code.trim() || disabled) return;
    void perform(
      () =>
        command(base + "/reservations", {
          version: row.version,
          cartonCode: code,
        }),
      "کارتن برای درخواست رزرو شد.",
      () => setBarcode(""),
    );
  }
  /** @param {string} id */
  function releaseReservation(id) {
    void perform(
      () =>
        command(base + "/reservations/" + id + "/release", {
          version: row.version,
        }),
      "رزرو آزاد شد.",
    );
  }
  /** @param {FormEvent} event */
  function issue(event) {
    event.preventDefault();
    if (disabled || !data?.reservations.length) return;
    void perform(
      () =>
        command(base + "/deliveries", {
          version: row.version,
          reservationIds: data.reservations.map((item) => item.id),
        }),
      "حواله صادر و موجودی به در راه منتقل شد.",
    );
  }
  /** @param {FormEvent} event */
  function cancel(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void perform(
      () =>
        command(base + "/cancel", {
          version: row.version,
          reason: form.get("cancelReason"),
        }),
      "ماندهٔ درخواست لغو و رزروهای باز آزاد شدند.",
    );
  }
  return (
    <div className="handover-detail handover-stack">
      {!selectedDelivery && (
        <section className="panel handover-request">
          <header className="panel-heading">
            <div>
              {!selectedId && <Link to="/handover">درخواست‌ها</Link>}
              <div className="handover-title-row">
                <bdi>{row.code}</bdi>
                <span
                  className={
                    "handover-badge dotted " +
                    (received ? "received" : row.status)
                  }
                >
                  {received ? "دریافت‌شده" : requestStatus[row.status]}
                </span>
              </div>
              <p className="handover-meta">
                {inventoryNumber(row.count)} گوشی {row.modelName} ·{" "}
                {row.lineName}
                {row.requesterName ? " · " + row.requesterName : ""} ·{" "}
                {handoverDate(row.at)}
              </p>
            </div>
          </header>
          {row.cancellationReason && (
            <p className="panel-pad">علت لغو مانده {row.cancellationReason}</p>
          )}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>قطعه</th>
                  <th>مورد نیاز</th>
                  <th>کارتن‌های انتخاب‌شده</th>
                  <th>آماده تحویل</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {row.needs.map((item) => {
                  const reservations = data.reservations.filter(
                    (reservation) => reservation.skuId === item.skuId,
                  );
                  const custody = data.custody.filter(
                    (part) => part.skuCode === item.skuCode,
                  );
                  const selectedCodes = [
                    ...new Set([
                      ...reservations.map((part) => part.cartonCode),
                      ...custody.map((part) => part.cartonCode),
                    ]),
                  ];
                  const ready = sum([
                    item.issued,
                    ...reservations.map((part) => part.quantity),
                  ]);
                  const done = Number(ready) >= Number(item.required);
                  return (
                    <tr key={item.skuId}>
                      <td>
                        <bdi>{item.skuCode}</bdi>{" "}
                        <span className="handover-meta">
                          {[item.skuName, item.specification]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </td>
                      <td>{inventoryNumber(item.required)}</td>
                      <td>
                        {selectedCodes.length
                          ? selectedCodes.map((code) => (
                              <bdi key={code} className="handover-code-chip">
                                {code}
                              </bdi>
                            ))
                          : "—"}
                      </td>
                      <td>
                        <strong>{inventoryNumber(ready)}</strong>
                      </td>
                      <td>
                        <span
                          className={
                            "handover-badge " +
                            (done
                              ? "received"
                              : Number(ready) > 0
                                ? "open"
                                : "cancelled")
                          }
                        >
                          {done
                            ? "کامل"
                            : Number(ready) > 0
                              ? "ناقص (" +
                                inventoryNumber(
                                  sum([item.required, "-" + ready]),
                                ) +
                                " کسری)"
                              : "انتخاب نشده"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {(error || resource.error) && (
        <p className="handover-message bad" role="alert">
          {error || resource.error}
        </p>
      )}
      {notice && (
        <p className="handover-message good" role="status">
          {notice}
        </p>
      )}
      {!selectedDelivery && open && data.access.transfer && (
        <section className="panel handover-preparation">
          <header className="panel-heading">
            <h2>آماده‌سازی تحویل: اسکن کارتن‌ها</h2>
          </header>
          <div className="handover-card-body">
            <form
              className="handover-scan"
              onSubmit={(event) => {
                event.preventDefault();
                reserveBarcode(barcode);
              }}
            >
              <input
                name="cartonCode"
                dir="ltr"
                aria-label="بارکد کارتن"
                placeholder="بارکد کارتن را اسکن کنید"
                value={barcode}
                onChange={(event) => setBarcode(event.target.value)}
                required
              />
              <button className="handover-button primary" disabled={disabled}>
                افزودن
              </button>
            </form>
            {cards.length ? (
              <div className="handover-stock">
                {cards.map((item) => {
                  const selected = data.reservations.find(
                    (reservation) => reservation.cartonCode === item.cartonCode,
                  );
                  return (
                    <button
                      type="button"
                      className="handover-stock-card"
                      key={item.id}
                      aria-pressed={Boolean(selected)}
                      disabled={disabled}
                      onClick={() =>
                        selected
                          ? releaseReservation(selected.id)
                          : reserveBarcode(item.cartonCode)
                      }
                    >
                      <span>
                        <bdi>{item.cartonCode}</bdi>
                        {selected && <span aria-label="انتخاب شده">✓</span>}
                      </span>
                      <span>
                        <bdi>{item.skuCode}</bdi> ·{" "}
                        {inventoryNumber(selected?.quantity ?? item.available)}{" "}
                        عدد
                      </span>
                      {item.locationCode && (
                        <small>
                          <bdi>{item.locationCode}</bdi>
                        </small>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="handover-message warn">
                کارتن قابل تحویلی برای این درخواست در انبار نیست.
              </p>
            )}
            <form className="handover-issue" onSubmit={issue}>
              <span>
                {inventoryNumber(data.reservations.length)} کارتن ·{" "}
                {inventoryNumber(
                  sum(data.reservations.map((item) => item.quantity)),
                )}{" "}
                قطعه
              </span>
              <button
                className="handover-button primary"
                disabled={disabled || !data.reservations.length}
              >
                صدور حواله و تحویل به خط
              </button>
            </form>
          </div>
        </section>
      )}
      {!selectedDelivery && open && data.access.cancel && (
        <details className="panel handover-cancel">
          <summary>لغو ماندهٔ درخواست</summary>
          <form className="toolbar" onSubmit={cancel}>
            <label>
              علت لغو
              <input name="cancelReason" maxLength={500} required />
            </label>
            <button disabled={disabled}>لغو و آزادسازی رزروهای باز</button>
          </form>
        </details>
      )}
      {selectedDelivery && (
        <Link to="/handover?tab=deliveries">← بازگشت به فهرست حواله‌ها</Link>
      )}
      {selectedDelivery &&
        !data.deliveries.some((item) => item.id === selectedDelivery) && (
          <p role="alert">حواله در این درخواست پیدا نشد.</p>
        )}
      {data.deliveries
        .filter((item) => !selectedDelivery || selectedDelivery === item.id)
        .map((delivery) => (
          <DeliveryPanel
            key={delivery.id + ":" + delivery.version}
            delivery={delivery}
            items={data.custody.filter(
              (item) => item.deliveryId === delivery.id,
            )}
            data={data}
            printAllowed={profile.permissions.includes("handover:pdf")}
            basketAllowed={profile.permissions.includes("basket:view")}
            disabled={disabled}
            perform={perform}
            command={command}
          />
        ))}
    </div>
  );
}

/** @param {{delivery:Delivery,items:Item[],data:Detail,printAllowed:boolean,basketAllowed:boolean,disabled:boolean,perform:Perform,command:(path:string,body:object)=>Promise<unknown>}} props */
function DeliveryPanel({
  delivery,
  items,
  data,
  printAllowed,
  basketAllowed,
  disabled,
  perform,
  command,
}) {
  const [mode, setMode] = useState("receive");
  const [discrepancy, setDiscrepancy] = useState(false);
  const [discrepancyError, setDiscrepancyError] = useState("");
  const [printError, setPrintError] = useState("");
  const [preparingPrint, setPreparingPrint] = useState(false);
  const transit = items.some((item) => Number(item.transit) > 0);
  const onLine = items.some((item) => Number(item.line) > 0);
  const receiving =
    transit &&
    (data.access.approve || data.access.reject) &&
    delivery.issuerId !== data.access.actorId;
  const returnTransit =
    data.access.transfer && transit && delivery.status !== "issued";
  const returnLine = data.access.transfer && onLine;
  const canAct =
    mode === "receive"
      ? receiving
      : mode === "transit"
        ? returnTransit
        : returnLine;
  const selected = mode === "line" ? "line" : "transit";

  async function printDelivery() {
    setPreparingPrint(true);
    setPrintError("");
    try {
      /** @type {{delivery:Delivery,requestCode:string,origin:string,destination:string,issuer:string,receiver:string,items:Item[]}} */
      const report = await request(
        "/handover/deliveries/" + delivery.id + "/export",
      );
      openReportPrintPreview({
        title: "حواله تحویل به تولید · " + report.delivery.code,
        context: [
          "درخواست " + report.requestCode,
          "مبدأ " + report.origin + " · مقصد " + report.destination,
          "صادرکننده " +
            (report.issuer || "—") +
            " · تأییدکننده " +
            (report.receiver || "—"),
        ],
        headers: ["کارتن", "کد کالا", "صادرشده", "در راه", "کنار خط", "برگشتی"],
        rows: report.items.map((item) => [
          item.cartonCode,
          item.skuCode,
          item.issued,
          item.transit,
          item.line,
          item.returned,
        ]),
      });
    } catch (error) {
      setPrintError(errorMessage(error));
    } finally {
      setPreparingPrint(false);
    }
  }

  /** @param {FormEvent} event */
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quantities = items.flatMap((item) => {
      const quantity = String(form.get("qty-" + item.id) ?? "").trim();
      return quantity && Number(quantity) !== 0
        ? [{ itemId: item.id, quantity }]
        : [];
    });
    const payload = {
      version: delivery.version,
      reason: form.get("reason"),
      items: quantities,
      source: mode === "receive" ? undefined : mode,
    };
    void perform(
      () =>
        command(
          "/handover/deliveries/" +
            delivery.id +
            (mode === "receive" ? "/receipts" : "/returns"),
          payload,
        ),
      mode === "receive" ? "نتیجهٔ دریافت ثبت شد." : "برگشت به انبار ثبت شد.",
    );
  }
  /** @param {{itemId:string,quantity:string}[]} quantities @param {string|undefined} reason */
  function receive(quantities, reason) {
    return perform(
      async () => {
        try {
          await command("/handover/deliveries/" + delivery.id + "/receipts", {
            version: delivery.version,
            reason,
            items: quantities,
          });
        } catch (issue) {
          if (reason) setDiscrepancyError(errorMessage(issue));
          throw issue;
        }
        setDiscrepancy(false);
      },
      reason ? "مغایرت ثبت شد." : "دریافت در خط تولید تأیید شد.",
    );
  }
  /** @param {FormEvent} event */
  function submitDiscrepancy(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const missing = new Set(form.getAll("missingCarton"));
    const pending = items.filter((item) => Number(item.transit) > 0);
    if (!missing.size && data.access.approve) {
      setDiscrepancyError("حداقل یک کارتن را برای ثبت مغایرت انتخاب کنید.");
      return;
    }
    const accepted = pending.filter(
      (item) => data.access.approve && !missing.has(item.id),
    );
    void receive(
      accepted.map((item) => ({ itemId: item.id, quantity: item.transit })),
      String(form.get("reason") ?? "").trim(),
    );
  }
  return (
    <section className="panel handover-delivery">
      <header className="panel-heading">
        <h2 className="handover-title-row">
          حواله تحویل <bdi>{delivery.code}</bdi>
        </h2>
        <div className="toolbar">
          <span className={"handover-badge dotted " + delivery.status}>
            {deliveryStatus[delivery.status]}
          </span>
          {printAllowed && (
            <button
              className="handover-button small"
              disabled={preparingPrint}
              onClick={() => void printDelivery()}
            >
              چاپ
            </button>
          )}
        </div>
      </header>
      <div className="handover-card-body">
        <dl className="handover-delivery-meta">
          <div>
            <dt>مبدأ</dt>
            <dd>{data.request.warehouseName}</dd>
          </div>
          <div>
            <dt>مقصد</dt>
            <dd>{data.request.lineName}</dd>
          </div>
          <div>
            <dt>تحویل‌دهنده</dt>
            <dd>
              {delivery.issuerName ?? "—"} · {handoverTime(delivery.at)}
            </dd>
          </div>
          <div>
            <dt>دریافت‌کننده</dt>
            <dd>
              {delivery.receiverName ?? "—"}
              {delivery.receivedAt
                ? " · " + handoverTime(delivery.receivedAt)
                : ""}
            </dd>
          </div>
        </dl>
        {printError && (
          <p role="alert" className="handover-message bad">
            {printError}
          </p>
        )}
        {delivery.reason && (
          <p className="handover-message warn">{delivery.reason}</p>
        )}
        {transit &&
          (data.access.approve || data.access.reject) &&
          delivery.issuerId === data.access.actorId && (
            <p className="handover-message warn">
              دریافت باید توسط کاربر دیگری در خط تأیید شود.
            </p>
          )}
        <div className="handover-delivery-cartons">
          {items.map((item) => (
            <bdi key={item.id} className="handover-code-chip">
              {item.cartonCode}
            </bdi>
          ))}
        </div>
        {receiving && (
          <div className="toolbar">
            {data.access.approve && (
              <button
                type="button"
                className="handover-button success"
                disabled={disabled}
                onClick={() =>
                  void receive(
                    items
                      .filter((item) => Number(item.transit) > 0)
                      .map((item) => ({
                        itemId: item.id,
                        quantity: item.transit,
                      })),
                    undefined,
                  )
                }
              >
                تأیید دریافت در خط تولید
              </button>
            )}
            {data.access.reject && (
              <button
                type="button"
                className="handover-button warning"
                disabled={disabled}
                onClick={() => {
                  setDiscrepancyError("");
                  setDiscrepancy(true);
                }}
              >
                ثبت مغایرت / تحویل ناقص
              </button>
            )}
          </div>
        )}
        {delivery.status === "received" && (
          <p className="handover-message good">
            کارتن‌ها در اختیار خط تولید است. قطعات در مرحله{" "}
            {basketAllowed ? (
              <Link
                to={
                  "/basket?" +
                  new URLSearchParams({ line: data.request.lineId })
                }
              >
                آماده‌سازی سبد
              </Link>
            ) : (
              "آماده‌سازی سبد"
            )}{" "}
            شناسه می‌گیرند.
          </p>
        )}
        <details className="handover-operations">
          <summary>جزئیات مقادیر و برگشت</summary>
          <form onSubmit={submit}>
            {(receiving || returnTransit || returnLine) && (
              <label>
                عملیات
                <select
                  value={mode}
                  onChange={(event) => setMode(event.target.value)}
                >
                  <option value="receive">
                    {receiving ? "دریافت بر اساس مقدار" : "مشاهدهٔ مانده"}
                  </option>
                  {returnTransit && (
                    <option value="transit">برگشت کسری از در راه</option>
                  )}
                  {returnLine && (
                    <option value="line">برگشت مواد مصرف‌نشده از خط</option>
                  )}
                </select>
              </label>
            )}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "کارتن",
                      "کالا",
                      "صادرشده",
                      "در راه",
                      "در خط",
                      "برگشت",
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                    {canAct && <th>مقدار عملیات</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <bdi>{item.cartonCode}</bdi>
                      </td>
                      <td>
                        <bdi>{item.skuCode}</bdi>
                      </td>
                      <td>{inventoryNumber(item.issued)}</td>
                      <td>{inventoryNumber(item.transit)}</td>
                      <td>{inventoryNumber(item.line)}</td>
                      <td>{inventoryNumber(item.returned)}</td>
                      {canAct && (
                        <td>
                          {Number(item[selected]) > 0 && (
                            <input
                              key={mode}
                              aria-label={"مقدار " + item.cartonCode}
                              name={"qty-" + item.id}
                              inputMode="decimal"
                              dir="ltr"
                              defaultValue={
                                mode === "receive" && data.access.approve
                                  ? item.transit
                                  : ""
                              }
                            />
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canAct && (
              <div className="toolbar">
                <label>
                  شرح یا علت
                  <input
                    name="reason"
                    maxLength={500}
                    required={mode !== "receive"}
                  />
                </label>
                <button className="handover-button primary" disabled={disabled}>
                  {mode === "receive"
                    ? "ثبت دریافت یا مغایرت"
                    : "تأیید برگشت به انبار"}
                </button>
              </div>
            )}
          </form>
        </details>
      </div>
      {discrepancy && (
        <FormDialog
          title={"ثبت مغایرت حواله " + delivery.code}
          busy={disabled}
          onClose={() => setDiscrepancy(false)}
        >
          <form className="handover-discrepancy" onSubmit={submitDiscrepancy}>
            <div className="handover-card-body">
              <p>
                کارتن‌هایی را که به خط نرسیده‌اند علامت بزنید. اقلام دریافت‌نشده
                تا ثبت عملیات برگشت در وضعیت در راه می‌مانند.
              </p>
              {items
                .filter((item) => Number(item.transit) > 0)
                .map((item) => (
                  <label className="handover-check" key={item.id}>
                    <input
                      type="checkbox"
                      name="missingCarton"
                      value={item.id}
                      defaultChecked={!data.access.approve}
                      disabled={!data.access.approve}
                    />
                    <bdi>{item.cartonCode}</bdi>
                  </label>
                ))}
              <label>
                شرح مغایرت
                <textarea name="reason" rows={2} maxLength={500} required />
              </label>
              {discrepancyError && <p role="alert">{discrepancyError}</p>}
            </div>
            <footer>
              <button
                className="handover-button"
                type="button"
                disabled={disabled}
                onClick={() => setDiscrepancy(false)}
              >
                انصراف
              </button>
              <button className="handover-button danger" disabled={disabled}>
                ثبت مغایرت
              </button>
            </footer>
          </form>
        </FormDialog>
      )}
    </section>
  );
}
