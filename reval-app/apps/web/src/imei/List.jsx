import { Link } from "react-router-dom";
import {
  hamtaLabels,
  imeiCount,
  imeiDate,
  pairLabels,
  pairState,
} from "./api.js";

/** @typedef {import("./api.js").Pair} Pair */
/** @typedef {import("./api.js").Order} Order */
/** @typedef {import("./api.js").Unit} Unit */

export const imeiHeaders = {
  pool: ["IMEI1", "IMEI2", "مدل", "وضعیت", "گوشی", "آخرین تغییر", "تأیید همتا"],
  hamta: [
    "انتخاب",
    "IMEI1",
    "IMEI2",
    "مدل",
    "تکمیل تولید",
    "وضعیت",
    "کد رهگیری همتا",
    "عملیات",
  ],
  orders: [
    "دستور",
    "مدل",
    "خط تولید",
    "رنگ",
    "تعداد برنامه",
    "شروع‌شده",
    "تکمیل‌شده",
    "پیشرفت",
    "تاریخ",
    "وضعیت",
  ],
};

/** @param {Order} order */
function productionProgress(order) {
  const completed = order.completed ?? 0;
  const percent =
    order.count > 0
      ? Math.min(100, Math.round((100 * completed) / order.count))
      : 0;
  const done = order.count > 0 && completed >= order.count;
  return { completed, percent, done, status: done ? "تکمیل‌شده" : "فعال" };
}

/** @param {{order:Order}} props */
export function ImeiOrderRow({ order }) {
  const progress = productionProgress(order);
  return (
    <tr>
      <td>
        <Link className="imei-mono imei-code" to={"/imei/orders/" + order.id}>
          {order.code}
        </Link>
      </td>
      <td>{order.modelName}</td>
      <td>{order.lineName}</td>
      <td>{order.colorName}</td>
      <td>{imeiCount(order.count)}</td>
      <td>{imeiCount(order.allocated)}</td>
      <td>{imeiCount(progress.completed)}</td>
      <td>
        <div className="imei-progress">
          <progress
            aria-label={"پیشرفت " + order.code}
            value={progress.percent}
            max={100}
          />
          <span>{imeiCount(progress.percent)}٪</span>
        </div>
      </td>
      <td>{imeiDate(order.at)}</td>
      <td>
        <span className={"imei-badge " + (progress.done ? "done" : "active")}>
          {progress.status}
        </span>
      </td>
    </tr>
  );
}

/** @param {{pair:Pair,canTrace:boolean}} props */
export function ImeiPairRow({ pair, canTrace }) {
  const state = pairState(pair);
  const activated = state === "activated";
  const verified = activated
    ? "تأیید شده" + (pair.trackingCode ? " · " + pair.trackingCode : "")
    : pair.hamtaImeis?.length
      ? "کد همتا ثبت شده برای " + pair.hamtaImeis.join(" / ")
      : "بدون تأیید همتا";
  return (
    <tr>
      <td>
        <bdi className="imei-mono">
          <strong>{pair.numbers[0]}</strong>
        </bdi>
      </td>
      <td>
        <bdi className="imei-mono">{pair.numbers[1] ?? "—"}</bdi>
      </td>
      <td>{pair.modelName}</td>
      <td>
        <span className={"imei-badge " + state}>{pairLabels[state]}</span>
      </td>
      <td>
        {pair.unitCode && canTrace ? (
          <Link
            className="imei-mono"
            to={"/trace?" + new URLSearchParams({ q: pair.numbers[0] })}
          >
            {pair.unitCode}
          </Link>
        ) : (
          <bdi className="imei-mono">{pair.unitCode ?? "—"}</bdi>
        )}
      </td>
      <td className="imei-muted">
        {imeiDate(pair.latestMilestoneAt, true)}
        {pair.latestActorName && <> · {pair.latestActorName}</>}
      </td>
      <td>
        <span
          className={"imei-verify " + (activated ? "yes" : "no")}
          title={verified}
          aria-label={verified}
          role="img"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d={activated ? "m5 12 4 4L19 6" : "m7 7 10 10M17 7 7 17"} />
          </svg>
        </span>
      </td>
    </tr>
  );
}

/** @param {keyof typeof imeiHeaders} tab @param {(Pair|Order|Unit)[]} rows @param {string[]} context */
export function imeiReport(tab, rows, context) {
  if (tab === "orders")
    return {
      title: "گزارش دستورهای تولید",
      context,
      headers: imeiHeaders.orders,
      rows: rows
        .filter((order) => "colorName" in order)
        .map((order) => {
          const progress = productionProgress(order);
          return [
            order.code,
            order.modelName,
            order.lineName,
            order.colorName,
            imeiCount(order.count),
            imeiCount(order.allocated),
            imeiCount(progress.completed),
            imeiCount(progress.percent) + "٪",
            imeiDate(order.at),
            progress.status,
          ];
        }),
    };
  if (tab === "hamta")
    return {
      title: "گزارش وضعیت فعال‌سازی همتا",
      context,
      headers: imeiHeaders.hamta.slice(1, -1),
      rows: rows
        .filter((unit) => "orderCode" in unit)
        .map((unit) => [
          unit.numbers[0],
          unit.numbers[1] ?? "—",
          unit.modelName,
          imeiDate(unit.qcPassedAt),
          unit.hamtaStatus ? hamtaLabels[unit.hamtaStatus] : "—",
          unit.trackingCode ?? "—",
        ]),
    };
  return {
    title: "گزارش وضعیت IMEI",
    context,
    headers: [...imeiHeaders.pool.slice(0, 5), "کد رهگیری همتا"],
    rows: rows
      .filter((pair) => "row" in pair)
      .map((pair) => [
        pair.numbers[0],
        pair.numbers[1] ?? "—",
        pair.modelName,
        pairLabels[pairState(pair)],
        pair.unitCode ?? "—",
        pair.trackingCode ?? "—",
      ]),
  };
}
