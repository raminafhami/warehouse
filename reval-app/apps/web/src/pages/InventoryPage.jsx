import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FormDialog } from "../components/FormDialog.jsx";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useResource } from "../components/useResource.js";
import { InventoryAction } from "../inventory/InventoryAction.jsx";
import { InventoryMap } from "../inventory/InventoryMap.jsx";
import {
  accountLabels,
  clock,
  inventoryNumber as number,
} from "../inventory/api.js";
import { errorMessage, request } from "../request/identity.js";
import "../inventory/inventory.css";

/** @typedef {import("../inventory/api.js").Balance} Balance */
/** @typedef {import("../inventory/api.js").Pallet} Pallet */
/** @typedef {import("../inventory/api.js").Movement} Movement */
/** @typedef {import("../inventory/InventoryAction.jsx").Action} Action */
/** @typedef {import("../handover/api.js").Item & {stockSource:"custody",consumed?:string,skuName?:string,specification?:string,initialQuantity?:string,allocatedQuantity?:string,returnedQuantity?:string,defectiveQuantity?:string,palletCode?:string,shipmentCode?:string,supplierName?:string,lot?:string}} Custody */
/** @typedef {Balance|Custody} Stock */
/** @typedef {{parts:{id:string,code:string,name:string,warehouse:string,transit:string,line:string,minimum:number,low:boolean}[],suppliers:{id:string,name:string,cartons:number,warehouse:string,line:string}[]}} Summary */

const tabs = [
  ["map", "نقشه جانمایی"],
  ["cartons", "کارتن‌ها"],
  ["summary", "خلاصه بر اساس قطعه و تأمین‌کننده"],
  ["pallets", "پالت‌ها و جانمایی"],
  ["moves", "تاریخچه گردش"],
  ["adjust", "اصلاحات موجودی"],
];
const scopes = [
  ["", "همه"],
  ["storage", "انبار"],
  ["transit", "در راه"],
  ["production", "در اختیار تولید"],
  ["quarantine", "قرنطینه"],
];
const empty = /** @type {{data:(Stock|Pallet|Movement)[],count:number}} */ ({
  data: [],
  count: 0,
});
const choices = /** @type {import("../inventory/api.js").Choice[]} */ ([]);
const noSummary = /** @type {Summary} */ ({ parts: [], suppliers: [] });
const noOverview =
  /** @type {Partial<{warehouse:string,transit:string,line:string,quarantine:string,warehouseCartons:number,cartons:number,pallets:number,moves:number,adjustments:number}>} */ ({});

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function InventoryPage({ profile }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab = tabs.find(([key]) => key === requested)?.[0] ?? "map";
  const [page, setPage] = useState(0);
  const [scope, setScope] = useState("");
  const [part, setPart] = useState("");
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [action, setAction] = useState(/** @type {Action|null} */ (null));
  const [selected, setSelected] = useState(
    /** @type {Stock|Pallet|null} */ (null),
  );

  const options = useResource("/inventory/options?map=true", choices, revision);
  const stats = useResource("/inventory/overview", noOverview, revision);
  const warehouses = options.data
    .filter(
      (item) =>
        item.kind === "warehouses" &&
        ((item.purpose !== "defects" && item.purpose !== "finished") ||
          profile.permissions.includes(item.purpose + ":view")),
    )
    .sort((a, b) => warehouseOrder(a.purpose) - warehouseOrder(b.purpose));
  const locations = options.data.filter((item) => item.kind === "locations");
  const parts = options.data.filter((item) => item.kind === "partTypes");
  const filters = new URLSearchParams({
    placed: "true",
    ...(scope ? { account: scope } : {}),
    ...(part ? { partTypeId: part } : {}),
    ...(search ? { q: search.trim() } : {}),
  });
  const pager = new URLSearchParams({ page: String(page) });
  const listPath =
    tab === "cartons"
      ? "/inventory/carton-stock?" + filters + "&" + pager
      : tab === "pallets"
        ? "/inventory/pallets?" + pager
        : tab === "moves" || tab === "adjust"
          ? "/inventory/ledger?" +
            pager +
            (tab === "adjust" ? "&adjustments=true" : "")
          : null;
  const entries = useResource(listPath, empty, revision);
  const summary = useResource(
    tab === "summary" ? "/inventory/stock-summary" : null,
    noSummary,
    revision,
  );
  const canMove = profile.permissions.includes("inventory:transfer");
  const canAdjust =
    profile.roleId === "whManager" &&
    profile.permissions.includes("inventory:edit");
  const canTrace = profile.permissions.includes("trace:view");
  const canPrint = profile.permissions.includes("inventory:pdf");
  const records = stats.data;
  /** @type {Record<string,number|undefined>} */
  const counts = {
    cartons: records.cartons,
    pallets: records.pallets,
    moves: records.moves,
    adjust: records.adjustments,
  };
  const moveLocations = locations.filter((item) =>
    warehouses.some(
      (warehouse) =>
        warehouse.id === item.parentId &&
        warehouse.purpose !== "finished" &&
        warehouse.purpose !== "defects",
    ),
  );

  async function print() {
    try {
      setError("");
      /** @type {{data:Stock[]}} */
      const result = await request(
        "/inventory/carton-stock/export?" + filters + "&all=true",
      );
      openReportPrintPreview({
        title: "گزارش موجودی کارتن‌ها",
        context: [
          "محدوده " + (scopes.find(([key]) => key === scope)?.[1] ?? "همه"),
          "قطعه " + (parts.find((item) => item.id === part)?.name ?? "همه"),
          ...(search ? ["جست‌وجو " + search] : []),
        ],
        headers: [
          "کارتن",
          "پالت",
          "قطعه",
          "تأمین‌کننده",
          "محل",
          "اولیه",
          "اختصاص‌یافته",
          "معیوب/قرنطینه",
          "برگشتی",
          "باقی‌مانده",
        ],
        rows: result.data.map((item) => [
          item.cartonCode,
          item.palletCode ?? "—",
          item.skuName ?? item.skuCode,
          item.supplierName ?? "—",
          "account" in item
            ? (item.locationCode ?? accountLabels[item.account])
            : (item.lineName ?? "—"),
          item.initialQuantity ?? "—",
          item.allocatedQuantity ?? "—",
          "account" in item && item.account === "quarantine"
            ? item.quantity
            : (item.defectiveQuantity ?? "—"),
          item.returnedQuantity ?? "—",
          stockAmount(item, scope),
        ]),
      });
    } catch (issue) {
      setError(errorMessage(issue));
    }
  }
  /** @param {Movement} item */
  async function reverse(item) {
    try {
      /** @type {Balance} */
      const carton = await request("/inventory/cartons/" + item.cartonId);
      setAction({ kind: "reverse", carton, reversesId: item.id });
    } catch (issue) {
      setError(errorMessage(issue));
    }
  }
  /** @param {string} key */
  function selectTab(key) {
    setParams(key === "map" ? {} : { tab: key });
    setPage(0);
    setError("");
    setNotice("");
  }

  return (
    <div className="inventory-screen">
      <header className="page-header">
        <h1>موجودی، جانمایی و گردش کالا</h1>
        {canPrint && (
          <button
            className="inventory-button small"
            onClick={() => void print()}
          >
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 2h9l5 5v15H6zM14 2v6h6M9 15h1.5a1.5 1.5 0 0 0 0-3H9v5M14 12v5M14 12h2M14 14.5h1.5" />
            </svg>{" "}
            PDF
          </button>
        )}
      </header>
      <dl className="panel inventory-overview">
        {[
          {
            title: "موجودی انبار مواد اولیه",
            value: records.warehouse,
            hint:
              records.warehouseCartons === undefined
                ? "—"
                : number(records.warehouseCartons) + " کارتن",
            tone: "",
          },
          {
            title: "در راه خط (حواله باز)",
            value: records.transit,
            hint: "منتظر تأیید دریافت",
            tone: "warn",
          },
          {
            title: "در اختیار تولید",
            value: records.line,
            hint: "قابل‌برداشت برای سبد",
            tone: "ok",
          },
          {
            title: "قرنطینه",
            value: records.quarantine,
            hint: "غیرقابل برداشت",
            tone: "bad",
          },
        ].map((item) => (
          <div key={item.title}>
            <dt>{item.title}</dt>
            <dd className={item.tone}>{number(item.value)}</dd>
            <dd>{item.hint}</dd>
          </div>
        ))}
      </dl>
      <div className="inventory-tabs" role="tablist" aria-label="موجودی انبار">
        {tabs.map(([key, label]) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
          >
            {label}
            {counts[key] !== undefined && (
              <span className="inventory-tab-count">{number(counts[key])}</span>
            )}
          </button>
        ))}
      </div>
      {(error || options.error || stats.error) && (
        <p className="panel-pad" role="alert">
          {error || options.error || stats.error}
        </p>
      )}
      {notice && (
        <p className="panel-pad" role="status">
          {notice}
        </p>
      )}
      {tab === "map" &&
        (options.loading ? (
          <p role="status">در حال دریافت نقشه…</p>
        ) : (
          <InventoryMap
            warehouses={warehouses}
            locations={locations}
            revision={revision}
          />
        ))}
      {tab === "summary" &&
        (summary.loading ? (
          <p role="status">در حال دریافت موجودی…</p>
        ) : summary.error ? (
          <p role="alert">{summary.error}</p>
        ) : (
          <SummaryTables data={summary.data} />
        ))}
      {listPath && (
        <section className="panel inventory-table">
          {tab === "cartons" && (
            <header className="panel-heading inventory-carton-tools">
              <div className="inventory-chips" aria-label="محدوده موجودی">
                {scopes.map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={scope === key}
                    onClick={() => {
                      setScope(key);
                      setPage(0);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="inventory-carton-filters">
                <select
                  aria-label="نوع قطعه"
                  value={part}
                  onChange={(event) => {
                    setPart(event.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">همه قطعات</option>
                  {parts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="جست‌وجوی کارتن"
                  placeholder="کارتن، کد کالا یا موقعیت"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(0);
                  }}
                />
              </div>
            </header>
          )}
          {(tab === "moves" || tab === "adjust") && (
            <header className="panel-heading">
              <h2>
                {tab === "moves"
                  ? "تاریخچه گردش و جابه‌جایی"
                  : "اصلاحات موجودی"}
              </h2>
            </header>
          )}
          {entries.loading ? (
            <p className="inventory-empty" role="status">
              در حال دریافت موجودی…
            </p>
          ) : entries.error ? (
            <p className="inventory-empty" role="alert">
              {entries.error}
            </p>
          ) : !entries.data.count ? (
            <p className="inventory-empty">
              {tab === "adjust" ? "اصلاحی ثبت نشده است." : "موردی یافت نشد."}
            </p>
          ) : (
            <div className="table-scroll">
              {tab === "cartons" ? (
                <Cartons
                  rows={/** @type {Stock[]} */ (entries.data.data)}
                  scope={scope}
                  onSelect={setSelected}
                />
              ) : tab === "pallets" ? (
                <Pallets
                  rows={/** @type {Pallet[]} */ (entries.data.data)}
                  onSelect={setSelected}
                />
              ) : (
                <History
                  rows={/** @type {Movement[]} */ (entries.data.data)}
                  adjustments={tab === "adjust"}
                  onReverse={canAdjust ? reverse : undefined}
                />
              )}
            </div>
          )}
          {entries.data.count > 12 && (
            <div className="inventory-pager">
              <span>
                {number(page * 12 + 1)}–
                {number(Math.min(page * 12 + 12, entries.data.count))} از{" "}
                {number(entries.data.count)}
              </span>
              <div>
                <button
                  className="inventory-button small"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  قبلی
                </button>
                <span>
                  صفحه {number(page + 1)} از{" "}
                  {number(Math.ceil(entries.data.count / 12))}
                </span>
                <button
                  className="inventory-button small"
                  disabled={(page + 1) * 12 >= entries.data.count}
                  onClick={() => setPage(page + 1)}
                >
                  بعدی
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      {selected && !action && (
        <StockDetails
          item={selected}
          scope={scope}
          locations={moveLocations}
          canMove={canMove}
          canAdjust={canAdjust}
          canTrace={canTrace}
          onAction={setAction}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            setRevision((value) => value + 1);
            setNotice("عملیات موجودی ثبت شد.");
          }}
        />
      )}
      {action && (
        <InventoryAction
          action={action}
          locations={moveLocations}
          onClose={() => setAction(null)}
          onSaved={() => {
            setAction(null);
            setSelected(null);
            setRevision((value) => value + 1);
            setError("");
            setNotice("عملیات موجودی ثبت شد.");
          }}
        />
      )}
    </div>
  );
}

/** @param {string|undefined} purpose */
function warehouseOrder(purpose) {
  const sort = [
    "receiving",
    "materials",
    "raw",
    "quarantine",
    "defects",
    "finished",
  ];
  const key = purpose ? sort.indexOf(purpose) : -1;
  return key < 0 ? 2 : key;
}

/** @param {Stock} item @param {string} scope */
function stockAmount(item, scope) {
  if ("account" in item) return item.quantity;
  return scope === "transit" ||
    (scope !== "production" &&
      Number(item.transit) > 0 &&
      Number(item.line) === 0)
    ? item.transit
    : item.line;
}

/** @param {Stock} item @param {string} scope */
function stockLocation(item, scope) {
  if ("account" in item)
    return item.account === "storage"
      ? "انبار مواد اولیه"
      : accountLabels[item.account];
  return scope === "transit" ||
    (scope !== "production" &&
      Number(item.transit) > 0 &&
      Number(item.line) === 0)
    ? "در راه خط"
    : "در اختیار تولید";
}

/** @param {{rows:Stock[],scope:string,onSelect:(row:Stock)=>void}} props */
function Cartons({ rows, scope, onSelect }) {
  return (
    <table>
      <thead>
        <tr>
          <th>کارتن</th>
          <th>قطعه</th>
          <th>محل</th>
          <th>موجودی</th>
          <th>وضعیت</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((item) => {
          const amount = stockAmount(item, scope);
          const initial = item.initialQuantity ?? amount;
          const location = stockLocation(item, scope);
          const quarantine = "account" in item && item.account === "quarantine";
          const low =
            location === "در اختیار تولید" &&
            Number(amount) > 0 &&
            Number(amount) <= 5;
          const tone = quarantine
            ? "bad"
            : Number(amount) <= 0
              ? "muted"
              : low
                ? "warn"
                : "ok";
          return (
            <tr
              key={item.id}
              className="inventory-clickable"
              onClick={() => onSelect(item)}
            >
              <td>
                <button
                  className="inventory-link"
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(item);
                  }}
                >
                  <bdi>{item.cartonCode}</bdi>
                </button>
              </td>
              <td>
                <bdi>{item.skuCode}</bdi>
                <small>
                  {[item.skuName, item.supplierName]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </td>
              <td>
                <span
                  className={
                    "inventory-badge " +
                    (quarantine
                      ? "bad"
                      : location === "در اختیار تولید"
                        ? "ok"
                        : location === "در راه خط"
                          ? "warn"
                          : "info")
                  }
                >
                  {location}
                </span>{" "}
                <bdi>
                  {"account" in item ? item.locationCode : item.lineName}
                </bdi>
              </td>
              <td>
                <div className="inventory-amount">
                  <progress
                    aria-label="نسبت موجودی"
                    max={100}
                    value={
                      Number(initial) > 0
                        ? Math.min(
                            100,
                            (Number(amount) / Number(initial)) * 100,
                          )
                        : 0
                    }
                  />
                  <span>
                    <b>{number(amount)}</b>{" "}
                    <span className="muted">/ {number(initial)}</span>
                  </span>
                </div>
              </td>
              <td>
                <span className={"inventory-badge " + tone}>
                  {quarantine
                    ? "قرنطینه"
                    : Number(amount) <= 0
                      ? "خالی"
                      : low
                        ? "رو به اتمام"
                        : "قابل‌برداشت"}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** @param {{rows:Pallet[],onSelect:(row:Pallet)=>void}} props */
function Pallets({ rows, onSelect }) {
  return (
    <table>
      <thead>
        <tr>
          <th>پالت</th>
          <th>تأمین‌کننده</th>
          <th>کارتن روی پالت</th>
          <th>موقعیت</th>
          <th>ورود</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((item) => (
          <tr
            key={item.id}
            className="inventory-clickable"
            onClick={() => onSelect(item)}
          >
            <td>
              <button
                className="inventory-link"
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(item);
                }}
              >
                <bdi>{item.code}</bdi>
              </button>
            </td>
            <td>{item.source}</td>
            <td>{number(item.cartonCount)}</td>
            <td>
              {item.locations.some((value) => !accountLabels[value]) ? (
                <bdi>
                  {item.locations
                    .filter((value) => !accountLabels[value])
                    .join("، ")}
                </bdi>
              ) : (
                <span className="inventory-badge warn">جانمایی نشده</span>
              )}
            </td>
            <td>
              {item.at
                ? new Intl.DateTimeFormat("fa-IR", {
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                    timeZone: "Asia/Tehran",
                  }).format(new Date(item.at))
                : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** @param {{data:Summary}} props */
function SummaryTables({ data }) {
  return (
    <div className="inventory-summary">
      <section className="panel inventory-table table-scroll">
        <header className="panel-heading">
          <h2>بر اساس نوع قطعه</h2>
        </header>
        <table>
          <thead>
            <tr>
              <th>قطعه</th>
              <th>انبار</th>
              <th>در راه</th>
              <th>در اختیار تولید</th>
              <th>حداقل خط</th>
              <th>هشدار</th>
            </tr>
          </thead>
          <tbody>
            {data.parts.map((item) => (
              <tr key={item.id}>
                <td>
                  <bdi className="inventory-badge muted">{item.code}</bdi>{" "}
                  {item.name}
                </td>
                <td>{number(item.warehouse)}</td>
                <td>{number(item.transit)}</td>
                <td>{number(item.line)}</td>
                <td>{number(item.minimum)}</td>
                <td>
                  <span
                    className={"inventory-badge " + (item.low ? "warn" : "ok")}
                  >
                    {item.low ? "زیر حداقل" : "کافی"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.parts.length && (
          <p className="inventory-empty">موردی یافت نشد.</p>
        )}
      </section>
      <section className="panel inventory-table table-scroll">
        <header className="panel-heading">
          <h2>بر اساس تأمین‌کننده</h2>
        </header>
        <table>
          <thead>
            <tr>
              <th>تأمین‌کننده</th>
              <th>کارتن</th>
              <th>باقی‌مانده انبار</th>
              <th>باقی‌مانده خط</th>
            </tr>
          </thead>
          <tbody>
            {data.suppliers.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>{number(item.cartons)}</td>
                <td>{number(item.warehouse)}</td>
                <td>{number(item.line)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.suppliers.length && (
          <p className="inventory-empty">موردی یافت نشد.</p>
        )}
      </section>
    </div>
  );
}

/** @type {Record<string,string>} */
const movementLabels = {
  "inventory.move": "جابه‌جایی",
  "inventory.adjustment": "اصلاح موجودی",
  "shipment.receipt": "دریافت محموله",
  "handover.issue": "ارسال به خط",
  "handover.receive": "دریافت در خط",
  "handover.return": "برگشت از خط",
  "basket.part.allocate": "تخصیص به سبد",
  "basket.part.return": "برگشت از سبد",
  "assembly.part.install": "نصب قطعه",
  "defect.movement": "گردش معیوبی",
};
/** @param {{rows:Movement[],adjustments:boolean,onReverse?:(item:Movement)=>void}} props */
function History({ rows, adjustments, onReverse }) {
  return (
    <table>
      <thead>
        <tr>
          {(adjustments
            ? ["زمان", "کارتن", "مقدار", "علت", "کاربر"]
            : ["زمان", "نوع", "شناسه", "مبدأ", "مقصد", "اپراتور", "سند"]
          ).map((label) => (
            <th key={label}>{label}</th>
          ))}
          {adjustments && onReverse && <th>عملیات</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((item) => (
          <tr key={item.id}>
            <td>{clock.format(new Date(item.at))}</td>
            {adjustments ? (
              <>
                <td>
                  <bdi>{item.cartonCode ?? "—"}</bdi>
                </td>
                <td>
                  <span
                    className={
                      "inventory-badge " +
                      (Number(item.resultingQuantity) <
                      Number(item.previousQuantity)
                        ? "bad"
                        : "ok")
                    }
                  >
                    {Number(item.resultingQuantity) <
                    Number(item.previousQuantity)
                      ? "−"
                      : "+"}
                    {number(item.quantity)}
                  </span>
                </td>
                <td>{item.reason ?? "—"}</td>
                <td>{item.actorName ?? "—"}</td>
                {onReverse && (
                  <td>
                    {item.reversed ? (
                      "جبران‌شده"
                    ) : item.reversesId ? (
                      "سند جبرانی"
                    ) : (
                      <button
                        className="inventory-button small"
                        onClick={() => onReverse(item)}
                      >
                        اصلاح جبرانی
                      </button>
                    )}
                  </td>
                )}
              </>
            ) : (
              <>
                <td>
                  {movementLabels[item.documentType] ?? item.documentType}
                </td>
                <td>
                  <bdi>{item.cartonCode ?? "—"}</bdi>
                </td>
                <td>
                  {item.fromLocationCode ??
                    accountLabels[item.from] ??
                    item.from}
                </td>
                <td>
                  {item.toLocationCode ?? accountLabels[item.to] ?? item.to}
                </td>
                <td>{item.actorName ?? "—"}</td>
                <td>
                  <bdi>{item.documentId}</bdi>
                </td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** @param {{item:Stock|Pallet,scope:string,locations:import("../inventory/api.js").Choice[],canMove:boolean,canAdjust:boolean,canTrace:boolean,onClose:()=>void,onSaved:()=>void,onAction:(action:Action)=>void}} props */
function StockDetails({
  item,
  scope,
  locations,
  canMove,
  canAdjust,
  canTrace,
  onClose,
  onSaved,
  onAction,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pallet = "items" in item ? item : null;
  const carton = "cartonCode" in item ? item : null;
  const balance = carton && "account" in carton ? carton : null;
  const canScan =
    canMove &&
    (pallet
      ? !pallet.hasQuarantine
      : balance && balance.account !== "quarantine");
  const details = pallet
    ? [
        ["تأمین‌کننده", pallet.source],
        ["کارتن روی پالت", number(pallet.cartonCount)],
        [
          "موقعیت",
          pallet.locations
            .map((value) => accountLabels[value] ?? value)
            .join("، "),
        ],
      ]
    : carton
      ? [
          ["قطعه", carton.skuCode + " · " + (carton.skuName ?? "—")],
          ["مشخصه فنی", carton.specification ?? "—"],
          [
            "پالت / محموله",
            (carton.palletCode ?? "—") + " · " + (carton.shipmentCode ?? "—"),
          ],
          ["بچ", carton.lot ?? "—"],
          [
            "محل فعلی",
            stockLocation(carton, scope) +
              " · " +
              ("account" in carton
                ? (carton.locationCode ?? "—")
                : carton.lineName),
          ],
          [
            "اولیه / اختصاص به گوشی",
            number(carton.initialQuantity) +
              " / " +
              number(carton.allocatedQuantity),
          ],
          [
            "معیوب یا قرنطینه / برگشتی",
            number(
              balance?.account === "quarantine"
                ? balance.quantity
                : carton.defectiveQuantity,
            ) +
              " / " +
              number(carton.returnedQuantity),
          ],
          [
            "باقی‌مانده قابل‌برداشت",
            number(balance?.available ?? stockAmount(carton, scope)),
          ],
        ]
      : [];
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function move(event) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "")
      .trim()
      .toUpperCase();
    const matches = locations.filter((location) => location.code === code);
    const location = matches[0];
    setError("");
    if (!location || matches.length !== 1) {
      setError(
        matches.length > 1
          ? "این کد در چند انبار تعریف شده است. موقعیت یکتا را انتخاب کنید."
          : "موقعیت مقصد پیدا نشد.",
      );
      return;
    }
    setBusy(true);
    try {
      if (pallet)
        await request("/inventory/pallets/" + pallet.id + "/moves", {
          method: "POST",
          body: {
            items: pallet.items.map(({ cartonId, version }) => ({
              cartonId,
              version,
            })),
            locationId: location.id,
          },
        });
      else if (balance)
        await request("/inventory/cartons/" + balance.cartonId + "/moves", {
          method: "POST",
          body: { version: balance.version, locationId: location.id },
        });
      onSaved();
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={pallet ? "پالت " + pallet.code : "کارتن " + carton?.cartonCode}
      onClose={onClose}
      busy={busy}
    >
      <div className="inventory-details">
        <dl>
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {pallet?.items.some((entry) => entry.cartonCode) && (
          <ul className="inventory-pallet-contents">
            {pallet.items.map((entry) => (
              <li key={entry.cartonId}>
                <bdi>
                  {entry.cartonCode} · {entry.skuCode}
                </bdi>
                <span className="inventory-badge muted">
                  {accountLabels[entry.account ?? ""] ?? "—"} ·{" "}
                  {number(entry.quantity)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canScan && (
          <form onSubmit={move}>
            <span>
              {pallet
                ? "جابه‌جایی کل پالت (کارتن‌های روی پالت هم جابه‌جا می‌شوند)"
                : "جابه‌جایی: بارکد موقعیت مقصد را اسکن کنید"}
            </span>
            <div className="inventory-scan">
              <input
                name="code"
                dir="ltr"
                aria-label="بارکد موقعیت مقصد"
                placeholder="بارکد موقعیت مقصد"
                required
              />
              <button className="inventory-button primary" disabled={busy}>
                {pallet ? "جابه‌جایی" : "ثبت"}
              </button>
            </div>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="toolbar">
          {carton && canTrace && (
            <Link
              className="inventory-button small"
              to={"/trace?" + new URLSearchParams({ q: carton.cartonCode })}
            >
              گوشی‌های مرتبط
            </Link>
          )}
          {balance && canAdjust && (
            <button
              className="inventory-button small"
              disabled={busy}
              onClick={() => onAction({ kind: "adjust", carton: balance })}
            >
              اصلاح موجودی
            </button>
          )}
          {balance && canMove && balance.account === "storage" && (
            <button
              className="inventory-button small"
              disabled={busy}
              onClick={() => onAction({ kind: "reserve", carton: balance })}
            >
              رزرو
            </button>
          )}
          {balance && (
            <button
              className="inventory-button small"
              disabled={busy}
              onClick={() => onAction({ kind: "inspect", carton: balance })}
            >
              تطبیق
            </button>
          )}
          <button
            className="inventory-button small"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            بستن
          </button>
        </div>
      </div>
    </FormDialog>
  );
}
