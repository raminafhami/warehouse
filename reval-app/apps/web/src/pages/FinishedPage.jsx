import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { Icon } from "../components/Icon.jsx";
import { assemblyDate } from "../assembly/api.js";
import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { BarcodeLabel } from "../components/BarcodeLabel.jsx";
import { FormDialog } from "../components/FormDialog.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { StatusStrip } from "../components/StatusStrip.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import "./TraceQuality.css";
import { useCommand } from "../request/useCommand.js";

const tabs = {
  packing: "کارتن‌بندی ۹تایی",
  stock: "موجودی",
  placement: "جانمایی انبار",
};
const statuses = { open: "باز", closed: "بسته", placed: "جانمایی‌شده" };
/** @typedef {{id:string,code:string,modelName:string,colorName:string,capacity:number,version:number,members:{unitId:string,unitCode:string,numbers:string[]}[],status:keyof typeof statuses,labelVersion?:number,locationName?:string,allocatedCount?:number,originalCount?:number,placedAt?:string}} Carton */
/** @typedef {{id:string,name:string}} Option */
/** @typedef {{modelId:string,colorId:string,modelName:string,colorName:string,count:number}} PackingGroup */

/** @param {{done:(id:string)=>void,close:()=>void,group:PackingGroup|null}} props */
function NewCarton({ done, close, group }) {
  const options = useResource(
    "/finished/options",
    /** @type {{warehouses:(Option&{canCreate:boolean})[],models:(Option&{colorIds:string[]})[],colors:Option[]}} */ ({
      warehouses: [],
      models: [],
      colors: [],
    }),
    0,
  );
  const [model, setModel] = useState(group?.modelId ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const command = useCommand();
  const colorIds =
    options.data.models.find((row) => row.id === model)?.colorIds ?? [];
  return (
    <FormDialog title="کارتن ۹تایی جدید" onClose={close}>
      <form
        className="page-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            /** @type {Carton} */
            const row = await command(
              "/finished/cartons",
              Object.fromEntries(new FormData(event.currentTarget)),
            );
            done(row.id);
          } catch (error) {
            setError(errorMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          انبار محصول{" "}
          <select name="warehouseId" required>
            <option value="">انتخاب کنید</option>
            {options.data.warehouses
              .filter((row) => row.canCreate)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          مدل{" "}
          <select
            name="modelId"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            required
          >
            <option value="">انتخاب کنید</option>
            {options.data.models.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          رنگ{" "}
          <select
            key={model + ":" + options.loading}
            name="colorId"
            defaultValue={model === group?.modelId ? group.colorId : ""}
            required
          >
            <option value="">انتخاب کنید</option>
            {options.data.colors
              .filter((row) => colorIds.includes(row.id))
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
        {(error || options.error) && (
          <p role="alert">{error || options.error}</p>
        )}
        {!options.loading &&
          !options.data.warehouses.some((row) => row.canCreate) && (
            <p>انبار محصول مجاز تعریف نشده است.</p>
          )}
        <div className="toolbar">
          <button disabled={busy || options.loading}>ایجاد کارتن</button>
          <button type="button" onClick={close}>
            بستن
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

/** @param {{canCreate:boolean,pdf?:boolean}} props */
export function FinishedPage({ canCreate, pdf }) {
  const [by, setBy] = useState("code"),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [open, setOpen] = useState(false);
  const [group, setGroup] = useState(/** @type {PackingGroup|null} */ (null));
  const [params, setParams] = useSearchParams();
  const selectedTab = params.get("tab");
  const tab =
    selectedTab === "map"
      ? "placement"
      : selectedTab === "stock" || selectedTab === "placement"
        ? selectedTab
        : "packing";
  const [revision, reload] = useState(0);
  const [printError, setPrintError] = useState("");
  const navigate = useNavigate();
  const ready = useResource(
    "/finished/packing-queue",
    /** @type {PackingGroup[]} */ ([]),
    revision,
  );
  const record = useResource(
    "/finished/cartons?" +
      new URLSearchParams({ tab, by, q: query, page: String(page) }),
    /** @type {{items:Carton[],count:number,canPrint:boolean}} */ ({
      items: [],
      count: 0,
      canPrint: false,
    }),
    revision,
  );
  const summary = useResource(
    "/finished/stock-summary",
    /** @type {{models:{_id:string,name:string,count:number,cartons:number}[],pending:number}} */ ({
      models: [],
      pending: 0,
    }),
    revision,
  );
  const selectedId = params.get("carton") ?? record.data.items[0]?.id;
  const number = (/** @type {number} */ value) => value.toLocaleString("fa-IR");
  const waiting = ready.data.reduce((sum, item) => sum + item.count, 0);
  const placed = summary.data.models.reduce(
    (sum, item) => sum + item.cartons,
    0,
  );
  async function print() {
    setPrintError("");
    try {
      /** @type {{items:Carton[],count:number}} */
      const report = await request(
        "/finished/cartons?" +
          new URLSearchParams({
            tab: "stock",
            print: "true",
            by,
            q: tab === "stock" ? query : "",
          }),
      );
      openReportPrintPreview({
        title: "گزارش موجودی انبار محصول نهایی",
        headers: ["کارتن", "مدل", "رنگ", "موجود", "محل", "جانمایی"],
        context: report.count > report.items.length ? ["۵۰۰ ردیف اخیر"] : [],
        rows: report.items.map((row) => [
          row.code,
          row.modelName,
          row.colorName,
          number(row.members.length) +
            " از " +
            number(row.originalCount ?? row.capacity),
          row.locationName ?? "—",
          assemblyDate(row.placedAt),
        ]),
      });
    } catch (error) {
      setPrintError(errorMessage(error));
    }
  }
  return (
    <div className="page-stack qc-reference">
      <header className="page-header">
        <h1>انبار محصول نهایی</h1>
        {pdf && (
          <button className="trace-output" onClick={() => void print()}>
            <Icon name="pdf" /> PDF
          </button>
        )}
      </header>
      {(printError || summary.error) && (
        <p role="alert">{printError || summary.error}</p>
      )}
      <StatusStrip
        items={[
          ...summary.data.models.map((row) => ({
            label: "موجود · " + row.name,
            value: row.count,
          })),
          {
            label: "جعبه منتظر کارتن‌بندی",
            value: ready.loading || ready.error ? undefined : waiting,
          },
          {
            label: "کارتن باز / منتظر جانمایی",
            value:
              summary.loading || summary.error
                ? undefined
                : summary.data.pending,
          },
        ]}
      />
      <div className="tabs">
        {Object.entries(tabs).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={key === tab}
            onClick={() => {
              setParams(key === "packing" ? {} : { tab: key });
              setPage(0);
            }}
          >
            {label}
            {key !== "placement" && (
              <span className="tab-count">
                {number(
                  key === "stock" ? placed : waiting + summary.data.pending,
                )}
              </span>
            )}
          </button>
        ))}
      </div>
      {tab === "placement" && <FinishedWarehouseMap revision={revision} />}
      <div className={tab === "packing" ? "split-detail" : undefined}>
        <div className="page-stack">
          {tab === "packing" && (
            <section className="panel">
              <header className="panel-heading">
                <h2>جعبه‌های آماده کارتن‌بندی</h2>
              </header>
              {ready.loading && (
                <p className="panel-pad" role="status">
                  در حال دریافت صف…
                </p>
              )}
              {ready.error && (
                <p className="panel-pad" role="alert">
                  {ready.error}
                </p>
              )}
              {!ready.loading && !ready.error && !ready.data.length && (
                <p className="panel-pad">جعبه‌ای در انتظار کارتن‌بندی نیست.</p>
              )}
              <ul className="record-list">
                {ready.data.map((item) => (
                  <li
                    className="record-static"
                    key={item.modelId + ":" + item.colorId}
                  >
                    <strong>{item.modelName}</strong>
                    <span className="badge warn">
                      {item.count.toLocaleString("fa")} جعبه
                    </span>
                    <small>{item.colorName}</small>
                    {canCreate && (
                      <button
                        className="record-action"
                        onClick={() => {
                          setGroup(item);
                          setOpen(true);
                        }}
                      >
                        کارتن جدید
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="panel panel-pad page-stack">
            <h2>{tab === "packing" ? "کارتن‌های در جریان" : tabs[tab]}</h2>
            <div className="toolbar">
              <label>
                جستجو بر اساس{" "}
                <select
                  value={by}
                  onChange={(event) => {
                    setBy(event.target.value);
                    setPage(0);
                  }}
                >
                  <option value="code">کارتن</option>
                  <option value="imei">IMEI</option>
                </select>
              </label>
              <label>
                عبارت جستجو{" "}
                <input
                  dir="ltr"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(0);
                  }}
                />
              </label>
              {tab === "packing" && canCreate && (
                <button
                  onClick={() => {
                    setGroup(null);
                    setOpen(true);
                  }}
                >
                  کارتن ۹تایی جدید
                </button>
              )}
            </div>
            {record.error && <p role="alert">{record.error}</p>}
            {!record.loading && !record.data.count && <p>کارتنی پیدا نشد.</p>}
            {tab === "packing" && (
              <ul className="record-list">
                {record.data.items.map((row) => (
                  <li key={row.id}>
                    <Link
                      to={"?carton=" + row.id}
                      aria-current={selectedId === row.id ? "true" : undefined}
                    >
                      <bdi>{row.code}</bdi>
                      <span className="badge">
                        {row.members.length.toLocaleString("fa-IR")} از{" "}
                        {row.capacity.toLocaleString("fa-IR")}
                      </span>
                      <small>
                        {row.modelName} · {row.colorName}
                      </small>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {tab !== "packing" && (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>کارتن</th>
                      <th>مدل</th>
                      <th>رنگ</th>
                      <th>موجود</th>
                      {tab === "stock" && <th>آزاد / تخصیص‌یافته</th>}
                      <th>وضعیت</th>
                      <th>موقعیت</th>
                      <th>جانمایی</th>
                    </tr>
                  </thead>
                  <tbody>
                    {record.data.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link to={"/finished/cartons/" + row.id}>
                            {row.code}
                          </Link>
                        </td>
                        <td>{row.modelName}</td>
                        <td>{row.colorName}</td>
                        <td>
                          {number(row.members.length)} از{" "}
                          {number(row.originalCount ?? row.capacity)}
                        </td>
                        {tab === "stock" && (
                          <td>
                            {row.members.length - (row.allocatedCount ?? 0)} /{" "}
                            {row.allocatedCount ?? 0}
                          </td>
                        )}
                        <td>{statuses[row.status]}</td>
                        <td>{row.locationName ?? "—"}</td>
                        <td>{assemblyDate(row.placedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {record.data.count > 12 && (
              <Pagination
                reference
                page={page}
                count={record.data.count}
                onPage={setPage}
              />
            )}
          </section>
        </div>
        {tab === "packing" &&
          (selectedId ? (
            <CartonDetail
              key={selectedId}
              selectedId={selectedId}
              onUpdated={() => reload((value) => value + 1)}
            />
          ) : (
            <section className="panel detail-placeholder">
              {record.loading
                ? "در حال دریافت کارتن‌ها…"
                : "برای اسکن جعبه‌ها یک کارتن را انتخاب یا ایجاد کنید."}
            </section>
          ))}
      </div>
      {open && (
        <NewCarton
          group={group}
          close={() => setOpen(false)}
          done={(id) => {
            setOpen(false);
            reload((value) => value + 1);
            void navigate("/finished?carton=" + id);
          }}
        />
      )}
    </div>
  );
}

/** @param {{revision:number}} props */
function FinishedWarehouseMap({ revision }) {
  const map = useResource(
    "/finished/warehouse-map",
    /** @type {{warehouses:Option[],locations:{id:string,code:string,parentId:string}[],cartons:{id:string,code:string,locationId:string,count:number,modelName:string,colorName:string}[]}} */ ({
      warehouses: [],
      locations: [],
      cartons: [],
    }),
    revision,
  );
  const [warehouseId, setWarehouse] = useState("");
  const [positionId, setPosition] = useState("");
  const warehouse =
    map.data.warehouses.find((row) => row.id === warehouseId) ??
    map.data.warehouses[0];
  const positions = map.data.locations.filter(
    (row) => row.parentId === warehouse?.id,
  );
  const selected = positions.find((row) => row.id === positionId);
  const grouped = new Map(/** @type {[string,typeof positions][]} */ ([]));
  for (const row of positions) {
    const key = row.code.split("-")[0];
    const zone = grouped.get(key) ?? [];
    zone.push(row);
    grouped.set(key, zone);
  }
  return (
    <section className="panel panel-pad page-stack">
      <h2>نقشه جانمایی انبار محصول</h2>
      {map.error && <p role="alert">{map.error}</p>}
      {map.loading && <p role="status">در حال بارگیری نقشه…</p>}
      {!map.loading && !map.error && !positions.length && (
        <p>موقعیتی برای این انبار تعریف نشده است.</p>
      )}
      {map.data.warehouses.length > 1 && (
        <div className="chips">
          {map.data.warehouses.map((row) => (
            <button
              key={row.id}
              aria-pressed={warehouse?.id === row.id}
              onClick={() => {
                setWarehouse(row.id);
                setPosition("");
              }}
            >
              {row.name}
            </button>
          ))}
        </div>
      )}
      <div className="location-zones">
        {[...grouped].map(([zone, cells]) => (
          <section key={zone} className="location-zone">
            <h3>
              ناحیه <bdi>{zone}</bdi>
            </h3>
            <div className="location-map">
              {cells.map((position) => {
                const count = map.data.cartons.filter(
                  (row) => row.locationId === position.id,
                ).length;
                return (
                  <button
                    key={position.id}
                    className={count ? "occupied" : ""}
                    aria-pressed={selected?.id === position.id}
                    onClick={() =>
                      setPosition(
                        selected?.id === position.id ? "" : position.id,
                      )
                    }
                  >
                    <bdi>{position.code}</bdi>
                    <small>
                      {count
                        ? count.toLocaleString("fa-IR") + " کارتن"
                        : "خالی"}
                    </small>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {selected && (
        <section>
          <h3>
            کارتن‌های موقعیت <bdi>{selected.code}</bdi>
          </h3>
          <ul className="record-list">
            {map.data.cartons
              .filter((row) => row.locationId === selected.id)
              .map((row) => (
                <li key={row.id}>
                  <Link to={"/finished/cartons/" + row.id}>
                    <bdi>{row.code}</bdi>
                    <small>
                      {row.modelName} · {row.colorName} ·{" "}
                      {row.count.toLocaleString("fa-IR")} گوشی
                    </small>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      )}
    </section>
  );
}

/** @param {{selectedId?:string,onUpdated?:()=>void}} props */
export function CartonDetail({ selectedId, onUpdated }) {
  const { id: routeId } = useParams();
  const path = "/finished/cartons/" + (selectedId ?? routeId);
  const [revision, reload] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState(false),
    [placing, setPlacing] = useState(false);
  const command = useCommand();
  const {
    data,
    error: loadError,
    loading,
  } = useResource(
    path,
    /** @type {{carton:Carton,locations:(Option&{code:string})[],access:Record<"scan"|"remove"|"label"|"close"|"place",boolean>}|null} */ (
      null
    ),
    revision,
  );
  if (!data)
    return (
      <p role={loadError ? "alert" : "status"}>
        {loadError || "در حال دریافت کارتن…"}
      </p>
    );
  const { carton, access, locations } = data,
    blocked = busy || loading;
  /** @param {string} action @param {object} values */
  async function save(action, values) {
    if (blocked) return false;
    setBusy(true);
    setError("");
    try {
      await command(path + "/" + action, {
        version: carton.version,
        ...values,
      });
      reload((value) => value + 1);
      onUpdated?.();
      return true;
    } catch (error) {
      setError(errorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** @param {string} action @param {import("react").FormEvent<HTMLFormElement>} event */
  async function submit(action, event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await save(action, Object.fromEntries(new FormData(form)))) {
      form.reset();
      if (action === "place") setPlacing(false);
    }
  }
  const open = carton.status === "open",
    full = carton.members.length === carton.capacity;
  return (
    <div className="page-stack">
      <h1>کارتن محصول · {carton.code}</h1>
      {!selectedId && <Link to="/finished">انبار محصول</Link>}
      <section className="panel panel-pad page-stack">
        <p>
          {carton.modelName} · {carton.colorName} · {statuses[carton.status]} ·{" "}
          {carton.members.length} از {carton.capacity}
        </p>
        {carton.locationName && <p>موقعیت فعلی {carton.locationName}</p>}
        {(error || loadError) && !placing && (
          <p role="alert">{error || loadError}</p>
        )}
        {open && access.scan && (
          <>
            <h2>۱. اسکن جعبه‌ها</h2>
            <ol className="carton-slots" aria-label="ظرفیت کارتن">
              {Array.from({ length: carton.capacity }, (_, index) => (
                <li key={index} data-filled={index < carton.members.length}>
                  {(index + 1).toLocaleString("fa")}
                </li>
              ))}
            </ol>
            <form
              className="toolbar carton-scan"
              onSubmit={(event) => void submit("scan", event)}
            >
              <label>
                بارکد جعبهٔ گوشی <input name="code" required dir="ltr" />
              </label>
              <button className="primary" disabled={blocked || full}>
                افزودن
              </button>
            </form>
          </>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>IMEI1</th>
                <th>IMEI2</th>
                {open && access.remove && <th>عملیات</th>}
              </tr>
            </thead>
            <tbody>
              {carton.members.map((row, index) => (
                <tr key={row.unitId}>
                  <td title={row.unitCode}>
                    {(index + 1).toLocaleString("fa")}
                  </td>
                  <td dir="ltr">{row.numbers[0]}</td>
                  <td dir="ltr">{row.numbers[1] ?? "—"}</td>
                  {open && access.remove && (
                    <td>
                      <button
                        disabled={blocked}
                        onClick={() =>
                          void save("remove", { unitId: row.unitId })
                        }
                      >
                        خارج کردن
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {access.label && (carton.labelVersion || (open && full)) && (
          <button
            disabled={blocked}
            onClick={async () => {
              if (carton.labelVersion || (await save("label", {})))
                setPreview(true);
            }}
          >
            {carton.labelVersion
              ? "نمایش و چاپ مجدد برچسب کارتن"
              : "صدور و چاپ برچسب کارتن"}
          </button>
        )}
        {open && access.close && carton.labelVersion && (
          <form
            className="toolbar"
            onSubmit={(event) => void submit("close", event)}
          >
            <label>
              اسکن برچسب کارتن <input required name="code" dir="ltr" />
            </label>
            <button disabled={blocked}>بستن کارتن</button>
          </form>
        )}
        {!open && access.place && (
          <button onClick={() => setPlacing(true)}>
            {carton.status === "placed" ? "جابه‌جایی کارتن" : "جانمایی کارتن"}
          </button>
        )}
      </section>
      {placing && (
        <FormDialog
          title={
            (carton.status === "placed" ? "جابه‌جایی " : "جانمایی ") +
            carton.code
          }
          onClose={() => setPlacing(false)}
        >
          <form
            className="page-stack"
            onSubmit={(event) => void submit("place", event)}
          >
            <label>
              موقعیت مقصد{" "}
              <select name="locationId" required>
                <option value="">انتخاب کنید</option>
                {locations.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name} · {row.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              اسکن موقعیت <input required name="code" dir="ltr" />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="toolbar">
              <button disabled={blocked}>ثبت موقعیت</button>
              <button type="button" onClick={() => setPlacing(false)}>
                بستن
              </button>
            </div>
          </form>
        </FormDialog>
      )}
      {preview && carton.labelVersion && (
        <BarcodeLabel
          title="برچسب کارتن محصول"
          code={carton.code}
          src={"/api/v1" + path + "/label"}
          packing={{
            kind: "master",
            model: carton.modelName,
            color: carton.colorName,
            codes: carton.members.map((row) => row.numbers[0]),
            footnote: carton.members.length.toLocaleString("fa-IR") + " گوشی",
          }}
          onClose={() => setPreview(false)}
        />
      )}
    </div>
  );
}
