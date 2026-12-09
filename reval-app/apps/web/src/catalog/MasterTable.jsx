/** @typedef {import("./catalog.js").Entry} Entry */
/** @typedef {{label:string,value:(row:Entry)=>string,mono?:boolean}} Column */

/** @param {number|undefined} value */
export const masterNumber = (value) =>
  value === undefined ? "—" : value.toLocaleString("fa-IR");
/** @param {string|undefined} value */
const precise = (value) => {
  if (value === undefined) return "—";
  const [whole, fraction] = value.split(".");
  return (
    BigInt(whole).toLocaleString("fa-IR") +
    (fraction
      ? "٫" +
        [...fraction]
          .map((digit) => Number(digit).toLocaleString("fa-IR"))
          .join("")
      : "")
  );
};
/** @param {Entry} row */
const state = (row) => (row.active ? "فعال" : "غیرفعال");
const code = /** @type {Column} */ ({
  label: "کد",
  value: (row) => row.code,
  mono: true,
});
const name = /** @type {Column} */ ({ label: "نام", value: (row) => row.name });
const status = /** @type {Column} */ ({ label: "وضعیت", value: state });

/** @param {string} kind @param {Record<string,Entry[]>} entries @param {import("./catalog.js").Revision["lines"]} [bom] @returns {Column[]} */
export function catalogColumns(kind, entries, bom = []) {
  /** @param {string} type @param {string|undefined|null} id */
  const find = (type, id) => entries[type]?.find((row) => row.id === id);
  /** @param {string} type @param {string[]} [ids] */
  const names = (type, ids = []) =>
    ids.map((id) => find(type, id)?.name ?? id).join("، ") || "—";
  /** @param {string} value */
  const display = (value) => value || "—";
  switch (kind) {
    case "models":
      return [
        { ...name, label: "گوشی" },
        { ...code, label: "کد مدل" },
        { label: "برند", value: (row) => display(row.data.brand) },
        { label: "حافظه", value: (row) => display(row.data.memory) },
        { label: "رنگ‌ها", value: (row) => names("colors", row.data.colorIds) },
        status,
      ];
    case "skus":
      return [
        { ...code, label: "کد کالا" },
        {
          label: "نوع",
          value: (row) => find("partTypes", row.data.partTypeId)?.name ?? "—",
        },
        { ...name, label: "عنوان" },
        { label: "مشخصه فنی", value: (row) => display(row.data.specification) },
        {
          label: "تأمین‌کننده",
          value: (row) => find("suppliers", row.data.supplierId)?.name ?? "—",
        },
        {
          label: "در BOM مدل",
          value: (row) => names("models", row.workspace?.modelIds),
        },
        {
          label: "موجودی",
          value: (row) => {
            const { warehouseStock, lineStock } = row.workspace ?? {};
            if (warehouseStock === undefined || lineStock === undefined)
              return "—";
            return (
              "انبار " + precise(warehouseStock) + " · خط " + precise(lineStock)
            );
          },
        },
        status,
      ];
    case "partTypes":
      return [
        { ...code, label: "کد اختصاری" },
        { ...name, label: "نام قطعه" },
        { label: "دسته‌بندی", value: (row) => display(row.data.category) },
        {
          label: "واحد شمارش",
          value: (row) => find("units", row.data.unitId)?.name ?? "—",
        },
        {
          label: "بارکد فردی در تولید",
          value: (row) => (row.data.serialTracking ? "دارد" : "ندارد"),
        },
        {
          label: "حداقل موجودی خط",
          value: (row) => masterNumber(row.data.minLineStock),
        },
        status,
      ];
    case "stations":
      return [
        { label: "ترتیب", value: (row) => masterNumber(row.data.order) },
        code,
        { ...name, label: "عنوان" },
        { label: "نوع عملیات", value: (row) => display(row.data.operation) },
        {
          label: "قطعات",
          value: (row) =>
            bom
              .filter((item) => item.stationCode === row.code)
              .map((item) => item.skuCode)
              .join("، ") || "—",
        },
        { label: "تست‌ها", value: (row) => names("tests", row.data.testIds) },
        {
          label: "پرسش‌های کیفی",
          value: (row) => masterNumber(row.data.requirements?.length ?? 0),
        },
        {
          label: "نقش‌های مجاز",
          value: (row) => row.data.allowedRoleIds?.join("، ") || "—",
        },
        {
          label: "شرط عبور",
          value: (row) =>
            row.data.supervisorApproval ? "تأیید ناظر" : "قبولی تست‌ها",
        },
        {
          label: "سقف تست مجدد",
          value: (row) => masterNumber(row.data.maxRetests),
        },
        status,
      ];
    case "tests":
      return [
        code,
        { ...name, label: "عنوان تست" },
        {
          label: "قطعه",
          value: (row) => find("partTypes", row.data.partTypeId)?.name ?? "—",
        },
        {
          label: "نتایج مجاز",
          value: (row) => row.data.results?.join(" / ") || "—",
        },
        status,
      ];
    case "warehouses":
      return [
        code,
        name,
        { label: "کاربری", value: (row) => display(row.data.purpose) },
        {
          label: "موقعیت‌ها",
          value: (row) => masterNumber(row.workspace?.locationCount),
        },
        status,
      ];
    case "locations":
      return [
        { ...code, label: "بارکد موقعیت" },
        ...["بخش", "ردیف", "قفسه", "طبقه"].map((label, index) => ({
          label,
          value: (/** @type {Entry} */ row) =>
            row.code.split("-")[index] || "—",
        })),
        {
          label: "محتویات",
          value: (row) => {
            const { materialCartons, phones } = row.workspace ?? {};
            if (materialCartons === undefined && phones === undefined)
              return "—";
            return (
              [
                materialCartons && masterNumber(materialCartons) + " کارتن",
                phones && masterNumber(phones) + " گوشی",
              ]
                .filter(Boolean)
                .join(" · ") || "خالی"
            );
          },
        },
        status,
      ];
    case "suppliers":
      return [
        code,
        name,
        { label: "کشور", value: (row) => display(row.data.country) },
        {
          label: "اقلام تأمین‌شده",
          value: (row) => row.data.items?.join("، ") || "—",
        },
        {
          label: "کد کالا",
          value: (row) => masterNumber(row.workspace?.skuCount),
        },
        {
          label: "محموله‌ها",
          value: (row) => masterNumber(row.workspace?.shipmentCount),
        },
        {
          label: "قطعات معیوب",
          value: (row) =>
            row.workspace?.partTotal
              ? masterNumber(row.workspace.defectCount) +
                " از " +
                masterNumber(row.workspace.partTotal)
              : "—",
        },
        status,
      ];
    case "units":
      return [
        code,
        name,
        { label: "رقم اعشار", value: (row) => masterNumber(row.data.scale) },
        { label: "گام واحد", value: (row) => row.data.step ?? "—" },
        status,
      ];
    default:
      return [code, name, status];
  }
}

/** @param {{rows:Entry[],columns:Column[],actions?:(row:Entry)=>import("react").ReactNode}} props */
export function MasterTable({ rows, columns, actions }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map(({ label }) => (
              <th key={label}>{label}</th>
            ))}
            {actions && <th aria-label="عملیات" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map(({ label, value, mono }) => (
                <td key={label}>
                  {label === "وضعیت" ? (
                    <span className={"master-pill " + (row.active ? "on" : "")}>
                      {value(row)}
                    </span>
                  ) : mono ? (
                    <bdi>{value(row)}</bdi>
                  ) : (
                    value(row)
                  )}
                </td>
              ))}
              {actions && (
                <td>
                  <div className="master-row-actions">{actions(row)}</div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
