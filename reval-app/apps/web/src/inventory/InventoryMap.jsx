import { useState } from "react";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { inventoryNumber } from "./api.js";

const empty =
  /** @type {{data:({id:string,cartonCode?:string,code?:string,skuName?:string,skuCode?:string,description?:string,quantity:string})[],count:number}} */ ({
    data: [],
    count: 0,
  });
/** @param {{warehouses:import("./api.js").Choice[],locations:import("./api.js").Choice[],revision:number}} props */
export function InventoryMap({ warehouses, locations, revision }) {
  const [selectedWarehouse, setSelectedWarehouse] = useState("");
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(0);
  const warehouse =
    warehouses.find((item) => item.id === selectedWarehouse) ?? warehouses[0];
  const slots = locations.filter(
    (location) => location.parentId === warehouse?.id,
  );
  const position = slots.find((slot) => slot.id === selected);
  const specialized =
    warehouse?.purpose === "defects" || warehouse?.purpose === "finished"
      ? warehouse.purpose
      : "";
  const endpoint = specialized
    ? "/inventory/warehouse-stock/" + specialized
    : "/inventory/balances";
  const result = useResource(
    warehouse && (position || specialized === "defects")
      ? endpoint +
          "?" +
          new URLSearchParams({
            warehouseId: warehouse.id,
            ...(position ? { locationId: position.id } : {}),
            page: String(page),
          })
      : null,
    empty,
    revision,
  );
  const zones = new Map();
  for (const slot of slots) {
    const key = slot.code.split("-")[0];
    const current = zones.get(key) ?? [];
    current.push(slot);
    zones.set(key, current);
  }
  return (
    <div className="inventory-map-view">
      {warehouses.length > 1 && (
        <div className="inventory-chips" aria-label="انبارهای نقشه">
          {warehouses.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={warehouse?.id === item.id}
              onClick={() => {
                setSelectedWarehouse(item.id);
                setSelected("");
                setPage(0);
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
      <div className="inventory-zone-grid">
        {[...zones.entries()].map(([key, cells]) => {
          /** @type {import("./api.js").Choice[]} */
          const zoneCells = cells;
          const filled = zoneCells.filter((cell) => cell.placement?.cartons);
          const allowed = [
            ...new Set(zoneCells.flatMap((cell) => cell.allowed ?? [])),
          ];
          const listed = [
            ...new Set(
              filled.flatMap((cell) => cell.placement?.skuCodes ?? []),
            ),
          ];
          return (
            <section className="panel inventory-zone" key={key}>
              <div className="inventory-zone-heading">
                <div>
                  <b>ناحیه {key}</b>
                  <span
                    className={
                      "inventory-badge " + (filled.length ? "warn" : "muted")
                    }
                  >
                    {inventoryNumber(filled.length)} از{" "}
                    {inventoryNumber(zoneCells.length)} پر
                  </span>
                </div>
                {warehouse?.name && <small>{warehouse.name}</small>}
                <small>
                  مجاز: {allowed.length ? allowed.join("، ") : "همه اقلام"}
                  {listed.length > 0 && (
                    <>
                      {" "}
                      · موجود:{" "}
                      <bdi>
                        {listed.slice(0, 4).join(", ")}
                        {listed.length > 4 && "…"}
                      </bdi>
                    </>
                  )}
                </small>
              </div>
              <div className="inventory-zone-cells">
                {zoneCells.map((cell) => (
                  <button
                    type="button"
                    key={cell.id}
                    className={cell.placement?.cartons ? "occupied" : ""}
                    aria-pressed={selected === cell.id}
                    title={cell.placement?.skuCodes?.join("، ") || "خالی"}
                    onClick={() => {
                      setSelected(selected === cell.id ? "" : cell.id);
                      setPage(0);
                    }}
                  >
                    <bdi>{cell.code}</bdi>
                    <span>
                      {cell.placement?.cartons ? (
                        <>
                          {cell.placement.skuCode}
                          {cell.placement.cartons > 1 &&
                            " +" + inventoryNumber(cell.placement.cartons - 1)}
                        </>
                      ) : (
                        "خالی"
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {!slots.length && specialized !== "defects" && (
        <div className="panel inventory-empty">
          موقعیتی برای این انبار تعریف نشده است.
        </div>
      )}
      {(position || specialized === "defects") && (
        <section className="panel">
          <header className="panel-heading">
            <h2>
              {position && specialized !== "defects"
                ? "موقعیت " + position.code
                : warehouse?.name}
            </h2>
          </header>
          {result.error ? (
            <p className="panel-pad" role="alert">
              {result.error}
            </p>
          ) : result.loading ? (
            <p className="panel-pad" role="status">
              در حال دریافت…
            </p>
          ) : result.data.count ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>کد</th>
                    <th>نوع</th>
                    <th>شرح</th>
                    <th>مقدار</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.data.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <bdi>{item.cartonCode ?? item.code}</bdi>
                      </td>
                      <td>
                        {specialized === "finished"
                          ? "کارتن محصول"
                          : specialized === "defects"
                            ? "قطعه معیوب"
                            : "کارتن قطعه"}
                      </td>
                      <td>
                        {item.skuName || item.description || item.skuCode}
                      </td>
                      <td>{inventoryNumber(item.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="inventory-empty">
              {position ? "این موقعیت خالی است" : "موردی یافت نشد."}
            </p>
          )}
          {result.data.count > 12 && (
            <Pagination
              page={page}
              count={result.data.count}
              onPage={setPage}
            />
          )}
        </section>
      )}
    </div>
  );
}
