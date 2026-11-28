import { useEffect, useRef, useState } from "react";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { dateLabel, uploadWaybill } from "./api.js";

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
  const [filename, setFilename] = useState("");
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
      const file = form.get("file");
      let warning = "";
      if (file instanceof File && file.size) {
        try {
          await uploadWaybill(shipment.id, file);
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
      className="panel editor shipment-editor"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="shipment-editor-header">
        <h2>ثبت محموله جدید</h2>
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
          <label>
            بارنامه
            <span className="shipment-file-picker">
              <span aria-hidden="true" className="shipment-file-icon">
                +
              </span>
              <span>
                <strong>{filename || "تصویر یا PDF بارنامه"}</strong>
                <small>PNG، JPG یا PDF · حداکثر ۱٫۵ مگابایت</small>
              </span>
              <span className="shipment-file-button">انتخاب فایل</span>
              <input
                name="file"
                type="file"
                aria-label="انتخاب فایل بارنامه"
                accept="image/jpeg,image/png,application/pdf"
                onChange={(event) =>
                  setFilename(event.target.files?.[0]?.name ?? "")
                }
              />
            </span>
          </label>
          <label>
            توضیحات
            <textarea name="notes" maxLength={500} rows={2} />
          </label>
          <dl className="shipment-editor-meta">
            <dt>اپراتور دریافت‌کننده</dt>
            <dd>{receiverName}</dd>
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
          <button type="button" onClick={onClose} disabled={busy}>
            انصراف
          </button>
        </footer>
      </form>
    </dialog>
  );
}
