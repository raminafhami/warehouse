import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { assemblyNumber, stages } from "../assembly/api.js";
import {
  AssemblyBadge,
  AssemblyIcon,
  AssemblyScan,
  PhoneSummary,
} from "../assembly/Workbench.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";
import { StationVisitPage } from "./StationVisitPage.jsx";

const empty = /** @type {import('../assembly/api.js').Queue} */ ({
  items: [],
  models: [],
  count: 0,
  access: { scan: false, pdf: false },
});
const emptyBoard = /** @type {import("../assembly/api.js").LineBoard} */ ({
  models: [],
  counts: [],
});
const emptyIncoming =
  /** @type {{data:{id:string,code:string,version:number,handedBy?:string}[],count:number}} */ ({
    data: [],
    count: 0,
  });

/** @param {{receive:boolean,profile:import("../request/identity.js").Profile}} props */
export function AssemblyPage({ receive, profile }) {
  const [selection, setSelection] = useSearchParams();
  const [page, setPage] = useState(0);
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const command = useCommand();
  const options = useResource(
    "/assembly/options",
    /** @type {import("../assembly/api.js").Station[]} */ ([]),
    0,
  );
  const canTrace = profile.permissions.includes("trace:view");
  const stationParam = selection.get("station");
  const lineId =
    selection.get("line") ??
    options.data.find((item) => item.id === stationParam)?.lineId ??
    options.data[0]?.lineId ??
    "";
  const lineStations = options.data.filter((item) => item.lineId === lineId);
  const lineName = lineStations[0]?.lineName ?? "";
  const lines = [
    ...new Map(options.data.map((item) => [item.lineId, item.lineName])),
  ];
  const board = useResource(
    lineStations.length
      ? "/assembly/line-board?" + new URLSearchParams({ lineId })
      : null,
    emptyBoard,
    revision,
  );
  const models = board.data.models;
  const model =
    models.find((item) => item.id === selection.get("model")) ??
    models.find((item) =>
      board.data.counts.some((count) => count.modelId === item.id),
    ) ??
    models[0];
  const stationChoices = model
    ? model.stationIds.flatMap((id) =>
        lineStations.filter((station) => station.id === id),
      )
    : lineStations;
  const station =
    stationChoices.find((item) => item.id === stationParam) ??
    stationChoices[0];
  const stationId = station?.id ?? "";
  const modelId = model?.id ?? "";
  const queueParams = new URLSearchParams({
    stationId,
    page: String(page),
    ...(modelId ? { modelId } : {}),
  });
  const queue = useResource(
    station ? "/assembly/queue?" + queueParams : null,
    empty,
    revision,
  );
  const pending = useResource(
    receive && lineId
      ? "/basket?" +
          new URLSearchParams({
            mode: "incoming",
            status: "handed_over",
            size: "12",
            lineId,
          })
      : null,
    emptyIncoming,
    revision,
  );
  const items = queue.data.items;
  const selectedItemId = selection.get("item");
  const selectedVisitId = selection.get("visit");
  const chosen =
    items.find(
      (item) =>
        item.id === selectedItemId ||
        (selectedVisitId && item.visitId === selectedVisitId),
    ) ??
    items.find((item) => item.visitId) ??
    items[0];
  const selectedVisit = selectedVisitId || chosen?.visitId;
  const currentMax = chosen?.maxRetests ?? station?.maxRetests ?? 0;
  const loading = options.loading || board.loading || queue.loading;
  const refresh = () => reload((value) => value + 1);

  /** @param {{line?:string,model?:string,station?:string,item?:string}} params */
  function select(params) {
    setSelection(params, { replace: true });
    setError("");
    setNotice("");
    if (!params.item) setPage(0);
  }

  /** @param {string} code @param {import("../assembly/api.js").QueueItem} entry */
  async function enter(code, entry) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      /** @type {{visit:import('../assembly/api.js').Visit}} */
      const result = await command("/assembly/entry", {
        stationId,
        modelId: entry.modelId,
        basketId: entry.id,
        code,
      });
      setSelection({
        line: lineId,
        ...(modelId ? { model: modelId } : {}),
        station: stationId,
        visit: result.visit.id,
      });
      refresh();
      return true;
    } catch (issue) {
      setError(errorMessage(issue));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** @param {typeof emptyIncoming.data[number]} basket */
  async function receiveBasket(basket) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await command("/basket/" + basket.id + "/receive", {
        version: basket.version,
      });
      setNotice("سبد " + basket.code + " دریافت شد.");
      refresh();
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setBusy(false);
    }
  }

  async function print() {
    setBusy(true);
    setError("");
    try {
      /** @type {{items:import("../assembly/api.js").QueueItem[]}} */
      const result = await request(
        "/assembly/line-board/export?" +
          new URLSearchParams({ lineId, ...(modelId ? { modelId } : {}) }),
      );
      openReportPrintPreview({
        title: "گزارش وضعیت گوشی‌ها در ایستگاه‌ها",
        context: [lineName, ...(model ? [model.name] : [])],
        headers: ["ایستگاه", "IMEI", "وضعیت", "مرحله", "تلاش"],
        rows: result.items.map((row) => [
          [row.stationCode, row.stationName].filter(Boolean).join(" "),
          row.imei ?? row.unitCode,
          stages[row.status] ?? row.status,
          assemblyNumber(row.routeIndex + 1) +
            " از " +
            assemblyNumber(row.routeLength),
          assemblyNumber(row.attempt ?? 1),
        ]),
      });
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="assembly-screen">
      <header className="page-header">
        <h1>خط مونتاژ{lineName ? " · " + lineName : ""}</h1>
        <div className="toolbar">
          {!selection.has("line") && lines.length > 1 && (
            <label className="assembly-line-choice">
              <span className="assembly-visually-hidden">خط تولید</span>
              <select
                value={lineId}
                onChange={(event) =>
                  select({
                    station: options.data.find(
                      (item) => item.lineId === event.target.value,
                    )?.id,
                  })
                }
              >
                {lines.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {models.length > 0 && (
            <div className="assembly-models" role="group" aria-label="مدل گوشی">
              {models.map((item) => (
                <button
                  className="assembly-button small"
                  key={item.id}
                  aria-pressed={modelId === item.id}
                  onClick={() =>
                    select({
                      ...(selection.has("line") ? { line: lineId } : {}),
                      model: item.id,
                      station: item.stationIds[0],
                    })
                  }
                >
                  {item.name}
                </button>
              ))}
            </div>
          )}
          {queue.data.access.pdf && (
            <button
              className="assembly-button small"
              disabled={busy || loading}
              onClick={() => void print()}
            >
              <AssemblyIcon icon="pdf" /> PDF
            </button>
          )}
        </div>
      </header>
      {pending.data.count > 0 && (
        <div className="assembly-receive">
          <strong>
            {assemblyNumber(pending.data.count)} سبد تحویل مونتاژ شده و منتظر
            تأیید دریافت است:
          </strong>
          {pending.data.data.map((basket) => (
            <button
              key={basket.id}
              className="assembly-button small green"
              disabled={
                busy || pending.loading || basket.handedBy === profile.id
              }
              title={
                basket.handedBy === profile.id
                  ? "دریافت سبد باید توسط کاربر دیگر تأیید شود."
                  : undefined
              }
              onClick={() => void receiveBasket(basket)}
            >
              <AssemblyIcon icon="check" /> <bdi>{basket.code}</bdi>
            </button>
          ))}
          {pending.data.count > pending.data.data.length && (
            <Link
              className="assembly-button small"
              to={
                "/basket?" +
                new URLSearchParams({ line: lineId, mode: "incoming" })
              }
            >
              همه سبدها
            </Link>
          )}
        </div>
      )}
      {(options.error ||
        board.error ||
        queue.error ||
        pending.error ||
        error) && (
        <p className="assembly-alert" role="alert">
          {options.error ||
            board.error ||
            queue.error ||
            pending.error ||
            error}
        </p>
      )}
      {notice && (
        <p className="assembly-notice" role="status">
          {notice}
        </p>
      )}
      <nav className="assembly-route" aria-label="ایستگاه‌ها">
        {stationChoices.map((item) => {
          const count = board.data.counts
            .filter(
              (entry) =>
                entry.stationId === item.id &&
                (!modelId || entry.modelId === modelId),
            )
            .reduce((sum, entry) => sum + entry.count, 0);
          return (
            <button
              key={item.id}
              aria-pressed={stationId === item.id}
              onClick={() =>
                select({
                  ...(selection.has("line") ? { line: lineId } : {}),
                  ...(modelId ? { model: modelId } : {}),
                  station: item.id,
                })
              }
            >
              <span dir="ltr">{item.code}</span>
              <strong>{item.name}</strong>
              <span>
                {board.loading
                  ? "—"
                  : count
                    ? assemblyNumber(count) + " گوشی"
                    : "خالی"}
              </span>
            </button>
          );
        })}
      </nav>
      {station ? (
        <div className="assembly-split">
          <section className="panel assembly-queue">
            <header>
              <h2>صف ایستگاه {station.code}</h2>
              <p>
                {station.name} · سقف تست مجدد {assemblyNumber(currentMax)}
              </p>
            </header>
            {loading && !items.length ? (
              <p className="assembly-empty" role="status">
                در حال دریافت صف…
              </p>
            ) : !items.length ? (
              <div className="assembly-empty">
                <AssemblyIcon icon="cpu" /> گوشی‌ای در این ایستگاه نیست
              </div>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      aria-pressed={item.id === chosen?.id}
                      onClick={() =>
                        select({
                          ...(selection.has("line") ? { line: lineId } : {}),
                          ...(modelId ? { model: modelId } : {}),
                          station: stationId,
                          item: item.id,
                        })
                      }
                    >
                      <span>
                        <bdi>{item.imei ?? item.unitCode}</bdi>
                        <AssemblyBadge status={item.status} />
                      </span>
                      <small>
                        <bdi>{item.unitCode}</bdi> · سبد <bdi>{item.code}</bdi>
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {queue.data.count > 12 && (
              <Pagination
                page={page}
                count={queue.data.count}
                onPage={(next) => {
                  setSelection(
                    {
                      ...(selection.has("line") ? { line: lineId } : {}),
                      ...(modelId ? { model: modelId } : {}),
                      station: stationId,
                    },
                    { replace: true },
                  );
                  setPage(next);
                }}
              />
            )}
          </section>
          {selectedVisit ? (
            <StationVisitPage
              key={selectedVisit}
              selectedId={selectedVisit}
              onUpdated={() => {
                if (!selectedVisitId)
                  setSelection(
                    {
                      ...(selection.has("line") ? { line: lineId } : {}),
                      ...(modelId ? { model: modelId } : {}),
                      station: stationId,
                      visit: selectedVisit,
                    },
                    { replace: true },
                  );
                refresh();
              }}
              canTrace={canTrace}
            />
          ) : chosen ? (
            <div className="assembly-work">
              <PhoneSummary
                imei={chosen.imei}
                unitCode={chosen.unitCode}
                modelName={chosen.modelName}
                station={[
                  ...new Set([
                    station.code,
                    chosen.stationName ?? station.name,
                  ]),
                ].join(" ")}
                status={chosen.status}
                attempt={1}
                maxRetests={chosen.maxRetests}
                completed={chosen.routeIndex}
                total={chosen.routeLength}
                canTrace={canTrace}
              />
              <section className="panel assembly-card">
                <header>
                  <h2>ورود گوشی به ایستگاه</h2>
                </header>
                <div className="assembly-card-body">
                  {queue.data.access.scan ? (
                    <AssemblyScan
                      key={chosen.id}
                      autoFocus
                      disabled={loading || busy}
                      placeholder="اسکن IMEI یا شناسه گوشی"
                      label="ورود"
                      onScan={(code) => enter(code, chosen)}
                    />
                  ) : (
                    <p className="assembly-muted">
                      ثبت ورود برای اپراتور مجاز ایستگاه در دسترس است.
                    </p>
                  )}
                </div>
              </section>
            </div>
          ) : (
            <section className="panel assembly-empty">
              <AssemblyIcon icon="scan" /> گوشی‌ای انتخاب نشده
            </section>
          )}
        </div>
      ) : (
        <section className="panel assembly-empty">
          {loading
            ? "در حال دریافت ایستگاه‌ها…"
            : "ایستگاهی برای این خط در دسترس نیست."}
        </section>
      )}
    </div>
  );
}
