import { useEffect, useRef, useState } from "react";
import logo from "../assets/reval-logo.png";

const printPreviewEvent = "reval:print-preview";
const date = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeZone: "Asia/Tehran",
});

/** @typedef {{title:string, context:string[], headers:string[], rows:string[][]}} PrintDocument */

export function openPrintPreview() {
  window.dispatchEvent(new Event(printPreviewEvent));
}

/** @param {PrintDocument} report */
export function openReportPrintPreview(report) {
  window.dispatchEvent(
    new window.CustomEvent(printPreviewEvent, { detail: report }),
  );
}

/** @param {PrintDocument} report */
function reportContent(report) {
  const container = document.createElement("div");
  for (const line of report.context) {
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    container.append(paragraph);
  }
  const table = document.createElement("table");
  const heading = table.createTHead().insertRow();
  for (const label of report.headers) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    heading.append(cell);
  }
  const body = table.createTBody();
  for (const values of report.rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  container.append(table);
  return container;
}

export function PrintPreview() {
  const dialog = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const documentView = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [title, setTitle] = useState("");

  useEffect(() => {
    /** @param {Event} event */
    function show(event) {
      const target = documentView.current;
      const modal = dialog.current;
      if (!target || !modal || modal.open) return;
      if (event instanceof window.CustomEvent && event.detail) {
        const report = /** @type {PrintDocument} */ (event.detail);
        setTitle(report.title);
        target.replaceChildren(reportContent(report));
        modal.showModal();
        return;
      }
      const source = document.querySelector("main.content");
      if (!source) return;
      setTitle(source.querySelector("h1")?.textContent?.trim() || "REVAL");
      const copy = /** @type {HTMLElement} */ (source.cloneNode(true));
      copy.className = "page-stack";
      copy
        .querySelectorAll(
          "dialog, button, input, select, textarea, .tabs, .pagination, .toolbar, .page-header, nav",
        )
        .forEach((element) => element.remove());
      for (const link of copy.querySelectorAll("a"))
        link.replaceWith(document.createTextNode(link.textContent ?? ""));
      for (const element of copy.querySelectorAll("[id]"))
        element.removeAttribute("id");
      target.replaceChildren(copy);
      modal.showModal();
    }
    window.addEventListener(printPreviewEvent, show);
    return () => window.removeEventListener(printPreviewEvent, show);
  }, []);

  return (
    <dialog
      className="panel editor print-preview"
      ref={dialog}
      aria-label="پیش‌نمایش PDF"
    >
      <header className="panel-heading">
        <h2>پیش‌نمایش PDF · {title}</h2>
      </header>
      <div className="print-preview-body">
        <article className="panel">
          <div className="panel-heading print-preview-header">
            <div>
              <strong>{title}</strong>
              <div>{date.format(new Date())}</div>
            </div>
            <img src={logo} alt="REVAL" />
          </div>
          <div className="panel-pad" ref={documentView} />
        </article>
      </div>
      <footer className="panel-heading print-preview-footer">
        <button type="button" onClick={() => dialog.current?.close()}>
          بستن
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => window.print()}
        >
          چاپ / ذخیره PDF
        </button>
      </footer>
    </dialog>
  );
}
