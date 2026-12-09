import { useState } from "react";

/** @param {{skus:import("./catalog.js").Entry[],stations:import("./catalog.js").Entry[],initial?:NonNullable<import("./catalog.js").Revision["lines"]>}} props */
export function BomFields({ skus, stations, initial = [] }) {
  const [rows, setRows] = useState(
    initial.length ? initial.map((_, index) => index) : [0],
  );
  const stationOptions = [
    ...new Map(stations.map((station) => [station.code, station])).values(),
  ];
  return (
    <div className="master-bom-fields">
      {rows.map((key) => (
        <div className="master-bom-edit-row" key={key}>
          <label>
            قطعه مشخص
            <select
              name="bomSku"
              defaultValue={initial[key]?.skuId ?? ""}
              required
            >
              <option value="">انتخاب قطعه</option>
              {skus.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.code} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            تعداد
            <input
              name="bomQuantity"
              dir="ltr"
              inputMode="decimal"
              defaultValue={initial[key]?.quantity ?? "1"}
              required
            />
          </label>
          <label>
            ایستگاه نصب
            <select
              name="bomStation"
              defaultValue={initial[key]?.stationCode ?? ""}
              required
            >
              <option value="">انتخاب ایستگاه</option>
              {stationOptions.map((item) => (
                <option value={item.code} key={item.id}>
                  {item.code} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="master-button small"
            disabled={rows.length === 1}
            onClick={() =>
              setRows((current) => current.filter((value) => value !== key))
            }
          >
            حذف
          </button>
        </div>
      ))}
      <button
        type="button"
        className="master-button small"
        disabled={rows.length >= 150}
        onClick={() =>
          setRows((current) => [
            ...current,
            Math.max(...current, initial.length - 1) + 1,
          ])
        }
      >
        + افزودن ردیف
      </button>
    </div>
  );
}

/** @param {FormData} form */
export function bomFromForm(form) {
  const quantities = form.getAll("bomQuantity");
  const stations = form.getAll("bomStation");
  return form
    .getAll("bomSku")
    .map((skuId, index) => ({
      skuId,
      quantity: quantities[index],
      stationCode: stations[index],
    }));
}
