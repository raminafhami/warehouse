import { useEffect, useRef, useState } from "react";
import logo from "../assets/reval-logo.png";

const printPreviewEvent = "reval:print-preview";
const date = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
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
  if (report.context.length) {
    const paragraph = document.createElement("p");
    paragraph.className = "report-print-context";
    paragraph.textContent = "فیلترهای اعمال‌شده " + report.context.join(" · ");
    container.append(paragraph);
  }
  const table = document.createElement("table");
  const heading = table.createTHead().insertRow();
  const index = document.createElement("th");
  index.scope = "col";
  index.textContent = "#";
  heading.append(index);
  for (const label of report.headers) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    heading.append(cell);
  }
  const body = table.createTBody();
  for (const [position, values] of report.rows.entries()) {
    const row = body.insertRow();
    row.insertCell().textContent = (position + 1).toLocaleString("fa-IR");
    for (const value of values) {
      const cell = row.insertCell();
      cell.textContent = value;
      if (
        /^[A-Za-z0-9]+(?:[._/-][A-Za-z0-9]+)*$/.test(value) &&
        value.length <= 32
      ) {
        cell.dir = "ltr";
      }
    }
  }
  container.append(table);
  return container;
}

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function PrintPreview({ profile }) {
  const dialog = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const documentView = useRef(/** @type {HTMLDivElement|null} */ (null));
  const article = useRef(/** @type {HTMLElement|null} */ (null));
  const sheet = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [title, setTitle] = useState("");
  const [rowCount, setRowCount] = useState(/** @type {number|null} */ (null));
  const [preparedAt, setPreparedAt] = useState("");

  useEffect(() => {
    /** @param {Event} event */
    function show(event) {
      const target = documentView.current;
      const modal = dialog.current;
      if (!target || !modal || modal.open) return;
      if (event instanceof window.CustomEvent && event.detail) {
        const report = /** @type {PrintDocument} */ (event.detail);
        setTitle(report.title);
        setPreparedAt(date.format(new Date()));
        setRowCount(report.rows.length);
        modal.dataset.report = "true";
        target.replaceChildren(reportContent(report));
        modal.showModal();
        return;
      }
      const source = document.querySelector("main.content");
      if (!source) return;
      delete modal.dataset.report;
      setRowCount(null);
      setPreparedAt(date.format(new Date()));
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
    function beforePrint() {
      if (
        !dialog.current?.open ||
        dialog.current.dataset.report !== "true" ||
        !article.current
      )
        return;
      sheet.current?.replaceChildren(article.current.cloneNode(true));
    }
    function afterPrint() {
      sheet.current?.replaceChildren();
    }
    window.addEventListener(printPreviewEvent, show);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener(printPreviewEvent, show);
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);

  return (
    <>
      <div ref={sheet} className="print-document-sheet" />
      <dialog
        className="panel editor print-preview"
        ref={dialog}
        aria-label="پیش‌نمایش PDF"
      >
        <header className="panel-heading">
          <h2>پیش‌نمایش PDF · {title}</h2>
        </header>
        <div className="print-preview-body">
          <article className="panel report-print-document" ref={article}>
            <div className="panel-heading print-preview-header">
              <img src={logo} alt="REVAL" />
              <div>
                <strong>سامانه یکپارچه مدیریت انبار، تولید و رهگیری</strong>
                <div>تاریخ و ساعت تولید {preparedAt}</div>
              </div>
            </div>
            <div className="panel-heading report-print-title">
              <h2>{title}</h2>
              <span>
                تهیه‌کننده {profile.name} ({profile.roleName})
              </span>
            </div>
            <div className="panel-pad" ref={documentView} />
          </article>
        </div>
        <footer className="panel-heading print-preview-footer">
          {rowCount !== null && (
            <span>{rowCount.toLocaleString("fa-IR")} ردیف برای چاپ</span>
          )}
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
    </>
  );
}
