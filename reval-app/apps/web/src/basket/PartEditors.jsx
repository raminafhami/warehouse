import { useState } from "react";
import { Link } from "react-router-dom";
import { FormDialog } from "../components/FormDialog.jsx";
import { Icon } from "../components/Icon.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage } from "../request/identity.js";
import { useCommand } from "../request/useCommand.js";

/** @typedef {import("./api.js").Basket} Basket */
/** @typedef {import("./api.js").Need} Need */
/** @typedef {import("./api.js").Part} Part */

const noStock = /** @type {import("./api.js").Stock[]} */ ([]);

/** @param {{basket:Basket,need:Need,label?:import("./api.js").PartLabel,bound?:Part,previous?:Part,locked:boolean,access:import("./api.js").Detail["access"],onPrint:()=>void,onScan:(code:string,custodyId:string)=>Promise<boolean>}} props */
export function PartPicking({
  basket,
  need,
  label,
  bound,
  previous,
  locked,
  access,
  onPrint,
  onScan,
}) {
  const [picked, setPicked] = useState("");
  const [code, setCode] = useState("");
  const stock = useResource(
    bound
      ? null
      : "/basket/" +
          basket.id +
          "/stock?" +
          new URLSearchParams({ skuId: need.skuId }),
    noStock,
    basket.version,
  );
  const source = stock.data.find((item) => item.id === picked) ?? stock.data[0];
  const format = (/** @type {string} */ amount) =>
    Number(amount).toLocaleString("fa-IR", { maximumFractionDigits: 6 });

  return (
    <>
      {label && <bdi className="basket-part-id">{label.code}</bdi>}
      <div className="basket-part-form">
        <label>۱. کارتن مبدأ (موجودی در اختیار تولید)</label>
        {bound ? (
          <span className="basket-source-card selected">
            <bdi>{bound.cartonCode}</bdi>
          </span>
        ) : (
          <>
            {stock.loading && <p role="status">در حال دریافت موجودی خط…</p>}
            {stock.error && <p role="alert">{stock.error}</p>}
            {!stock.loading && !stock.error && !stock.data.length && (
              <div className="basket-alert">
                کارتن «<bdi>{need.skuCode}</bdi>» در خط موجود نیست.{" "}
                <Link to="/handover">درخواست قطعه</Link>
              </div>
            )}
            {stock.data.map((item) => (
              <button
                type="button"
                key={item.id}
                className={
                  "basket-source-card" +
                  (source?.id === item.id ? " selected" : "")
                }
                aria-pressed={source?.id === item.id}
                disabled={locked}
                onClick={() => setPicked(item.id)}
              >
                <bdi>{item.cartonCode}</bdi>
                <span>باقی‌مانده {format(item.line)}</span>
              </button>
            ))}
          </>
        )}
      </div>
      {access.create && (
        <div className="basket-part-form">
          <label>۲. تولید و چاپ برچسب، نصب روی قطعه</label>
          <button
            type="button"
            className={
              "basket-button" +
              (label && label.printed !== false ? "" : " dark")
            }
            disabled={locked}
            onClick={onPrint}
          >
            <Icon name="printer" />
            {label && label.printed !== false
              ? "چاپ مجدد برچسب"
              : "چاپ برچسب قطعه"}
          </button>
        </div>
      )}
      {access.scan && (
        <form
          className="basket-part-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await onScan(code, source?.id ?? "")) setCode("");
          }}
        >
          <label htmlFor="basket-scan-part">۳. اسکن برچسب نصب‌شده</label>
          <div className="basket-scan">
            <Icon name="scan" />
            <input
              id="basket-scan-part"
              name="partCode"
              aria-label="اسکن برچسب قطعه"
              placeholder="اسکن برچسب قطعه…"
              dir="ltr"
              required
              maxLength={80}
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <button
              type="submit"
              className="basket-button primary"
              disabled={locked}
            >
              ثبت
            </button>
          </div>
          {access.demo && label && label.printed !== false && (
            <div className="basket-scan-examples">
              <button type="button" onClick={() => setCode(label.code)}>
                برچسب صحیح
              </button>
              <button
                type="button"
                onClick={() =>
                  setCode("356938035643809-" + label.skuCode + "-01")
                }
              >
                برچسب گوشی دیگر
              </button>
              {previous && (
                <button type="button" onClick={() => setCode(previous.code)}>
                  اسکن تکراری
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setCode(label.code.replace(/-[^-]+-([^-]+)$/, "-OTHER-$1"))
                }
              >
                نوع اشتباه
              </button>
            </div>
          )}
        </form>
      )}
    </>
  );
}
/** @param {{basket:Basket,part:Part,close:()=>void,saved:()=>void}} props */
export function RemovePartEditor({ basket, part, close, saved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const command = useCommand();
  const title = part.state === "printed" ? "ابطال برچسب" : "برگشت قطعه به خط";
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function remove(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const reason = new FormData(event.currentTarget).get("reason");
    try {
      await command("/basket/" + basket.id + "/parts/" + part.id + "/remove", {
        version: basket.version,
        reason,
      });
      saved();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormDialog title={title} onClose={close} busy={busy}>
      <form onSubmit={remove}>
        <p>
          <bdi>{part.code}</bdi> · {part.skuCode} · {part.quantity}
        </p>
        <label>
          علت
          <textarea name="reason" required maxLength={500} />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="toolbar">
          <button className="primary" disabled={busy}>
            ثبت
          </button>
          <button type="button" disabled={busy} onClick={close}>
            انصراف
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
