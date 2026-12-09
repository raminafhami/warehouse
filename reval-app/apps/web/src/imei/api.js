/** @typedef {{id:string,name:string,code:string}} Option */
/** @typedef {Option & {imeiSlots:number,colorIds:string[]}} Model */
/** @typedef {{models:Model[],lines:Option[],colors:Option[],canImport:boolean,canViewImports:boolean,demo:boolean}} Options */
/** @typedef {{id:string,modelName:string,numbers:string[],row:number,status:"free"|"allocated"|"void",hamtaImeis?:string[],hamtaStatus?:HamtaStatus,hasError?:boolean,unitCode?:string|null,unitId?:string|null,latestMilestoneAt?:string,latestActorName?:string|null,trackingCode?:string|null}} Pair */
/** @typedef {{id:string,code:string,modelName:string,colorName:string,lineName:string,count:number,allocated:number,completed?:number,replacementDue:number,bomRevision:number,routingRevision:number,at:string}} Order */
/** @typedef {"pending"|"submitted"|"activated"|"error"} HamtaStatus */
/** @typedef {{id:string,code:string,orderCode:string,modelName:string,lineName:string,numbers:string[],state:"allocated"|"released"|"void",printedAt?:string,qcPassedAt?:string,imeiError?:string,hamtaStatus?:HamtaStatus,trackingCode?:string,evidenceFile?:{id:string,name:string},hamtaReason?:string,canApprove?:boolean,version:number}} Unit */
/** @typedef {{id:string,source:string,modelName:string,accepted:number,updated?:number,existing?:number,reconciliation?:{row:number,imei:string,status:string}[],errors:{row:number,code:string}[]}} ImportReport */
/** @typedef {{id:string,action:string,actorId:string,detail:Record<string,unknown>,at:string}} History */
/** @typedef {{order:Order,data:Unit[],count:number,access:{allocate:boolean,release:boolean,void:boolean,error:boolean}}} OrderDetail */

export const emptyOptions = /** @type {Options} */ ({
  models: [],
  lines: [],
  colors: [],
  canImport: false,
  canViewImports: false,
  demo: false,
});
export const hamtaLabels = {
  pending: "در انتظار همتا",
  submitted: "ارسال‌شده، نتیجه نامعلوم",
  activated: "فعال در همتا",
  error: "خطا",
};
export const pairLabels = {
  free: "آزاد",
  allocated: "تخصیص‌یافته",
  void: "ابطال‌شده",
  ...hamtaLabels,
};
export const unitLabels = {
  allocated: "تخصیص‌یافته",
  released: "آزادشده",
  void: "ابطال‌شده",
};
export const errorLabels = /** @type {Record<string,string>} */ ({
  SLOTS: "تعداد شناسه با تعداد سیم‌کارت مدل سازگار نیست.",
  CHECK_DIGIT: "شناسه باید ۱۵ رقم و دارای رقم کنترلی معتبر باشد.",
  SAME_PAIR: "دو شناسهٔ گوشی یکسان‌اند.",
  DUPLICATE: "حداقل یک شناسه قبلاً ثبت شده است.",
  HAMTA_CODE: "کد همتا خالی یا نامعتبر است.",
  HAMTA_CONFLICT: "برای این IMEI کد همتای متفاوتی قبلاً ثبت شده است.",
  MODEL_MISMATCH: "IMEI قبلاً برای مدل دیگری ثبت شده است.",
});
export const mismatchLabels = /** @type {Record<string,string>} */ ({
  MATCHED: "مطابق بانک و دارای کد همتا",
  INVALID_IMEI: "IMEI نامعتبر است.",
  NOT_IN_BANK: "IMEI در بانک ثبت نشده است.",
  MODEL_MISMATCH: "IMEI متعلق به مدل انتخاب‌شده نیست.",
  MISSING_HAMTA: "کد همتا برای این IMEI ثبت نشده است.",
  BLOCKED_IMEI: "IMEI ابطال شده یا دارای خطای باز است.",
  IMEI_ALREADY_USED: "IMEI قبلاً تخصیص یافته یا در سبد دیگری استفاده شده است.",
});

const date = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeZone: "Asia/Tehran",
});
const time = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});

/** @param {string|undefined} value @param {boolean} [withTime] */
export function imeiDate(value, withTime = false) {
  const timestamp = Date.parse(value ?? "");
  return Number.isNaN(timestamp)
    ? "—"
    : (withTime ? time : date).format(timestamp);
}

/** @param {Pair} pair */
export function pairState(pair) {
  return pair.status === "allocated"
    ? (pair.hamtaStatus ?? (pair.hasError ? "error" : "allocated"))
    : pair.status;
}

/** @param {number} count */
export const imeiCount = (count) => count.toLocaleString("fa-IR");
