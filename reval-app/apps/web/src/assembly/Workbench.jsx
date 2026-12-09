import "./assembly.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { assemblyNumber, stages } from "./api.js";

/** @param {{icon:"pdf"|"scan"|"check"|"cpu"}} props */
export function AssemblyIcon({ icon }) {
  const paths = {
    pdf: "M6 2h9l5 5v15H6zM14 2v6h6M9 15h1.5a1.5 1.5 0 0 0 0-3H9v5M14 12v5M14 12h2M14 14.5h1.5",
    scan: "M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4M7 8v8m3-8v8m4-8v8m3-8v8",
    check: "m5 12 4 4L19 6",
    cpu: "M6 6h12v12H6zM9 9h6v6H9zM3 9h3m-3 6h3m12-6h3m-3 6h3M9 3v3m6-3v3m-6 12v3m6-3v3",
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d={paths[icon]} />
    </svg>
  );
}

/** @param {{status:string}} props */
export function AssemblyBadge({ status }) {
  return (
    <span className={"assembly-badge " + status}>
      {stages[status] ?? status}
    </span>
  );
}

/** @param {{imei?:string,unitCode:string,modelName:string,station:string,status:string,attempt:number,maxRetests:number,completed:number,total:number,canTrace?:boolean}} props */
export function PhoneSummary({
  imei,
  unitCode,
  modelName,
  station,
  status,
  attempt,
  maxRetests,
  completed,
  total,
  canTrace,
}) {
  return (
    <section className="panel assembly-phone">
      <div className="assembly-phone-head">
        <dl>
          <div>
            <dt>IMEI</dt>
            <dd>
              <bdi className="assembly-imei">{imei ?? "—"}</bdi>
            </dd>
          </div>
          <div>
            <dt>شناسه گوشی</dt>
            <dd>
              <bdi>{unitCode}</bdi>
            </dd>
          </div>
          <div>
            <dt>مدل</dt>
            <dd>
              <strong>{modelName}</strong>
            </dd>
          </div>
          <div>
            <dt>مرحله فعلی</dt>
            <dd>
              <strong>{station}</strong>
            </dd>
          </div>
          <div>
            <dt>تلاش</dt>
            <dd>
              <strong>
                {assemblyNumber(attempt)} از {assemblyNumber(maxRetests + 1)}
              </strong>
            </dd>
          </div>
        </dl>
        <div className="assembly-actions">
          <AssemblyBadge status={status} />
          {canTrace && imei && (
            <Link
              className="assembly-button small"
              to={"/trace?" + new URLSearchParams({ q: imei })}
            >
              پرونده گوشی
            </Link>
          )}
        </div>
      </div>
      <div className="assembly-progress">
        <span>پیشرفت مونتاژ</span>
        <progress
          aria-label="پیشرفت مونتاژ"
          max={Math.max(1, total)}
          value={completed}
        />
        <strong>
          {assemblyNumber(completed)} از {assemblyNumber(total)} مرحله
        </strong>
      </div>
    </section>
  );
}

/** @param {{label:string,placeholder:string,disabled?:boolean,autoFocus?:boolean,onScan:(code:string)=>Promise<boolean>}} props */
export function AssemblyScan({
  label,
  placeholder,
  disabled,
  autoFocus,
  onScan,
}) {
  const [code, setCode] = useState("");
  return (
    <form
      className="assembly-scan"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!disabled && (await onScan(code))) setCode("");
      }}
    >
      <label>
        <AssemblyIcon icon="scan" />
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          autoFocus={autoFocus}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          required
          disabled={disabled}
          maxLength={80}
        />
      </label>
      <button className="assembly-button primary" disabled={disabled}>
        {label}
      </button>
    </form>
  );
}
