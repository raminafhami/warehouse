import "../shipments/receiving.css";
import { ShipmentPlacementFields } from "../shipments/ShipmentPlacementFields.jsx";
import { FormDialog } from "../components/FormDialog.jsx";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { BarcodeLabel } from "../components/BarcodeLabel.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request, RequestError } from "../request/identity.js";
import {
  allowShipmentAction,
  dateLabel,
  prepareWaybill,
  statusLabels,
  uploadWaybill,
} from "../shipments/api.js";

const discrepancyLabels = {
  short: "کسری",
  over: "اضافات",
  damaged: "آسیب‌دیدگی",
  type: "اختلاف نوع کالا",
};

const empty =
  /** @type {import("../shipments/api.js").ShipmentDetail | null} */ (null);
/** @typedef {import("react").FormEvent<HTMLFormElement>} FormEvent */

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function ShipmentDetailPage({ profile }) {
  const { id } = useParams();
  const location = useLocation();
  const [warning, setWarning] = useState(() =>
    typeof location.state?.warning === "string" ? location.state.warning : "",
  );
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [selectedPallet, setSelectedPallet] = useState("");
  const [lot, setLot] = useState("");
  const [cartonSku, selectCartonSku] = useState("");
  const [placementPalletId, setPlacementPalletId] = useState("");
  const [placementMode, setPlacementMode] = useState("scan");
  const [label, setLabel] = useState(
    /** @type {{code:string,title:string,all?:boolean}|null} */ (null),
  );
  const [retryingReceipt, setRetryingReceipt] = useState(false);
  const receiptAttempt = useRef(
    /** @type {{key:string,body:{version:number,reason:string,kind:string}} | null} */ (
      null
    ),
  );
  const base = "/shipments/" + id;
  const detail = useResource(base, empty, revision);
  const loaded = detail.data;
  const shipment = loaded?.shipment;

  /** @param {() => Promise<unknown>} operation @param {string} success @param {() => void} [after] */
  async function perform(operation, success, after) {
    setBusy(true);
    setError("");
    setWarning("");
    setResult("");
    try {
      await operation();
      after?.();
      setResult(success);
      setRevision((value) => value + 1);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (!shipment || !loaded)
    return (
      <>
        <Link to="/shipments">بازگشت به محموله‌ها</Link>
        {detail.error ? (
          <p role="alert">{detail.error}</p>
        ) : (
          <p role="status">در حال بارگیری محموله…</p>
        )}
      </>
    );
  const open = shipment.status !== "approved";
  const scan = open && allowShipmentAction(profile, shipment, "scan");
  const edit = open && allowShipmentAction(profile, shipment, "edit");
  const approve = open && allowShipmentAction(profile, shipment, "approve");
  const attach = open && allowShipmentAction(profile, shipment, "create");
  const print = allowShipmentAction(profile, shipment, "pdf");
  const labelCodes = [
    ...loaded.pallets.map((item) => item.code),
    ...loaded.cartons.map((item) => item.code),
  ];
  /** @param {string} code */
  const labelUrl = (code) =>
    "/api/v1" + base + "/labels/" + encodeURIComponent(code);
  const waybillUrl = "/api/v1" + base + "/waybill";
  const pending = shipment.scannedCartons > shipment.receivedCartons;
  const needsReason =
    shipment.scannedCartons !== shipment.expectedCartons ||
    loaded.cartons.some((item) => item.condition === "quarantine");
  const pallet = loaded.pallets.find((item) => item.id === selectedPallet);
  /** @param {string | undefined} sku */
  const defaultLot = (sku) =>
    "LOT-" +
    (sku?.split("-")[0] || "X") +
    "-" +
    shipment.waybillNumber.slice(-4);
  const inactive = busy || detail.loading || retryingReceipt;
  const placementPallet = loaded.pallets.find(
    (pallet) => pallet.id === placementPalletId,
  );
  const transfer =
    profile.permissions.includes("inventory:transfer") &&
    (profile.organizationWide ||
      profile.scopes.some(
        (scope) =>
          Object.keys(scope).length > 0 &&
          Object.entries(scope).every(
            ([key, value]) => shipment.scope[key] === value,
          ),
      ));
  const canMoveStock =
    transfer && profile.permissions.includes("inventory:view");
  const placementNeeded =
    loaded.locations.length > 0 &&
    loaded.pallets.some(
      (pallet) =>
        !pallet.placement &&
        !loaded.cartons.some(
          (carton) =>
            carton.palletId === pallet.id && carton.state === "received",
        ) &&
        loaded.cartons.some(
          (carton) =>
            carton.palletId === pallet.id &&
            carton.condition === "accepted" &&
            carton.state === "scanned",
        ),
    );

  /** @param {FormEvent} event */
  function receive(event) {
    event.preventDefault();
    if (!shipment) return;
    const form = new FormData(event.currentTarget);
    const attempt = receiptAttempt.current ?? {
      key: crypto.randomUUID(),
      body: {
        version: shipment.version,
        reason: String(form.get("reason") ?? ""),
        kind: String(form.get("kind") ?? ""),
      },
    };
    receiptAttempt.current = attempt;
    void perform(async () => {
      try {
        await request(base + "/receipts", {
          method: "POST",
          body: attempt.body,
          headers: { "Idempotency-Key": attempt.key },
        });
        receiptAttempt.current = null;
        setRetryingReceipt(false);
      } catch (error) {
        if (error instanceof RequestError && error.status < 500) {
          receiptAttempt.current = null;
          setRetryingReceipt(false);
          if (error.status === 409) setRevision((value) => value + 1);
        } else {
          setRetryingReceipt(true);
        }
        throw error;
      }
    }, "دریافت و گردش موجودی ثبت شد.");
  }

  /** @param {FormEvent} event */
  function upload(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const file = new FormData(formElement).get("file");
    if (file instanceof File && file.size && id) {
      void perform(
        async () => uploadWaybill(id, await prepareWaybill(file)),
        "بارنامه بارگذاری شد.",
        () => formElement.reset(),
      );
    }
  }

  /** @param {FormEvent} event */
  function addPallet(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const code = new FormData(formElement).get("palletCode");
    void perform(
      () => request(base + "/pallets", { method: "POST", body: { code } }),
      "پالت ثبت شد.",
      () => {
        formElement.reset();
        formElement.querySelector("input")?.focus();
      },
    );
  }

  /** @param {FormEvent} event */
  function addCarton(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const code = formElement.querySelector(
      /** @type {const} */ ("input[name=cartonCode]"),
    );
    void perform(
      () =>
        request(base + "/cartons", {
          method: "POST",
          body: {
            palletId: pallet?.id,
            code: form.get("cartonCode"),
            skuId: form.get("skuId"),
            lot: form.get("lot"),
            boardImeis: String(form.get("boardImeis") ?? "")
              .split(/[\s,،;]+/)
              .filter(Boolean),
            invoice: form.get("invoice"),
            quantity: String(form.get("quantity") ?? ""),
            condition: form.get("condition"),
          },
        }),
      code instanceof HTMLInputElement && code.value
        ? "کارتن ثبت شد."
        : "کارتن با شناسه سامانه ثبت شد.",
      () => {
        const boardImeis = formElement.querySelector(
          "textarea[name=boardImeis]",
        );
        if (boardImeis instanceof HTMLTextAreaElement) boardImeis.value = "";
        if (code instanceof HTMLInputElement) {
          code.value = "";
          code.focus();
        }
      },
    );
  }

  /** @param {FormEvent} event */
  function resolve(event) {
    event.preventDefault();
    if (!shipment) return;
    const reason = new FormData(event.currentTarget).get("resolution");
    void perform(
      () =>
        request(base + "/discrepancy/resolution", {
          method: "POST",
          body: { version: shipment.version, reason },
        }),
      "مغایرت تعیین تکلیف شد.",
    );
  }

  const totals = new Map();
  for (const carton of loaded.cartons) {
    const quantity = Number(carton.quantity);
    totals.set(carton.skuCode, (totals.get(carton.skuCode) ?? 0) + quantity);
  }
  const formatCount = new Intl.NumberFormat("fa-IR", {
    maximumFractionDigits: 6,
  });
  const pieceCount = loaded.cartons.reduce(
    (sum, carton) => sum + Number(carton.quantity),
    0,
  );
  const mismatch = shipment.scannedCartons - shipment.expectedCartons;
  const showReason = needsReason || retryingReceipt;

  return (
    <div className="receiving-screen receiving-detail">
      <header className="page-header">
        <div>
          <Link className="receiving-crumb" to="/shipments">
            ← بازگشت به فهرست محموله‌ها
          </Link>
          <h1>
            محموله <bdi>{shipment.code}</bdi>
          </h1>
          <p>
            {shipment.supplierName} · بارنامه {shipment.waybillNumber} · ورود{" "}
            {dateLabel.format(new Date(shipment.createdAt))} · دریافت‌کننده:{" "}
            {shipment.createdByName ?? "—"}
          </p>
        </div>
        <div className="toolbar">
          <span className={"receiving-badge " + shipment.status}>
            {statusLabels[shipment.status]}
          </span>
          {print && (
            <>
              <button
                disabled={!labelCodes.length}
                onClick={() =>
                  setLabel({
                    code: labelCodes[0],
                    title: "برچسب‌های بارکد پالت و کارتن",
                    all: true,
                  })
                }
              >
                <span aria-hidden="true">▧</span> چاپ برچسب پالت و کارتن
              </button>
              <button
                onClick={() =>
                  openReportPrintPreview({
                    title: "رسید ورود محموله " + shipment.code,
                    context: [
                      shipment.supplierName +
                        " · بارنامه " +
                        shipment.waybillNumber,
                    ],
                    headers: ["پالت", "کارتن", "قطعه", "تعداد", "بچ", "موقعیت"],
                    rows: loaded.cartons.map((carton) => [
                      loaded.pallets.find((item) => item.id === carton.palletId)
                        ?.code ?? "—",
                      carton.code,
                      carton.partName ?? carton.skuName ?? carton.skuCode,
                      carton.quantity,
                      carton.lot ?? "—",
                      carton.locationCode ??
                        (carton.state === "scanned"
                          ? loaded.pallets.find(
                              (item) => item.id === carton.palletId,
                            )?.placement?.code
                          : undefined) ??
                        "—",
                    ]),
                  })
                }
              >
                <span aria-hidden="true">▤</span> PDF
              </button>
            </>
          )}
        </div>
      </header>

      {shipment.discrepancy && (
        <p
          className={"receiving-alert " + (shipment.resolution ? "ok" : "warn")}
        >
          <b>
            مغایرت دریافت
            {shipment.discrepancy.kind
              ? " (" + discrepancyLabels[shipment.discrepancy.kind] + ")"
              : ""}
          </b>{" "}
          {shipment.discrepancy.reason}
          {shipment.resolution && " · " + shipment.resolution.reason}
        </p>
      )}
      {(warning || error || detail.error) && !pallet && !placementPallet && (
        <p className="receiving-alert bad" role="alert">
          {warning || error || detail.error}
        </p>
      )}
      {result && !pallet && (
        <p className="receiving-alert ok" role="status">
          {result}
        </p>
      )}
      <section className="panel">
        <div className="panel-heading receiving-card-heading">
          <div>
            <h2>تصویر بارنامه</h2>
            <p>سند حمل اسکن‌شده یا عکس آن، برای مراجعه هنگام مغایرت</p>
          </div>
        </div>
        <div className="receiving-card-body">
          <form
            className={
              "shipment-file-picker" + (shipment.waybill ? " has-file" : "")
            }
            onChange={(event) => {
              if (
                event.target instanceof HTMLInputElement &&
                event.target.files?.length
              )
                event.currentTarget.requestSubmit();
            }}
            onSubmit={upload}
          >
            <span className="shipment-file-icon" aria-hidden="true">
              {shipment.waybill ? "▤" : "+"}
            </span>
            <span>
              <strong>
                {shipment.waybill?.name || "تصویر یا PDF بارنامه"}
              </strong>
              <small>
                {shipment.waybill
                  ? formatCount.format(shipment.waybill.size / 1024) +
                    " کیلوبایت"
                  : "JPG، PNG یا PDF · حداکثر ۱٫۵ مگابایت · عکس‌ها خودکار فشرده می‌شوند"}
              </small>
            </span>
            {shipment.waybill && (
              <a
                className="receiving-waybill-view"
                href={waybillUrl + "?preview=1"}
                target="_blank"
                rel="noopener"
              >
                مشاهده
              </a>
            )}
            {attach && (
              <label className="receiving-file-button">
                {shipment.waybill ? "جایگزینی" : "انتخاب فایل"}
                <input
                  name="file"
                  type="file"
                  disabled={inactive}
                  accept="image/jpeg,image/png,application/pdf"
                  aria-label="انتخاب فایل بارنامه"
                />
              </label>
            )}
          </form>
          {shipment.waybill?.uploadedAt && (
            <p className="receiving-notes">
              بارگذاری توسط {shipment.waybill.uploadedBy} ·{" "}
              {dateLabel.format(new Date(shipment.waybill.uploadedAt))}
            </p>
          )}
          {shipment.notes && (
            <p className="receiving-notes">{shipment.notes}</p>
          )}
        </div>
      </section>

      <div className="receiving-split">
        <div className="receiving-stack">
          {!loaded.pallets.length && (
            <section className="panel receiving-empty">
              <span aria-hidden="true">▧</span>
              <strong>هنوز پالتی ثبت نشده</strong>
            </section>
          )}
          {loaded.pallets.map((item, index) => {
            const cartons = loaded.cartons.filter(
              (carton) => carton.palletId === item.id,
            );
            const received = cartons.some(
              (carton) => carton.state === "received",
            );
            const currentLocations = [
              ...new Set(
                cartons.flatMap((carton) =>
                  carton.locationCode ? [carton.locationCode] : [],
                ),
              ),
            ];
            const locationCode =
              currentLocations.join("، ") ||
              (!received
                ? item.placement?.code
                : cartons.every((carton) => carton.locationCode === undefined)
                  ? item.placement?.code
                  : null);
            return (
              <section className="panel receiving-pallet" key={item.id}>
                <div className="panel-heading receiving-card-heading">
                  <div className="receiving-cell">
                    <b>پالت {formatCount.format(index + 1)}</b>
                    <bdi className="receiving-pallet-code">{item.code}</bdi>
                    <small>
                      {item.generated
                        ? "شناسه توسط سامانه تولید شد"
                        : "بارکد تأمین‌کننده اسکن شد"}{" "}
                      · {formatCount.format(cartons.length)} کارتن ·{" "}
                      {formatCount.format(
                        cartons.reduce(
                          (sum, carton) => sum + Number(carton.quantity),
                          0,
                        ),
                      )}{" "}
                      قطعه · موقعیت: {locationCode || "جانمایی نشده"}
                    </small>
                  </div>
                  <div className="toolbar">
                    {(received ? canMoveStock : open && transfer) && (
                      <button
                        disabled={inactive}
                        onClick={() => {
                          setError("");
                          setPlacementMode("scan");
                          setPlacementPalletId(item.id);
                        }}
                      >
                        {locationCode ? "جابه‌جایی" : "جانمایی"}
                      </button>
                    )}
                    {scan && (
                      <button
                        className="primary"
                        disabled={inactive || !loaded.skus.length}
                        onClick={() => {
                          setError("");
                          setResult("");
                          setLot(defaultLot(loaded.skus[0]?.code));
                          setSelectedPallet(item.id);
                        }}
                      >
                        ＋ افزودن کارتن
                      </button>
                    )}
                  </div>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>بارکد کارتن</th>
                        <th>قطعه</th>
                        <th>تعداد</th>
                        <th>بچ / سری ساخت</th>
                        <th>فاکتور</th>
                        <th>وضعیت</th>
                        {edit && <th aria-label="عملیات" />}
                      </tr>
                    </thead>
                    <tbody>
                      {cartons.map((carton) => (
                        <tr key={carton.id}>
                          <td>
                            <bdi>{carton.code}</bdi>
                            {!!carton.boardImeis?.length && (
                              <small>
                                {" "}
                                ·{" "}
                                {carton.boardImeis.length.toLocaleString(
                                  "fa-IR",
                                )}{" "}
                                IMEI برد
                              </small>
                            )}
                          </td>
                          <td>
                            <strong title={carton.skuCode}>
                              {carton.partName ??
                                carton.skuName ??
                                carton.skuCode}
                            </strong>
                          </td>
                          <td>{formatCount.format(Number(carton.quantity))}</td>
                          <td>
                            <bdi>{carton.lot || "—"}</bdi>
                          </td>
                          <td>
                            <bdi>{carton.invoice || "—"}</bdi>
                          </td>
                          <td>
                            <span
                              className={
                                "receiving-badge " +
                                (carton.condition === "quarantine"
                                  ? "discrepancy"
                                  : carton.state === "received"
                                    ? "approved"
                                    : "receiving")
                              }
                            >
                              {carton.condition === "quarantine"
                                ? "قرنطینه"
                                : carton.state === "received"
                                  ? "ثبت در موجودی"
                                  : "در حال دریافت"}
                            </span>
                          </td>
                          {edit && (
                            <td>
                              {carton.state === "scanned" && (
                                <button
                                  aria-label="حذف"
                                  title="حذف کارتن"
                                  disabled={inactive}
                                  onClick={() =>
                                    void perform(
                                      () =>
                                        request(
                                          base + "/cartons/" + carton.id,
                                          { method: "DELETE" },
                                        ),
                                      "کارتن حذف شد.",
                                    )
                                  }
                                >
                                  ×
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!cartons.length && (
                  <p className="receiving-table-empty">
                    کارتنی روی این پالت ثبت نشده است.
                  </p>
                )}
              </section>
            );
          })}
          {scan && (
            <section className="panel">
              <div className="panel-heading receiving-card-heading">
                <h2>ثبت پالت</h2>
              </div>
              <div className="receiving-card-body receiving-stack">
                <form className="receiving-scan" onSubmit={addPallet}>
                  <input
                    name="palletCode"
                    dir="ltr"
                    aria-label="بارکد پالت"
                    placeholder="بارکد پالت (PLT-1405-xxxx)"
                    required
                  />
                  <button className="primary" disabled={inactive}>
                    ثبت پالت اسکن‌شده
                  </button>
                </form>
                <div>
                  <button
                    className="dark"
                    disabled={inactive}
                    onClick={() =>
                      void perform(
                        () =>
                          request(base + "/pallets", {
                            method: "POST",
                            body: {},
                          }),
                        "پالت با شناسه سامانه ایجاد شد.",
                      )
                    }
                  >
                    ＋ پالت بدون بارکد: تولید شناسه
                  </button>
                </div>
                {loaded.pallets.length > 0 && !loaded.skus.length && (
                  <p>کد کالای فعالی برای این تأمین‌کننده تعریف نشده است.</p>
                )}
              </div>
            </section>
          )}
        </div>

        <aside className="receiving-stack">
          <section className="panel">
            <div className="panel-heading receiving-card-heading">
              <h2>خلاصه دریافت</h2>
            </div>
            <div className="receiving-card-body">
              <dl className="shipment-editor-meta">
                <dt>تعداد پالت</dt>
                <dd>{formatCount.format(shipment.palletCount)}</dd>
                <dt>کارتن ثبت‌شده</dt>
                <dd>{formatCount.format(shipment.scannedCartons)}</dd>
                <dt>کارتن طبق بارنامه</dt>
                <dd>{formatCount.format(shipment.expectedCartons)}</dd>
                <dt>مجموع قطعات</dt>
                <dd>{formatCount.format(pieceCount)}</dd>
              </dl>
              <div className="receiving-total-list">
                {[...totals].map(([sku, quantity]) => (
                  <div key={sku}>
                    <bdi>{sku}</bdi>
                    <strong>{formatCount.format(quantity)}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>
          {approve &&
            (shipment.status === "receiving" || pending || retryingReceipt) && (
              <section className="panel">
                <div className="panel-heading receiving-card-heading">
                  <h2>کنترل و تأیید نهایی دریافت</h2>
                </div>
                <form
                  className="receiving-card-body receiving-stack"
                  onSubmit={receive}
                >
                  <p
                    className={"receiving-alert " + (mismatch ? "warn" : "ok")}
                  >
                    {mismatch
                      ? formatCount.format(Math.abs(mismatch)) +
                        " کارتن " +
                        (mismatch < 0 ? "کمتر" : "بیشتر") +
                        " از بارنامه ثبت شده است."
                      : "تعداد کارتن‌ها با بارنامه مطابقت دارد."}
                  </p>
                  {placementNeeded && (
                    <p className="receiving-alert warn">
                      پالت‌های دارای کارتن سالم باید پیش از تأیید جانمایی شوند.
                    </p>
                  )}
                  {showReason && (
                    <>
                      <label>
                        نوع مغایرت
                        <select
                          name="kind"
                          required={needsReason && !retryingReceipt}
                          disabled={retryingReceipt}
                        >
                          <option value="">انتخاب کنید…</option>
                          {Object.entries(discrepancyLabels).map(
                            ([key, value]) => (
                              <option value={key} key={key}>
                                {value}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label>
                        شرح مغایرت
                        <textarea
                          name="reason"
                          maxLength={500}
                          rows={2}
                          required={needsReason && !retryingReceipt}
                          disabled={retryingReceipt}
                        />
                      </label>
                    </>
                  )}
                  {retryingReceipt && (
                    <p>
                      نتیجهٔ دریافت مشخص نیست. تلاش دوباره با همان درخواست انجام
                      می‌شود.
                    </p>
                  )}
                  <div>
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        detail.loading ||
                        ((!pending || placementNeeded) && !retryingReceipt)
                      }
                    >
                      {retryingReceipt
                        ? "تلاش دوباره برای دریافت"
                        : "تأیید نهایی دریافت"}
                    </button>
                  </div>
                </form>
              </section>
            )}
          {approve &&
            !pending &&
            !retryingReceipt &&
            shipment.status === "discrepancy" && (
              <section className="panel">
                <div className="panel-heading receiving-card-heading">
                  <h2>تعیین تکلیف مغایرت</h2>
                </div>
                <form
                  className="receiving-card-body receiving-stack"
                  onSubmit={resolve}
                >
                  <label>
                    تصمیم
                    <textarea
                      name="resolution"
                      required
                      maxLength={500}
                      rows={2}
                      placeholder="مثلاً: کسری با تأمین‌کننده تسویه شد"
                    />
                  </label>
                  <div>
                    <button className="dark" disabled={inactive}>
                      ثبت تعیین تکلیف
                    </button>
                  </div>
                </form>
              </section>
            )}
        </aside>
      </div>
      {pallet && (
        <FormDialog
          title={"افزودن کارتن به پالت " + pallet.code}
          busy={busy}
          onClose={() => {
            setSelectedPallet("");
            setError("");
            setResult("");
          }}
        >
          <form onSubmit={addCarton}>
            <div className="shipment-editor-body">
              <div className="shipment-editor-grid">
                <label>
                  بارکد کارتن (اختیاری)
                  <input
                    name="cartonCode"
                    dir="ltr"
                    placeholder="CTN-1405-xxxx"
                  />
                  <small>خالی بماند تا سامانه شناسه بسازد</small>
                </label>
                <label>
                  قطعه (کد کالا)
                  <select
                    name="skuId"
                    required
                    value={cartonSku || loaded.skus[0]?.id || ""}
                    onChange={(event) => {
                      selectCartonSku(event.target.value);
                      setLot(
                        defaultLot(
                          loaded.skus.find(
                            (sku) => sku.id === event.target.value,
                          )?.code,
                        ),
                      );
                    }}
                  >
                    {loaded.skus.map((sku) => (
                      <option value={sku.id} key={sku.id}>
                        {sku.code} · {sku.name}
                        {sku.specification && " · " + sku.specification}
                      </option>
                    ))}
                  </select>
                  <small>فقط قطعات {shipment.supplierName}</small>
                </label>
                <label>
                  تعداد قطعه در کارتن
                  <input
                    name="quantity"
                    inputMode="decimal"
                    defaultValue="20"
                    required
                  />
                </label>
                <label>
                  بچ / سری ساخت
                  <input
                    name="lot"
                    dir="ltr"
                    maxLength={80}
                    value={lot}
                    onChange={(event) => setLot(event.target.value)}
                  />
                </label>
                <label>
                  شماره فاکتور
                  <input name="invoice" dir="ltr" maxLength={80} />
                </label>
                <label>
                  وضعیت کارتن
                  <select name="condition">
                    <option value="accepted">سالم</option>
                    <option value="quarantine">قرنطینه</option>
                  </select>
                </label>
              </div>
              {loaded.skus.find(
                (sku) => sku.id === (cartonSku || loaded.skus[0]?.id),
              )?.trackBoardImei && (
                <label>
                  IMEI روی برد
                  <textarea
                    name="boardImeis"
                    dir="ltr"
                    rows={4}
                    maxLength={24000}
                    placeholder="هر برد یک IMEI در یک خط"
                  />
                  <small>
                    برای ثبت سریال‌دار، به تعداد بردهای کارتن اسکن کنید.
                  </small>
                </label>
              )}
              {error && (
                <p role="alert" className="receiving-alert bad">
                  {error}
                </p>
              )}
              {result && (
                <p role="status" className="receiving-alert ok">
                  {result}
                </p>
              )}
            </div>
            <footer className="toolbar shipment-editor-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelectedPallet("");
                  setError("");
                  setResult("");
                }}
              >
                بستن
              </button>
              <button
                className="primary"
                disabled={inactive || !loaded.skus.length}
              >
                ثبت کارتن
              </button>
            </footer>
          </form>
        </FormDialog>
      )}
      {placementPallet && (
        <FormDialog
          title={"جانمایی پالت " + placementPallet.code}
          className={
            placementMode === "manual" ? "receiving-placement-wide" : ""
          }
          busy={busy}
          onClose={() => {
            setPlacementPalletId("");
            setError("");
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const code = String(data.get("code") ?? "")
                .trim()
                .toUpperCase();
              const locationId = data.get("locationId");
              const alreadyReceived = loaded.cartons.some(
                (carton) =>
                  carton.palletId === placementPallet.id &&
                  carton.state === "received",
              );
              void perform(
                async () => {
                  if (!alreadyReceived)
                    return request(
                      base + "/pallets/" + placementPallet.id + "/placement",
                      { method: "PUT", body: { locationId, code } },
                    );
                  const destination = loaded.locations.find(
                    (location) =>
                      location.id === locationId || location.code === code,
                  );
                  if (!destination)
                    throw new Error("موقعیت فعال در انبار مقصد پیدا نشد.");
                  /** @type {{data:import("../inventory/api.js").Pallet[]}} */
                  const stock = await request(
                    "/inventory/pallets?" +
                      new URLSearchParams({ q: placementPallet.code }),
                  );
                  const selected = stock.data.find(
                    ({ id }) => id === placementPallet.id,
                  );
                  if (!selected)
                    throw new Error(
                      "موجودی قابل انتقال برای این پالت پیدا نشد.",
                    );
                  return request(
                    "/inventory/pallets/" + selected.id + "/moves",
                    {
                      method: "POST",
                      body: {
                        locationId: destination.id,
                        items: selected.items,
                      },
                    },
                  );
                },
                "موقعیت پالت ثبت شد.",
                () => setPlacementPalletId(""),
              );
            }}
          >
            <div className="shipment-editor-body">
              <div className="chips">
                <button
                  type="button"
                  aria-pressed={placementMode === "scan"}
                  onClick={() => setPlacementMode("scan")}
                >
                  اسکن بارکد موقعیت
                </button>
                <button
                  type="button"
                  aria-pressed={placementMode === "manual"}
                  onClick={() => setPlacementMode("manual")}
                >
                  ثبت دستی
                </button>
              </div>
              {placementMode === "scan" ? (
                <label>
                  بارکد موقعیت
                  <input
                    name="code"
                    dir="ltr"
                    required
                    placeholder="بارکد موقعیت (مثلاً A-02-03-2)"
                  />
                </label>
              ) : (
                <ShipmentPlacementFields
                  locations={loaded.locations}
                  warehouseName={shipment.warehouseName}
                  selectedId={placementPallet.placement?.locationId}
                  cartons={loaded.cartons.filter(
                    (carton) =>
                      carton.palletId === placementPallet.id &&
                      carton.condition === "accepted",
                  )}
                />
              )}
              {error && (
                <p role="alert" className="receiving-alert bad">
                  {error}
                </p>
              )}
            </div>
            <footer className="toolbar shipment-editor-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPlacementPalletId("");
                  setError("");
                }}
              >
                انصراف
              </button>
              <button
                className="primary"
                disabled={inactive || !loaded.locations.length}
              >
                ثبت موقعیت
              </button>
            </footer>
          </form>
        </FormDialog>
      )}
      {label && (
        <BarcodeLabel
          title={label.title}
          code={label.code}
          src={labelUrl(label.code)}
          logistics={{
            context: shipment.supplierName + " · " + shipment.waybillNumber,
            entries: Object.fromEntries([
              ...loaded.pallets.map((pallet) => [
                pallet.code,
                {
                  kind: "پالت",
                  description:
                    formatCount.format(
                      loaded.cartons.filter(
                        (carton) => carton.palletId === pallet.id,
                      ).length,
                    ) + " کارتن",
                },
              ]),
              ...loaded.cartons.map((carton) => [
                carton.code,
                {
                  kind: "کارتن",
                  description:
                    carton.skuCode +
                    " × " +
                    formatCount.format(Number(carton.quantity)) +
                    (carton.lot ? " · " + carton.lot : ""),
                },
              ]),
            ]),
          }}
          additional={
            label.all
              ? labelCodes
                  .slice(1)
                  .map((code) => ({ code, src: labelUrl(code) }))
              : []
          }
          beforePrint={() =>
            request(base + "/labels/print", {
              method: "POST",
              body: label.all ? {} : { code: label.code },
            })
          }
          onClose={() => setLabel(null)}
        />
      )}
    </div>
  );
}
