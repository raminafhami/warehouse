import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "../request/identity.js";

/** @param {{ title: string, code: string, src: string, additional?:{code:string,src:string}[], onClose: () => void, beforePrint?: () => Promise<unknown>, logistics?: {context:string, entries: Record<string,{kind:string,description:string}>}, production?:{height:25|30,entries:Record<string,{title:string,subtitle:string,footer:string}>}, packing?:{kind:"box"|"master",model:string,color:string,codes?:string[],footnote?:string} }} props */
export function BarcodeLabel({
  title,
  code,
  src,
  additional = [],
  onClose,
  beforePrint,
  logistics,
  production,
  packing,
}) {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const [loaded, setLoaded] = useState(0);
  const [error, setError] = useState(false);
  const [printError, setPrintError] = useState("");
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  async function print() {
    if (printing) return;
    setPrinting(true);
    setPrintError("");
    try {
      await beforePrint?.();
      window.print();
    } catch (error) {
      setPrintError(errorMessage(error));
    } finally {
      setPrinting(false);
    }
  }
  return createPortal(
    <dialog
      className={
        "panel editor barcode-label" +
        (logistics ? " receiving-labels" : "") +
        (production
          ? " basket-label-print basket-label-" + production.height
          : "") +
        (packing ? " package-label package-label-" + packing.kind : "")
      }
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!printing) onClose();
      }}
    >
      {logistics && (
        <style media="print">{"@page { size: 70mm 40mm; margin: 0; }"}</style>
      )}
      {production && (
        <style media="print">{`@page { size: 50mm ${production.height}mm; margin: 0; }`}</style>
      )}
      {packing && (
        <style media="print">{`@page { size: ${packing.kind === "box" ? "70mm 40mm" : "100mm 75mm"}; margin: 0; }`}</style>
      )}
      <h2>{title}</h2>
      {packing ? (
        <article className="package-label-sheet">
          <header>
            <b>{packing.model}</b>
            <span>{packing.color}</span>
          </header>
          {[{ code, src }, ...additional].map((label, index) => (
            <div key={label.src} className="package-barcode">
              {packing.kind === "box" && <b>IMEI{index + 1}</b>}
              <section>
                <img
                  src={label.src}
                  alt={"بارکد " + label.code}
                  onLoad={() => setLoaded((value) => value + 1)}
                  onError={() => setError(true)}
                />
                <bdi>{label.code}</bdi>
              </section>
            </div>
          ))}
          {!!packing.codes?.length && (
            <ol>
              {packing.codes.map((value) => (
                <li key={value}>
                  <bdi>{value}</bdi>
                </li>
              ))}
            </ol>
          )}
          {packing.footnote && <small>{packing.footnote}</small>}
        </article>
      ) : production ? (
        <div className="basket-label-grid">
          {[{ code, src }, ...additional].map((label) => {
            const entry = production.entries[label.code];
            return (
              <article key={label.src}>
                <header>
                  <b>{entry?.title}</b>
                  <span>{entry?.subtitle}</span>
                </header>
                <img
                  src={label.src}
                  alt={"بارکد " + label.code}
                  onLoad={() => setLoaded((value) => value + 1)}
                  onError={() => setError(true)}
                />
                <bdi>{label.code}</bdi>
                <small>{entry?.footer}</small>
              </article>
            );
          })}
        </div>
      ) : logistics ? (
        <div className="receiving-label-grid">
          {[{ code, src }, ...additional].map((label) => (
            <article key={label.src}>
              <small>{logistics.entries[label.code]?.kind}</small>
              <img
                src={label.src}
                alt={"بارکد " + label.code}
                onLoad={() => setLoaded((value) => value + 1)}
                onError={() => setError(true)}
              />
              <p dir="ltr">{label.code}</p>
              <small>{logistics.entries[label.code]?.description}</small>
              <small className="receiving-label-context">
                {logistics.context}
              </small>
            </article>
          ))}
        </div>
      ) : (
        [{ code, src }, ...additional].map((label) => (
          <div key={label.src}>
            <p dir="ltr">{label.code}</p>
            <img
              src={label.src}
              alt={"بارکد " + label.code}
              onLoad={() => setLoaded((value) => value + 1)}
              onError={() => setError(true)}
            />
          </div>
        ))
      )}
      {logistics && (
        <p className="receiving-label-note">
          Code 128 · برچسب ۷۰×۴۰ میلی‌متر · در پنجره چاپ، چاپگر برچسب را انتخاب
          کنید.
        </p>
      )}
      {error && <p role="alert">بارکد بارگذاری نشد.</p>}
      {printError && <p role="alert">{printError}</p>}
      <div className="toolbar">
        <button
          className="primary"
          disabled={printing || error || loaded < 1 + additional.length}
          onClick={() => void print()}
        >
          {logistics
            ? "چاپ " +
              (1 + additional.length).toLocaleString("fa-IR") +
              " برچسب"
            : "چاپ بارکد"}
        </button>
        <button onClick={onClose} disabled={printing}>
          بستن
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
