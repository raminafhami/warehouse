import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "../request/identity.js";

/** @param {{ title: string, code: string, src: string, additional?:{code:string,src:string}[], onClose: () => void, beforePrint?: () => Promise<unknown> }} props */
export function BarcodeLabel({
  title,
  code,
  src,
  additional = [],
  onClose,
  beforePrint,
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
      className="panel editor barcode-label"
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!printing) onClose();
      }}
    >
      <h2>{title}</h2>
      {[{ code, src }, ...additional].map((label) => (
        <div key={label.src}>
          <p dir="ltr">{label.code}</p>
          <img
            src={label.src}
            alt={"بارکد " + label.code}
            onLoad={() => setLoaded((value) => value + 1)}
            onError={() => setError(true)}
          />
        </div>
      ))}
      {error && <p role="alert">بارکد بارگذاری نشد.</p>}
      {printError && <p role="alert">{printError}</p>}
      <div className="toolbar">
        <button
          className="primary"
          disabled={printing || error || loaded < 1 + additional.length}
          onClick={() => void print()}
        >
          چاپ بارکد
        </button>
        <button onClick={onClose} disabled={printing}>
          بستن
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
