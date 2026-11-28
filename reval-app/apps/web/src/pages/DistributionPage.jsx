import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FormDialog } from "../components/FormDialog.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";

const statusLabels = {
  requested: "درخواست‌شده",
  allocated: "تخصیص‌یافته",
  shipped: "ارسال‌شده",
  delivered: "تحویل‌شده",
};
const date = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});

/** @typedef {{id:string,name:string}} Option */
/** @typedef {{id:string,code:string,name:string,active:boolean,version:number,phone:string,address:string,note:string,canEdit:boolean}} Dealer */
/** @typedef {{unitId:string,unitCode:string,numbers:string[],cartonCode:string}} Phone */
/** @typedef {{id:string,code:string,dealerName:string,modelName:string,quantity:number,status:keyof typeof statusLabels,version:number,note:string,members:Phone[],scans:{unitIds:string[]}[],exitCode?:string,delivery?:{receiver:string,carrier:string,at:string}}} Order */

/** @param {{mode:"dealers"|"orders",revision:number,onClose:()=>void,onSaved:(id:string)=>void}} props */
function DistributionEditor({ mode, revision, onClose, onSaved }) {
  const { data } = useResource(
    "/distribution/options",
    /** @type {{warehouses:(Option&{canCreate:boolean})[], models:Option[], dealers:(Option&{warehouseId:string})[]}} */ ({
      warehouses: [],
      models: [],
      dealers: [],
    }),
    revision,
  );
  const [warehouse, setWarehouse] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const command = useCommand();
  const dealerMode = mode === "dealers";
  const title = dealerMode ? "تعریف فروشنده" : "ثبت درخواست توزیع";
  return (
    <FormDialog title={title} onClose={onClose}>
      <form
        className="page-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          const input = Object.fromEntries(new FormData(event.currentTarget));
          setBusy(true);
          setError("");
          try {
            const saved = await command(
              "/distribution/" + mode,
              dealerMode
                ? input
                : { ...input, quantity: Number(input.quantity) },
            );
            onSaved(saved.id);
          } catch (failure) {
            setError(errorMessage(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          انبار محصول
          <select
            required
            name="warehouseId"
            value={warehouse}
            onChange={(event) => setWarehouse(event.target.value)}
          >
            <option value="">انتخاب کنید</option>
            {data.warehouses
              .filter((row) => row.canCreate)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
        {dealerMode ? (
          <>
            <label>
              نام فروشنده
              <input required name="name" maxLength={100} />
            </label>
            <label>
              تلفن
              <input name="phone" type="tel" maxLength={40} />
            </label>
            <label>
              آدرس
              <textarea name="address" maxLength={400} />
            </label>
          </>
        ) : (
          <>
            <label>
              فروشنده
              <select key={warehouse} required name="dealerId">
                <option value="">انتخاب کنید</option>
                {data.dealers
                  .filter((row) => row.warehouseId === warehouse)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              مدل
              <select required name="modelId">
                <option value="">انتخاب کنید</option>
                {data.models.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              تعداد
              <input required name="quantity" type="number" min="1" step="1" />
            </label>
          </>
        )}
        <label>
          یادداشت
          <textarea name="note" maxLength={400} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{title}</button>
      </form>
    </FormDialog>
  );
}

/** @param {{id:string,onUpdated:()=>void}} props */
function DistributionDetail({ id, onUpdated }) {
  const path = "/distribution/orders/" + id;
  const [revision, reload] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, select] = useState(/** @type {string[]} */ ([]));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const detail = useResource(
    path,
    /** @type {{order:Order,access:Record<"allocate"|"scan"|"deliver",boolean>}|null} */ (
      null
    ),
    revision,
  );
  const command = useCommand();
  const order = detail.data?.order;
  const access = detail.data?.access;
  const available = useResource(
    order?.status === "requested" && access?.allocate
      ? path + "/available?page=" + page
      : null,
    /** @type {{items:Phone[],count:number}} */ ({ items: [], count: 0 }),
    revision,
  );
  if (!order || !access)
    return (
      <p role={detail.error ? "alert" : "status"}>
        {detail.error || "در حال دریافت سفارش…"}
      </p>
    );
  const scanned = new Set(order.scans.flatMap((scan) => scan.unitIds));
  /** @param {string} action @param {object} values */
  async function save(action, values) {
    if (busy || detail.loading || !order) return false;
    setBusy(true);
    setError("");
    try {
      await command(path + "/" + action, { version: order.version, ...values });
      reload((value) => value + 1);
      onUpdated();
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel panel-pad page-stack">
      <h2>
        {order.code} · {statusLabels[order.status]}
      </h2>
      <p>
        {order.dealerName} · {order.modelName} ·{" "}
        {order.quantity.toLocaleString("fa-IR")} گوشی
      </p>
      {order.note && <p>{order.note}</p>}
      {(error || detail.error || available.error) && (
        <p role="alert">{error || detail.error || available.error}</p>
      )}
      {order.status === "requested" && access.allocate && (
        <>
          <h3>تخصیص قطعی گوشی به سفارش</h3>
          {available.loading && <p role="status">در حال دریافت موجودی آزاد…</p>}
          {!available.loading && !available.data.count && (
            <p>گوشی آزاد برای این مدل پیدا نشد.</p>
          )}
          {available.data.items.map((row) => (
            <label key={row.unitId}>
              <input
                type="checkbox"
                checked={selected.includes(row.unitId)}
                disabled={
                  busy ||
                  (!selected.includes(row.unitId) &&
                    selected.length >= order.quantity)
                }
                onChange={(event) =>
                  select(
                    event.target.checked
                      ? [...selected, row.unitId]
                      : selected.filter((value) => value !== row.unitId),
                  )
                }
              />
              <bdi>{row.numbers.join(" / ")}</bdi> · {row.cartonCode}
            </label>
          ))}
          <Pagination
            count={available.data.count}
            page={page}
            onPage={setPage}
          />
          <button
            disabled={
              busy || detail.loading || selected.length !== order.quantity
            }
            onClick={() => void save("allocate", { unitIds: selected })}
          >
            تخصیص {selected.length.toLocaleString("fa-IR")} گوشی
          </button>
        </>
      )}
      {!!order.members.length && (
        <ul>
          {order.members.map((row) => (
            <li key={row.unitId}>
              <bdi>{row.numbers.join(" / ")}</bdi> · {row.cartonCode} ·{" "}
              {scanned.has(row.unitId) ? "اسکن شده" : "آمادهٔ اسکن"}
            </li>
          ))}
        </ul>
      )}
      {order.status === "allocated" && access.scan && (
        <form
          className="toolbar"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            if (await save("scan", Object.fromEntries(new FormData(form))))
              form.reset();
          }}
        >
          <label>
            بارکد گوشی یا کارتن
            <input required dir="ltr" name="code" maxLength={80} />
          </label>
          <button disabled={busy || detail.loading}>ثبت اسکن خروج</button>
        </form>
      )}
      {order.exitCode && (
        <p>
          سند خروج <bdi>{order.exitCode}</bdi>
        </p>
      )}
      {order.status === "shipped" && access.deliver && (
        <form
          className="toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            void save(
              "deliver",
              Object.fromEntries(new FormData(event.currentTarget)),
            );
          }}
        >
          <label>
            تحویل‌گیرنده
            <input required name="receiver" maxLength={100} />
          </label>
          <label>
            حامل
            <input name="carrier" maxLength={100} />
          </label>
          <button disabled={busy || detail.loading}>
            تأیید تحویل به فروشنده
          </button>
        </form>
      )}
      {order.delivery && (
        <p>
          تحویل به {order.delivery.receiver} · {order.delivery.carrier || "—"} ·{" "}
          {date.format(new Date(order.delivery.at))}
        </p>
      )}
    </section>
  );
}

/** @param {{canCreate:boolean}} props */
export default function DistributionPage({ canCreate }) {
  const [params, setParams] = useSearchParams();
  const mode = params.get("view") === "dealers" ? "dealers" : "orders";
  const [page, setPage] = useState(0);
  const [revision, reload] = useState(0);
  const [editor, setEditor] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const command = useCommand();
  const resource = useResource(
    "/distribution/" + mode + "?page=" + page,
    /** @type {{items:(Dealer|Order)[],count:number}} */ ({
      items: [],
      count: 0,
    }),
    revision,
  );
  const selectedId = params.get("order") ?? resource.data.items[0]?.id;
  const refresh = () => reload((value) => value + 1);
  return (
    <div className="page-stack">
      <header className="page-header">
        <h1>توزیع</h1>
        {canCreate && (
          <button className="primary" onClick={() => setEditor(true)}>
            {mode === "dealers" ? "تعریف فروشنده" : "ثبت درخواست توزیع"}
          </button>
        )}
      </header>
      <div className="tabs">
        <button
          aria-pressed={mode === "orders"}
          onClick={() => {
            setParams({});
            setPage(0);
          }}
        >
          سفارش‌های توزیع
        </button>
        <button
          aria-pressed={mode === "dealers"}
          onClick={() => {
            setParams({ view: "dealers" });
            setPage(0);
          }}
        >
          فروشندگان
        </button>
      </div>
      <div className={mode === "orders" ? "split-detail" : undefined}>
        <section className="panel panel-pad page-stack">
          {resource.loading && <p role="status">در حال دریافت…</p>}
          {(error || resource.error) && (
            <p role="alert">{error || resource.error}</p>
          )}
          {!resource.loading && !resource.error && !resource.data.count && (
            <p>رکوردی ثبت نشده است.</p>
          )}
          <ul className="record-list">
            {resource.data.items.map((row) => (
              <li key={row.id}>
                {"dealerName" in row ? (
                  <Link
                    to={"?order=" + row.id}
                    aria-current={selectedId === row.id ? "true" : undefined}
                  >
                    {row.code} · {row.dealerName} · {statusLabels[row.status]}
                  </Link>
                ) : (
                  <div className="toolbar">
                    <strong>
                      {row.code} · {row.name}
                    </strong>
                    <span>
                      {row.phone} {row.address} {row.note}
                    </span>
                    <span>{row.active ? "فعال" : "غیرفعال"}</span>
                    {row.canEdit && (
                      <button
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          try {
                            await command(
                              "/distribution/dealers/" + row.id + "/status",
                              { version: row.version, active: !row.active },
                            );
                            refresh();
                          } catch (failure) {
                            setError(errorMessage(failure));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {row.active ? "غیرفعال‌کردن" : "فعال‌کردن"}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Pagination
            count={resource.data.count}
            page={page}
            onPage={setPage}
          />
        </section>
        {mode === "orders" && selectedId && (
          <DistributionDetail
            key={selectedId}
            id={selectedId}
            onUpdated={refresh}
          />
        )}
      </div>
      {editor && (
        <DistributionEditor
          mode={mode}
          revision={revision}
          onClose={() => setEditor(false)}
          onSaved={(id) => {
            setEditor(false);
            setPage(0);
            if (mode === "orders") setParams({ order: id });
            refresh();
          }}
        />
      )}
    </div>
  );
}
