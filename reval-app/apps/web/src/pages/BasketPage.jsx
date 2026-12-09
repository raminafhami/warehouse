import "../basket/basket-workbench.css";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { basketDate, basketStatus } from "../basket/api.js";
import { FormDialog } from "../components/FormDialog.jsx";
import { Icon } from "../components/Icon.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";
import { BasketDetailPage } from "./BasketDetailPage.jsx";

const empty =
  /** @type {{data:import("../basket/api.js").Basket[],count:number}} */ ({
    data: [],
    count: 0,
  });
const noLines = /** @type {{id:string,name:string}[]} */ ([]);
const noOrders = /** @type {import("../basket/api.js").OrderOption[]} */ ([]);

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function BasketPage({ profile }) {
  const [params] = useSearchParams();
  const incoming =
    params.get("mode") === "incoming" ||
    !profile.permissions.includes("basket:view");
  const scopedLines = useResource("/basket/lines", noLines, 0);
  const lineId =
    params.get("line") ??
    (incoming || params.has("basket") ? "" : (scopedLines.data[0]?.id ?? ""));
  return (
    <BasketList
      key={Number(incoming) + ":" + lineId}
      incoming={incoming}
      lineId={lineId}
      lines={scopedLines.data}
      pdf={profile.permissions.includes("basket:pdf")}
      create={profile.permissions.includes("basket:create")}
    />
  );
}

/** @param {{incoming:boolean,create:boolean,pdf:boolean,lineId:string,lines:typeof noLines}} props */
function BasketList({ incoming, create, pdf, lineId, lines }) {
  const [params, setParams] = useSearchParams();
  const [revision, reload] = useState(0);
  const [page, setPage] = useState(0);
  const [q, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [editor, setEditor] = useState(false);
  const query = new URLSearchParams({
    mode: incoming ? "incoming" : "",
    page: String(page),
    size: incoming ? "12" : "5",
    q,
    status,
    lineId,
    workspace: incoming ? "" : "true",
  });
  const resource = useResource("/basket?" + query, empty, revision);
  const active = useResource(
    incoming
      ? null
      : "/basket?" +
          new URLSearchParams({
            active: "true",
            workspace: "true",
            lineId,
            size: "100",
          }),
    empty,
    revision,
  );
  const selectedId =
    params.get("basket") ??
    (incoming
      ? resource.data.data.find((row) => row.status === "handed_over")?.id
      : active.data.data[0]?.id);
  const lineName = lines.find((line) => line.id === lineId)?.name;
  const navigate = useNavigate();
  const statuses = Object.entries(basketStatus).filter(
    ([id]) => !incoming || id === "handed_over" || id === "received",
  );
  const recentActive = incoming
    ? resource.data.data
        .filter((row) => row.status === "handed_over")
        .slice(0, 5)
    : active.data.data;
  const selection = (/** @type {string} */ id) =>
    "?" +
    new URLSearchParams({
      ...(incoming ? { mode: "incoming" } : {}),
      ...(lineId ? { line: lineId } : {}),
      basket: id,
    });
  return (
    <div className={incoming ? "basket-incoming" : "basket-workbench"}>
      <header className="page-header">
        <h1>
          {incoming ? "دریافت سبد در مونتاژ" : "آماده‌سازی سبد"}
          {lineName ? " · " + lineName : ""}
        </h1>
        <div className="toolbar">
          {!incoming && pdf && selectedId && (
            <button
              className="basket-button small"
              form={"basket-report-" + selectedId}
            >
              <Icon name="pdf" /> PDF
            </button>
          )}
          {!incoming && create && (
            <button
              className="basket-button primary"
              onClick={() => setEditor(true)}
            >
              <span aria-hidden="true">＋</span> آماده‌سازی گوشی جدید
            </button>
          )}
        </div>
      </header>
      {(incoming || !lineId) && (
        <div className="chips basket-line-filter" aria-label="خط تولید">
          {[{ id: "", name: "همه خطوط" }, ...lines].map((line) => (
            <button
              type="button"
              key={line.id}
              aria-pressed={line.id === lineId}
              onClick={() =>
                setParams({
                  ...(incoming ? { mode: "incoming" } : {}),
                  ...(line.id ? { line: line.id } : {}),
                })
              }
            >
              {line.name}
            </button>
          ))}
        </div>
      )}
      {(!incoming || recentActive.length > 0) && (
        <nav className="basket-open-list" aria-label="سبدهای در جریان">
          {!incoming && <span>سبدهای باز:</span>}
          {!incoming && !active.loading && !recentActive.length && (
            <small>سبد بازی وجود ندارد.</small>
          )}
          {active.error && <span role="alert">{active.error}</span>}
          {recentActive.map((row) => (
            <Link
              key={row.id}
              to={selection(row.id)}
              aria-current={selectedId === row.id ? "true" : undefined}
            >
              <bdi>{row.code}</bdi>
              {!incoming && (
                <>
                  {" "}
                  ·{" "}
                  {row.status === "ready"
                    ? "آماده تحویل"
                    : (row.completedNeeds ?? 0).toLocaleString("fa-IR") +
                      "/" +
                      (row.totalNeeds ?? row.needs.length).toLocaleString(
                        "fa-IR",
                      )}
                </>
              )}
            </Link>
          ))}
        </nav>
      )}
      {selectedId && (
        <div className="page-stack basket-inline">
          <BasketDetailPage
            key={selectedId}
            selectedId={selectedId}
            reportInHeader={!incoming}
            onUpdated={() => reload((value) => value + 1)}
            onHandedOver={() => {
              const next = recentActive.find((row) => row.id !== selectedId);
              const target = new URLSearchParams(params);
              if (next) target.set("basket", next.id);
              else target.delete("basket");
              setParams(target, { replace: true });
            }}
          />
        </div>
      )}
      {!incoming && !selectedId && !active.loading && (
        <section className="panel basket-empty">
          <Icon name="basket" size={28} />
          <strong>گوشی‌ای در حال آماده‌سازی نیست</strong>
          {create && (
            <button
              className="basket-button primary"
              onClick={() => setEditor(true)}
            >
              آماده‌سازی گوشی جدید
            </button>
          )}
        </section>
      )}
      <section className="panel basket-history">
        <div className="panel-heading">
          <h2>{incoming ? "صف دریافت سبدها" : "سبدهای اخیر"}</h2>
        </div>
        {incoming && (
          <div className="toolbar panel-pad">
            <label>
              جست‌وجو
              <input
                value={q}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
            </label>
            <label>
              وضعیت
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(0);
                }}
              >
                <option value="">همه</option>
                {statuses.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {resource.error && (
          <p className="panel-pad" role="alert">
            {resource.error}
          </p>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>سبد</th>
                {incoming ? (
                  <>
                    <th>گوشی</th>
                    <th>دستور تولید</th>
                    <th>مدل و رنگ</th>
                    <th>خط</th>
                  </>
                ) : (
                  <>
                    <th>IMEI</th>
                    <th>اپراتور</th>
                    <th>شروع</th>
                    <th>تکمیل</th>
                  </>
                )}
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {resource.data.data.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link
                      dir="ltr"
                      to={selection(row.id)}
                      aria-current={selectedId === row.id ? "true" : undefined}
                    >
                      {row.code}
                    </Link>
                  </td>
                  {incoming ? (
                    <>
                      <td>
                        <bdi>{row.unitCode}</bdi>
                      </td>
                      <td>
                        <bdi>{row.orderCode}</bdi>
                      </td>
                      <td>
                        {row.modelName} · {row.colorName}
                      </td>
                      <td>{row.lineName}</td>
                    </>
                  ) : (
                    <>
                      <td>
                        {row.imei ? (
                          <Link
                            className="basket-trace-link"
                            to={
                              "/trace?" + new URLSearchParams({ q: row.imei })
                            }
                          >
                            <bdi>{row.imei}</bdi>
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{row.operatorName ?? "—"}</td>
                      <td>{basketDate(row.at)}</td>
                      <td>{basketDate(row.completedAt)}</td>
                    </>
                  )}
                  <td>
                    <span className={"basket-badge " + row.status}>
                      {basketStatus[row.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {resource.loading ? (
          <p className="panel-pad" role="status">
            در حال دریافت…
          </p>
        ) : (
          !resource.data.count && <p className="panel-pad">سبدی پیدا نشد.</p>
        )}
        {resource.data.count > (incoming ? 12 : 5) && (
          <Pagination
            reference={!incoming}
            page={page}
            count={resource.data.count}
            size={incoming ? 12 : 5}
            onPage={setPage}
          />
        )}
      </section>
      {editor && (
        <PrepareEditor
          close={() => setEditor(false)}
          lineId={lineId}
          created={(id) => {
            setEditor(false);
            reload((value) => value + 1);
            void navigate(
              "?" +
                new URLSearchParams({
                  ...(lineId ? { line: lineId } : {}),
                  basket: id,
                }),
            );
          }}
        />
      )}
    </div>
  );
}

/** @param {{close:()=>void,created:(id:string)=>void,lineId:string}} props */
function PrepareEditor({ close, created, lineId }) {
  const [orderId, setOrderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resource = useResource(
    "/basket/options?" + new URLSearchParams({ lineId }),
    noOrders,
    0,
  );
  const command = useCommand();
  const selected =
    resource.data.find((row) => row.id === orderId) ?? resource.data[0];
  const selectedOrder = selected?.id ?? "";
  const bom = useResource(
    selectedOrder ? "/basket/options/" + selectedOrder + "/bom" : null,
    /** @type {import("../basket/api.js").Need[]} */ ([]),
    0,
  );
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function prepare(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const imei = new FormData(event.currentTarget).get("imei");
      /** @type {import("../basket/api.js").Basket|{mismatch:string}} */
      const result = await command("/basket", { orderId: selectedOrder, imei });
      if ("mismatch" in result)
        setError(
          (mismatchLabels[result.mismatch] ?? "IMEI قابل استفاده نیست.") +
            " در آمار عدم تطابق ثبت شد.",
        );
      else created(result.id);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormDialog title="آماده‌سازی گوشی جدید" onClose={close} busy={busy}>
      <form onSubmit={prepare} className="basket-prepare-form">
        <label>
          دستور تولید
          <select
            name="orderId"
            value={selectedOrder}
            onChange={(event) => setOrderId(event.target.value)}
            required
          >
            <option value="">انتخاب دستور</option>
            {resource.data.map((row) => (
              <option key={row.id} value={row.id}>
                {row.code} · {row.lineName} · {row.modelName} · {row.colorName}{" "}
                · {row.count.toLocaleString("fa-IR")} عدد
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <p className="basket-order-hint">
            IMEI آزاد برای این مدل: {selected.free.toLocaleString("fa-IR")}
          </p>
        )}
        {selected && (
          <section aria-label="قطعات مورد نیاز سبد">
            <h3>قطعات مورد نیاز سبد</h3>
            {bom.loading && <p role="status">در حال دریافت فهرست قطعات…</p>}
            {bom.error && <p role="alert">{bom.error}</p>}
            <ul>
              {bom.data.map((row) => (
                <li key={row.skuId}>
                  {row.skuName ?? row.skuCode} · <bdi>{row.quantity}</bdi>
                </li>
              ))}
            </ul>
          </section>
        )}
        <label>
          IMEI روی برد
          <input
            name="imei"
            dir="ltr"
            maxLength={40}
            required
            placeholder="IMEI روی برد را اسکن یا وارد کنید"
          />
        </label>
        {resource.loading ? (
          <p role="status">در حال دریافت دستورها…</p>
        ) : (
          !resource.data.length && (
            <p>دستور قابل تخصیصی در محدودهٔ شما پیدا نشد.</p>
          )
        )}
        {(error || resource.error) && (
          <p role="alert">{error || resource.error}</p>
        )}
        <div className="toolbar">
          <button
            className="basket-button primary"
            disabled={busy || resource.loading || !selectedOrder}
          >
            تخصیص IMEI و ایجاد سبد
          </button>
          <button
            className="basket-button"
            type="button"
            disabled={busy}
            onClick={close}
          >
            انصراف
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
import { mismatchLabels } from "../imei/api.js";
