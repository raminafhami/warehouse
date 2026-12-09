import { useState } from "react";

const levels = ["ناحیه", "راهرو", "قفسه", "طبقه"];

/** @param {{locations:import("./api.js").PlacementLocation[],cartons:import("./api.js").Carton[],warehouseName:string,selectedId?:string}} props */
export function ShipmentPlacementFields({
  locations,
  cartons,
  warehouseName,
  selectedId,
}) {
  const slots = locations.map((location) => ({
    ...location,
    path: location.code.split("-"),
    eligible: cartons.every(
      (carton) =>
        !location.restrictedToModels &&
        (!location.allowedPartTypeIds?.length ||
          Boolean(
            carton.partTypeId &&
            location.allowedPartTypeIds.includes(carton.partTypeId),
          )),
    ),
  }));
  const [path, setPath] = useState(
    () => slots.find(({ id }) => id === selectedId)?.path ?? [],
  );
  const selected = slots.find((slot) => slot.code === path.join("-"));
  const zones = [...new Set(slots.map((slot) => slot.path[0]))];

  return (
    <>
      <p>
        انبار، ناحیه، راهرو، قفسه و طبقه را انتخاب کنید یا روی موقعیت در نقشه
        کلیک کنید.
      </p>
      <div className="shipment-editor-grid">
        <label>
          انبار
          <input readOnly value={warehouseName} />
        </label>
        {levels.map((level, index) => {
          const values = [
            ...new Set(
              slots
                .filter((slot) =>
                  path
                    .slice(0, index)
                    .every((part, i) => slot.path[i] === part),
                )
                .map((slot) => slot.path[index]),
            ),
          ];
          return (
            <label key={level}>
              {level}
              <select
                aria-label={level}
                required
                disabled={index > path.length}
                value={path[index] ?? ""}
                onChange={(event) =>
                  setPath(
                    event.target.value
                      ? [...path.slice(0, index), event.target.value]
                      : path.slice(0, index),
                  )
                }
              >
                <option value="">انتخاب کنید…</option>
                {values.map((value) => (
                  <option value={value} key={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      <div className="receiving-location-result">
        <span>موقعیت انتخاب‌شده</span>
        <strong>
          <bdi>{selected?.code ?? "—"}</bdi>
        </strong>
        {selected && (
          <span
            className={
              "receiving-badge " +
              (!selected.eligible
                ? "discrepancy"
                : selected.occupied
                  ? "receiving"
                  : "approved")
            }
          >
            {!selected.eligible
              ? "این ناحیه برای این قطعه مجاز نیست"
              : selected.occupied
                ? "اشغال · کنار کالای موجود"
                : "خالی"}
          </span>
        )}
      </div>
      <input
        type="hidden"
        name="locationId"
        value={selected?.eligible ? selected.id : ""}
      />
      {zones.length > 0 && (
        <div
          className="location-zones receiving-location-zones"
          aria-label="نقشه انبار"
        >
          {zones.map((zone) => {
            const cells = slots.filter((slot) => slot.path[0] === zone);
            const count = (/** @type {number} */ value) =>
              value.toLocaleString("fa-IR");
            return (
              <section
                className="location-zone"
                key={zone}
                data-selected={path[0] === zone}
              >
                <header>
                  <strong>
                    ناحیه <bdi>{zone}</bdi>
                  </strong>
                  <small>
                    {cells.some((slot) => slot.eligible)
                      ? count(cells.filter((slot) => !slot.occupied).length) +
                        " خالی از " +
                        count(cells.length)
                      : "برای این قطعه مجاز نیست"}
                  </small>
                </header>
                <div className="location-map">
                  {cells.map((slot) => (
                    <button
                      type="button"
                      key={slot.id}
                      disabled={!slot.eligible}
                      className={slot.occupied ? "occupied" : ""}
                      title={
                        slot.code + (slot.occupied ? " · اشغال" : " · خالی")
                      }
                      aria-pressed={selected?.id === slot.id}
                      onClick={() => setPath(slot.path)}
                    >
                      <bdi>{slot.code}</bdi>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
