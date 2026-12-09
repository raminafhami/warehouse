import "../catalog/master.css";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BarcodeLabel } from "../components/BarcodeLabel.jsx";
import { Icon } from "../components/Icon.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { groups, labels } from "../catalog/catalog.js";
import { CatalogEditor } from "../catalog/CatalogEditor.jsx";
import {
  catalogColumns,
  MasterTable,
  masterNumber,
} from "../catalog/MasterTable.jsx";
import { Versions } from "../catalog/Versions.jsx";
import { useOptions } from "../catalog/useOptions.js";

/** @typedef {import("../catalog/catalog.js").Entry} Entry */
const empty = /** @type {import("../catalog/catalog.js").EntryList} */ ({
  data: [],
  count: 0,
});
const emptyOverview =
  /** @type {{counts:Record<string,number>,finalChecks:{code:string,name:string}[]}} */ ({
    counts: {},
    finalChecks: [],
  });
const emptyZones =
  /** @type {{code:string,count:number,modelIds:string[],partTypeIds:string[]}[]} */ ([]);
const viewData = new Map([
  ["models", ["colors"]],
  ["skus", ["partTypes", "suppliers", "models"]],
  ["partTypes", ["units"]],
  ["stations", ["models", "tests"]],
  ["tests", ["partTypes"]],
  ["locations", ["models", "partTypes"]],
]);
const sectionTitles = {
  skus: "قطعات",
  partTypes: "انواع قطعه",
  stations: "ایستگاه‌های مونتاژ",
  tests: "تست‌های مرحله‌ای",
  locations: "موقعیت‌ها",
  suppliers: "تأمین‌کنندگان",
};

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function MasterPage({ profile }) {
  const [params, setParams] = useSearchParams();
  const group =
    groups.find((item) => item.key === params.get("tab")) ?? groups[0];
  const kindParam = params.get("kind") ?? "";
  const kind = group.kinds.includes(kindParam) ? kindParam : group.kinds[0];
  const [page, setPage] = useState(0);
  const [warehousePage, setWarehousePage] = useState(0);
  const [query, setQuery] = useState("");
  const [filterId, setFilter] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(
    /** @type {{kind:string,entry?:Entry}|null} */ (null),
  );
  const [selectedId, select] = useState("");
  const [warehouseId, setWarehouse] = useState("");
  const [label, setLabel] = useState(/** @type {Entry|null} */ (null));
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const overview = useResource("/master/overview", emptyOverview, revision);
  const isWarehouse = group.key === "warehouses";
  const listKind = isWarehouse ? "locations" : kind;
  const options = useOptions(viewData.get(listKind) ?? [], revision, false);
  const warehouses = useResource(
    isWarehouse
      ? "/master/warehouses?workspace=true&page=" + warehousePage
      : null,
    empty,
    revision,
  );
  const warehouse =
    warehouses.data.data.find((item) => item.id === warehouseId) ??
    warehouses.data.data[0];
  const zones = useResource(
    warehouse
      ? "/master/warehouse-zones?" +
          new URLSearchParams({ warehouseId: warehouse.id })
      : null,
    emptyZones,
    revision,
  );
  const stationModelId =
    listKind === "stations"
      ? filterId ||
        options.entries.models?.find((item) => item.active)?.id ||
        options.entries.models?.[0]?.id ||
        ""
      : "";
  const currentBom = useResource(
    stationModelId
      ? "/master/versions?" +
          new URLSearchParams({
            type: "bom",
            modelId: stationModelId,
            workspace: "true",
            size: "1",
          })
      : null,
    /** @type {{current?:import("../catalog/catalog.js").Revision}} */ ({}),
    revision,
  );
  const listQuery = new URLSearchParams({
    page: String(page),
    workspace: "true",
    ...(query ? { q: query } : {}),
  });
  if (warehouse) listQuery.set("parentId", warehouse.id);
  if (listKind === "skus" && filterId) listQuery.set("partTypeId", filterId);
  if (stationModelId) listQuery.set("modelId", stationModelId);
  const collection = useResource(
    !isWarehouse || warehouse ? "/master/" + listKind + "?" + listQuery : null,
    empty,
    revision,
  );
  const models = collection.data.data;
  const model =
    kind === "models"
      ? (models.find((item) => item.id === selectedId) ?? models[0])
      : undefined;
  const canCreate = profile.permissions.includes("master:create");
  const canEdit = profile.permissions.includes("master:edit");
  const canPrint = profile.permissions.includes("master:pdf");
  const columns = catalogColumns(
    listKind,
    options.entries,
    currentBom.data.current?.lines,
  );

  /** @param {{key:string,kinds:string[]}} next @param {string} [nextKind] */
  function change(next, nextKind) {
    setParams({
      ...(next.key === "models" ? {} : { tab: next.key }),
      ...(nextKind && nextKind !== next.kinds[0] ? { kind: nextKind } : {}),
    });
    setQuery("");
    setPage(0);
    setFilter("");
    select("");
    setError("");
  }
  /** @param {Entry} entry */
  async function toggle(entry) {
    setError("");
    try {
      await request("/master/" + entry.kind + "/" + entry.id, {
        method: "PATCH",
        body: { version: entry.version, active: !entry.active },
      });
      setRevision((value) => value + 1);
    } catch (issue) {
      setError(errorMessage(issue));
    }
  }
  async function print() {
    setPrinting(true);
    setError("");
    try {
      const filters = new URLSearchParams(listQuery);
      filters.delete("page");
      filters.set("all", "true");
      /** @type {import("../catalog/catalog.js").EntryList} */
      const output = await request(
        "/master/" + listKind + "/export?" + filters,
      );
      openReportPrintPreview({
        title:
          "گزارش اطلاعات پایه · " +
          (sectionTitles[
            /** @type {keyof typeof sectionTitles} */ (listKind)
          ] ?? group.title),
        context: [
          warehouse?.name,
          options.entries.models?.find((item) => item.id === stationModelId)
            ?.name,
          options.entries.partTypes?.find((item) => item.id === filterId)?.name,
          query,
        ]
          .filter((item) => Boolean(item))
          .map(String),
        headers: columns.map((column) => column.label),
        rows: output.data.map((row) =>
          columns.map((column) => column.value(row)),
        ),
      });
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setPrinting(false);
    }
  }
  /** @param {Entry} item */
  function rowActions(item) {
    const allowed =
      item.kind === "stations"
        ? profile.permissions.includes("master:settings")
        : canEdit;
    return (
      <>
        {allowed && ["models", "stations", "suppliers"].includes(item.kind) && (
          <button
            className="master-button small"
            onClick={() => setEditor({ kind: item.kind, entry: item })}
          >
            ویرایش
          </button>
        )}
        {canPrint && (
          <button
            className="master-button small"
            onClick={() => setLabel(item)}
          >
            بارکد
          </button>
        )}
        {allowed && (
          <button
            className="master-button small"
            aria-label={
              (item.active ? "غیرفعال‌سازی " : "فعال‌سازی ") + item.name
            }
            onClick={() => void toggle(item)}
          >
            {item.active ? "غیرفعال‌سازی" : "فعال‌سازی"}
          </button>
        )}
      </>
    );
  }
  const auxiliary = group.kinds.filter((item) => item !== group.kinds[0]);
  const filterOptions =
    listKind === "skus"
      ? options.entries.partTypes
      : listKind === "stations"
        ? options.entries.models
        : undefined;
  const search = ["skus", "partTypes", "locations"].includes(listKind);
  const title =
    sectionTitles[/** @type {keyof typeof sectionTitles} */ (listKind)] ??
    labels[listKind];
  const issue =
    error ||
    overview.error ||
    options.error ||
    warehouses.error ||
    zones.error ||
    collection.error ||
    currentBom.error;
  const modelColors = model?.data.colorIds
    ?.map(
      (/** @type {string} */ id) =>
        options.entries.colors?.find((item) => item.id === id)?.name,
    )
    .filter(Boolean)
    .join("، ");
  return (
    <div className="master-screen">
      <header className="page-header">
        <h1>مدیریت اطلاعات پایه</h1>
        {canPrint && (
          <button
            className="master-button small"
            disabled={
              printing ||
              collection.loading ||
              options.loading ||
              Boolean(collection.error)
            }
            onClick={() => void print()}
          >
            <Icon name="pdf" size={15} /> PDF
          </button>
        )}
      </header>
      <nav className="master-tabs" aria-label="اطلاعات پایه">
        {groups.map((item) => (
          <button
            key={item.key}
            aria-pressed={group.key === item.key}
            onClick={() => change(item)}
          >
            {item.title}
            {item.key !== "stations" &&
              overview.data.counts[item.kinds[0]] !== undefined && (
                <span>{masterNumber(overview.data.counts[item.kinds[0]])}</span>
              )}
          </button>
        ))}
      </nav>
      {issue && (
        <p className="master-error" role="alert">
          {issue}
        </p>
      )}
      {kind === "models" ? (
        <div className="master-split">
          <section className="panel master-card master-model-list">
            <header>
              <h2>گوشی‌ها</h2>
              {canCreate && (
                <button
                  className="master-button small primary"
                  onClick={() => setEditor({ kind })}
                >
                  + تعریف گوشی جدید
                </button>
              )}
            </header>
            <ul>
              {models.map((row) => (
                <li key={row.id}>
                  <button
                    aria-pressed={model?.id === row.id}
                    onClick={() => select(row.id)}
                  >
                    <span>
                      <strong>{row.name}</strong>
                      <span
                        className={"master-pill " + (row.active ? "on" : "")}
                      >
                        {row.active ? "فعال" : "غیرفعال"}
                      </span>
                    </span>
                    <small>
                      <bdi>{row.code}</bdi>
                    </small>
                    <small>
                      {[
                        row.data.memory,
                        row.data.colorIds
                          ?.map(
                            (/** @type {string} */ id) =>
                              options.entries.colors?.find(
                                (item) => item.id === id,
                              )?.name,
                          )
                          .filter(Boolean)
                          .join("، "),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
            {collection.data.count > 12 && (
              <Pagination
                page={page}
                count={collection.data.count}
                onPage={setPage}
              />
            )}
          </section>
          <div className="master-stack">
            {model ? (
              <>
                <section className="panel master-card master-model">
                  <header>
                    <div>
                      <h2>
                        {model.name} · <bdi>{model.code}</bdi>
                      </h2>
                      <p>برند {model.data.brand || "—"}</p>
                    </div>
                  </header>
                  <dl>
                    {[
                      ["نمایشگر", model.data.screen],
                      ["پردازنده", model.data.chipset],
                      ["حافظه", model.data.memory],
                      ["دوربین", model.data.camera],
                      ["باتری", model.data.battery],
                      ["سیستم‌عامل", model.data.os],
                      ["رنگ‌ها", modelColors],
                      ["اقلام جعبه", model.data.accessories?.join("، ")],
                      ...(model.data.specification
                        ? [["مشخصات فنی", model.data.specification]]
                        : []),
                      ...(model.data.imeiSlots === 1
                        ? [["تعداد IMEI", masterNumber(1)]]
                        : []),
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value || "—"}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
                <Versions
                  key={model.id}
                  model={model}
                  editable={canEdit}
                  actions={
                    canEdit && (
                      <button
                        className="master-button"
                        onClick={() => void toggle(model)}
                      >
                        {model.active ? "غیرفعال‌سازی مدل" : "فعال‌سازی مدل"}
                      </button>
                    )
                  }
                />
                <div className="master-aux">
                  {canEdit && (
                    <button
                      className="master-button small"
                      onClick={() => setEditor({ kind, entry: model })}
                    >
                      ویرایش مدل
                    </button>
                  )}
                  {canPrint && (
                    <button
                      className="master-button small"
                      onClick={() => setLabel(model)}
                    >
                      بارکد مدل
                    </button>
                  )}
                </div>
              </>
            ) : (
              <section className="panel master-empty">
                {collection.loading
                  ? "در حال دریافت مدل‌ها…"
                  : "مدلی ثبت نشده است."}
              </section>
            )}
          </div>
        </div>
      ) : (
        <>
          {isWarehouse && (
            <>
              <div className="master-warehouses">
                {warehouses.data.data.map((row) => (
                  <button
                    key={row.id}
                    aria-pressed={row.id === warehouse?.id}
                    onClick={() => {
                      setWarehouse(row.id);
                      setQuery("");
                      setPage(0);
                    }}
                  >
                    <span>
                      <strong>{row.name}</strong>
                      <bdi>{row.code}</bdi>
                    </span>
                    <small>
                      {masterNumber(row.workspace?.locationCount)} موقعیت
                      {row.data.purpose ? " · " + row.data.purpose : ""}
                    </small>
                  </button>
                ))}
              </div>
              {warehouses.data.count > 12 && (
                <Pagination
                  page={warehousePage}
                  count={warehouses.data.count}
                  onPage={setWarehousePage}
                />
              )}
              <section className="panel master-card">
                <header>
                  <div>
                    <h2>بخش‌بندی انبار</h2>
                    <p>کاربری انبار و محدودیت‌های ثبت‌شده برای موقعیت‌ها</p>
                  </div>
                  <div className="master-row-actions">
                    {warehouse && rowActions(warehouse)}
                    {canCreate && (
                      <button
                        className="master-button small"
                        onClick={() => setEditor({ kind: "warehouses" })}
                      >
                        تعریف انبار
                      </button>
                    )}
                  </div>
                </header>
                {zones.data.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "بخش",
                            "عنوان",
                            "کاربری",
                            "اقلام مجاز",
                            "تعداد موقعیت",
                          ].map((item) => (
                            <th key={item}>{item}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {zones.data.map((zone) => {
                          const names = [
                            ...(options.entries.partTypes ?? []),
                            ...(options.entries.models ?? []),
                          ]
                            .filter(
                              (item) =>
                                zone.partTypeIds.includes(item.id) ||
                                zone.modelIds.includes(item.id),
                            )
                            .map((item) => item.name);
                          return (
                            <tr key={zone.code}>
                              <td>
                                <bdi className="master-code">{zone.code}</bdi>
                              </td>
                              <td>
                                بخش <bdi>{zone.code}</bdi>
                              </td>
                              <td>{warehouse?.data.purpose || "—"}</td>
                              <td>{names.join("، ") || "همه"}</td>
                              <td>{masterNumber(zone.count)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="master-empty">
                    موقعیتی برای این انبار ثبت نشده است.
                  </p>
                )}
              </section>
            </>
          )}
          <section className="panel master-card">
            <header>
              <div>
                {listKind !== "skus" && <h2>{title}</h2>}
                {filterOptions && (
                  <div
                    className="master-segments"
                    role="group"
                    aria-label={listKind === "skus" ? "نوع قطعه" : "مدل گوشی"}
                  >
                    {listKind === "skus" && (
                      <button
                        aria-pressed={!filterId}
                        onClick={() => {
                          setFilter("");
                          setPage(0);
                        }}
                      >
                        همه
                      </button>
                    )}
                    {filterOptions.map((item) => (
                      <button
                        aria-pressed={
                          (listKind === "stations"
                            ? stationModelId
                            : filterId) === item.id
                        }
                        key={item.id}
                        onClick={() => {
                          setFilter(item.id);
                          setPage(0);
                        }}
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="toolbar">
                {search && (
                  <input
                    className="master-search"
                    aria-label="جست‌وجوی نام یا کد"
                    placeholder={
                      listKind === "skus"
                        ? "جست‌وجوی کد، عنوان یا تأمین‌کننده"
                        : "جست‌وجوی نام یا کد"
                    }
                    maxLength={100}
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setPage(0);
                    }}
                  />
                )}
                {canCreate && (!isWarehouse || warehouse) && (
                  <button
                    className="master-button small primary"
                    onClick={() => setEditor({ kind: listKind })}
                  >
                    +{" "}
                    {listKind === "suppliers"
                      ? "تأمین‌کننده جدید"
                      : listKind === "locations"
                        ? "تعریف موقعیت"
                        : "تعریف " + labels[listKind]}
                  </button>
                )}
              </div>
            </header>
            <MasterTable
              rows={collection.data.data}
              columns={columns}
              actions={rowActions}
            />
            {collection.loading ? (
              <p className="master-empty" role="status">
                در حال دریافت…
              </p>
            ) : (
              !collection.data.count && (
                <p className="master-empty">رکوردی پیدا نشد.</p>
              )
            )}
            {collection.data.count > 12 && (
              <Pagination
                page={page}
                count={collection.data.count}
                onPage={setPage}
              />
            )}
          </section>
          {kind === "tests" && (
            <section className="panel master-card">
              <header>
                <h2>چک‌لیست کنترل کیفیت نهایی</h2>
              </header>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>کد</th>
                      <th>عنوان تست</th>
                      <th>نتایج مجاز</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.data.finalChecks.map((item) => (
                      <tr key={item.code}>
                        <td>
                          <bdi>{item.code}</bdi>
                        </td>
                        <td>{item.name}</td>
                        <td>قبول / رد</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
      {!isWarehouse && auxiliary.length > 0 && (
        <div className="master-aux">
          {kind === "models" && (
            <input
              className="master-search"
              aria-label="جست‌وجوی مدل"
              placeholder="جست‌وجوی مدل"
              maxLength={100}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
                select("");
              }}
            />
          )}
          <button
            type="button"
            className="master-button small"
            aria-pressed={kind === group.kinds[0]}
            onClick={() => change(group)}
          >
            {labels[group.kinds[0]]}
          </button>
          {auxiliary.map((item) => (
            <button
              type="button"
              className="master-button small"
              key={item}
              aria-pressed={kind === item}
              onClick={() => change(group, item)}
            >
              {labels[item]}
            </button>
          ))}
        </div>
      )}
      {editor && (
        <CatalogEditor
          kind={editor.kind}
          entry={editor.entry}
          parentId={warehouse?.id}
          allowInitialBom={canEdit}
          onClose={() => setEditor(null)}
          onSave={(id) => {
            if (editor.kind === "models") select(id);
            if (editor.kind === "warehouses") setWarehouse(id);
            if (editor.kind === "locations" && !editor.entry && canPrint) {
              /** @type {Promise<Entry>} */
              const created = request("/master/locations/" + id);
              void created
                .then(setLabel)
                .catch((issue) => setError(errorMessage(issue)));
            }
            setEditor(null);
            setError("");
            setRevision((value) => value + 1);
          }}
        />
      )}
      {label && (
        <BarcodeLabel
          title={label.name}
          code={label.code}
          src={"/api/v1/master/" + label.kind + "/" + label.id + "/barcode"}
          onClose={() => setLabel(null)}
        />
      )}
    </div>
  );
}
