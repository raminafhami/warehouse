import { useEffect, useRef, useState } from "react";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { dateLabel, prepareWaybill, uploadWaybill } from "./api.js";

const emptyOptions =
  /** @type {{warehouses:import("./api.js").Choice[],suppliers:import("./api.js").Choice[]}} */ ({
    warehouses: [],
    suppliers: [],
  });

/** @param {{ receiverName:string, onClose: () => void, onCreated: (id:string, warning:string) => void }} props */
export function ShipmentEditor({ receiverName, onClose, onCreated }) {
  const options = useResource("/shipments/options", emptyOptions, 0);
  const dialog = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState(/** @type {File | null} */ (null));
  const fileInput = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function create(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const attachment = file ? await prepareWaybill(file) : null;
      /** @type {import("./api.js").Shipment} */
      const shipment = await request("/shipments", {
        method: "POST",
        body: {
          warehouseId: form.get("warehouseId"),
          supplierId: form.get("supplierId"),
          waybillNumber: form.get("waybillNumber"),
          purchaseOrder: form.get("purchaseOrder"),
          expectedCartons: Number(form.get("expectedCartons")),
          notes: form.get("notes"),
        },
      });
      let warning = "";
      if (attachment) {
        try {
          await uploadWaybill(shipment.id, attachment);
        } catch (error) {
          warning =
            "محموله ثبت شد. بارنامه بارگذاری نشد. " + errorMessage(error);
        }
      }
      onCreated(shipment.id, warning);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="panel editor shipment-editor receiving-dialog"
      aria-labelledby="create-shipment-title"
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) {
          const rect = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            onClose();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="shipment-editor-header">
        <h2 id="create-shipment-title">ثبت محموله جدید</h2>
        <button
          type="button"
          aria-label="بستن"
          onClick={onClose}
          disabled={busy}
        >
          ×
        </button>
      </header>
      <form onSubmit={create}>
        <div className="shipment-editor-body">
          {options.data.warehouses.length === 1 ? (
            <input
              type="hidden"
              name="warehouseId"
              value={options.data.warehouses[0].id}
            />
          ) : (
            options.data.warehouses.length > 1 && (
              <label>
                انبار مقصد
                <select name="warehouseId" required defaultValue="">
                  <option value="">انتخاب انبار</option>
                  {options.data.warehouses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.code}
                    </option>
                  ))}
                </select>
              </label>
            )
          )}
          <div className="shipment-editor-grid">
            <label>
              تأمین‌کننده
              <select
                key={options.loading ? "loading" : "ready"}
                name="supplierId"
                required
                defaultValue={options.data.suppliers[0]?.id ?? ""}
              >
                {!options.data.suppliers.length && (
                  <option value="">انتخاب تأمین‌کننده</option>
                )}
                {options.data.suppliers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              شماره بارنامه / سند حمل
              <input
                name="waybillNumber"
                dir="ltr"
                placeholder="BL-..."
                required
                maxLength={80}
              />
            </label>
            <label>
              شماره سفارش خرید (اختیاری)
              <input name="purchaseOrder" dir="ltr" maxLength={80} />
            </label>
            <label>
              تعداد کارتن طبق بارنامه
              <input
                name="expectedCartons"
                type="number"
                min={1}
                max={10000}
                defaultValue={6}
                required
              />
            </label>
          </div>
          <div className="receiving-field">
            <span>بارنامه</span>
            <div className={"shipment-file-picker" + (file ? " has-file" : "")}>
              <input
                ref={fileInput}
                hidden
                name="file"
                type="file"
                aria-label="انتخاب فایل بارنامه"
                accept="image/jpeg,image/png,application/pdf"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (selected) setFile(selected);
                  event.target.value = "";
                }}
              />
              <span aria-hidden="true" className="shipment-file-icon">
                {file ? "▤" : "+"}
              </span>
              <span>
                <strong>{file?.name || "تصویر یا PDF بارنامه"}</strong>
                <small>
                  {file
                    ? (file.size / 1024).toLocaleString("fa", {
                        maximumFractionDigits: 1,
                      }) + " کیلوبایت"
                    : "JPG، PNG یا PDF · حداکثر ۱٫۵ مگابایت · عکس‌ها خودکار فشرده می‌شوند"}
                </small>
              </span>
              {file && (
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    const url = URL.createObjectURL(file);
                    const preview = window.open(url, "_blank");
                    if (preview) preview.opener = null;
                    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
                  }}
                >
                  مشاهده
                </button>
              )}
              <button type="button" onClick={() => fileInput.current?.click()}>
                {file ? "جایگزینی" : "انتخاب فایل"}
              </button>
              {file && (
                <button
                  className="ghost"
                  aria-label="حذف فایل"
                  type="button"
                  onClick={() => setFile(null)}
                >
                  ×
                </button>
              )}
            </div>
          </div>
          <label>
            توضیحات
            <textarea name="notes" maxLength={500} rows={2} />
          </label>
          <dl className="shipment-editor-meta">
            <dt>اپراتور دریافت‌کننده</dt>
            <dd title={receiverName}>کاربر جاری (ثبت خودکار)</dd>
            <dt>تاریخ ورود</dt>
            <dd>{dateLabel.format(new Date())}</dd>
          </dl>
          {(error || options.error) && (
            <p role="alert">{error || options.error}</p>
          )}
          {options.loading && <p role="status">در حال دریافت فهرست…</p>}
          {!options.loading &&
            !options.error &&
            (!options.data.warehouses.length ||
              !options.data.suppliers.length) && (
              <p>
                برای ثبت محموله دست‌کم یک انبار مجاز و یک تأمین‌کنندهٔ فعال لازم
                است.
              </p>
            )}
        </div>
        <footer className="toolbar shipment-editor-footer">
          <button type="button" onClick={onClose} disabled={busy}>
            انصراف
          </button>
          <button
            className="primary"
            disabled={
              busy ||
              options.loading ||
              !options.data.warehouses.length ||
              !options.data.suppliers.length
            }
          >
            ایجاد و ادامه ثبت پالت‌ها
          </button>
        </footer>
      </form>
    </dialog>
  );
}
