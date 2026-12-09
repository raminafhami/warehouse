import { useEffect, useRef, useState } from "react";
import { labels, schemas } from "./catalog.js";
import { useOptions } from "./useOptions.js";
import { errorMessage, request } from "../request/identity.js";
import { BomFields, bomFromForm } from "./BomFields.jsx";

/** @param {{ kind: string, entry?: import("./catalog.js").Entry, parentId?:string, allowInitialBom?:boolean, onClose: () => void, onSave: (id:string) => void }} props */
export function CatalogEditor({
  kind,
  entry,
  parentId,
  allowInitialBom,
  onClose,
  onSave,
}) {
  const fields = (schemas[kind] ?? []).filter(
    (field) =>
      !entry ||
      kind !== "models" ||
      !["colorIds", "imeiSlots"].includes(field.key),
  );
  const [withBom, setWithBom] = useState(false);
  const options = useOptions([
    ...fields.flatMap((field) => (field.pick ? [field.pick] : [])),
    ...(withBom ? ["skus", "stations"] : []),
  ]);
  const location = kind === "locations" && !entry;
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    return () => current?.close();
  }, []);

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const data = Object.fromEntries(
        fields
          .filter((field) => field.key !== "parentId")
          .map((field) => {
            const value = String(form.get(field.key) ?? "");
            if (field.multiple) return [field.key, form.getAll(field.key)];
            if (field.type === "check") return [field.key, form.has(field.key)];
            if (field.type === "number") return [field.key, Number(value)];
            if (field.type === "codes" || field.type === "comma")
              return [
                field.key,
                value
                  .split(field.type === "codes" ? /[،,\s]+/u : /[،,]+/u)
                  .map((item) => item.trim())
                  .filter(Boolean),
              ];
            if (field.type === "lines")
              return [
                field.key,
                value
                  .split(/\r?\n/)
                  .map((item) => item.trim())
                  .filter(Boolean),
              ];
            return [field.key, value];
          }),
      );
      const code = location
        ? ["zone", "row", "shelf", "level"]
            .map((key) => String(form.get(key) ?? "").trim())
            .join("-")
        : form.get("code");
      /** @type {import("./catalog.js").Entry} */
      const row = await request(
        "/master/" + kind + (entry ? "/" + entry.id : ""),
        {
          method: entry ? "PATCH" : "POST",
          body: {
            code,
            name: form.get("name") || (location ? code : ""),
            parentId: form.get("parentId"),
            version: entry?.version,
            data,
            ...(withBom ? { bom: bomFromForm(form) } : {}),
          },
        },
      );
      onSave(row.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const title = entry
    ? "ویرایش " + labels[kind]
    : ({ models: "تعریف گوشی جدید", suppliers: "تأمین‌کننده جدید" }[
        /** @type {"models"|"suppliers"} */ (kind)
      ] ?? "تعریف " + labels[kind]);
  return (
    <dialog
      className={
        "panel editor master-dialog" +
        (kind === "models" ? " master-dialog-wide" : "")
      }
      aria-label={title}
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2>{title}</h2>
      <form onSubmit={save}>
        <div className="master-form-grid">
          {!location && (
            <label>
              {kind === "models"
                ? "کد مدل"
                : kind === "skus"
                  ? "کد کالا"
                  : "کد"}
              <input
                name="code"
                dir="ltr"
                defaultValue={entry?.code}
                disabled={Boolean(entry)}
                required
              />
            </label>
          )}
          <label>
            {kind === "models" ? "نام تجاری" : "نام"}
            <input
              name="name"
              defaultValue={entry?.name}
              required={!location}
            />
          </label>
          {location &&
            [
              ["zone", "زون", "A"],
              ["row", "ردیف", "01"],
              ["shelf", "قفسه", "01"],
              ["level", "طبقه", "1"],
            ].map(([key, label, initial]) => (
              <label key={key}>
                {label}
                <input
                  name={key}
                  dir="ltr"
                  defaultValue={initial}
                  pattern="[A-Za-z0-9]+"
                  required
                />
              </label>
            ))}
          {options.loading && <p role="status">در حال دریافت گزینه‌ها…</p>}
          {fields
            .filter(
              (field) =>
                !(entry && field.key === "parentId") &&
                (!field.pick || options.entries[field.pick]),
            )
            .map((field) => {
              const value = entry?.data[field.key] ?? field.initial;
              return (
                <label
                  key={field.key}
                  className={field.type === "check" ? "inline" : undefined}
                >
                  {field.label}
                  {field.pick ? (
                    <select
                      name={field.key}
                      multiple={field.multiple}
                      required={!field.optional}
                      defaultValue={
                        value ??
                        (field.key === "parentId" ? parentId : undefined) ??
                        (field.multiple ? [] : "")
                      }
                    >
                      {!field.multiple && <option value="">انتخاب</option>}
                      {options.entries[field.pick]?.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.code} · {option.name}
                        </option>
                      ))}
                    </select>
                  ) : field.type === "lines" ? (
                    <textarea
                      name={field.key}
                      rows={3}
                      required={!field.optional}
                      defaultValue={
                        Array.isArray(value) ? value.join("\n") : ""
                      }
                    />
                  ) : field.type === "check" ? (
                    <input
                      name={field.key}
                      type="checkbox"
                      defaultChecked={Boolean(value)}
                    />
                  ) : (
                    <input
                      name={field.key}
                      type={field.type === "number" ? "number" : "text"}
                      defaultValue={
                        Array.isArray(value) ? value.join("، ") : value
                      }
                      required={!field.optional}
                    />
                  )}
                  {field.hint && <small>{field.hint}</small>}
                </label>
              );
            })}
        </div>
        {kind === "models" && !entry && allowInitialBom && (
          <section className="master-initial-bom">
            <label className="master-inline-check">
              <input
                type="checkbox"
                checked={withBom}
                onChange={(event) => setWithBom(event.target.checked)}
              />
              فهرست قطعات (BOM)
            </label>
            {withBom && !options.loading && (
              <BomFields
                skus={options.entries.skus ?? []}
                stations={options.entries.stations ?? []}
              />
            )}
          </section>
        )}
        {(error || options.error) && (
          <p role="alert">{error || options.error}</p>
        )}
        <div className="master-dialog-actions">
          <button
            type="button"
            className="master-button"
            onClick={onClose}
            disabled={busy}
          >
            انصراف
          </button>
          <button
            className="master-button primary"
            disabled={busy || options.loading || Boolean(options.error)}
          >
            {kind === "models" && !entry
              ? "ثبت گوشی"
              : location
                ? "ذخیره و تولید بارکد"
                : "ذخیره"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
