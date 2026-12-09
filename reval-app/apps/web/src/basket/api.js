/** @typedef {{id:string,code:string,unitCode:string,orderCode:string,modelName:string,colorName:string,lineName:string,bomRevision:number,status:keyof typeof basketStatus,version:number,at:string,completedAt?:string,operatorName?:string,imei?:string,completedNeeds?:number,totalNeeds?:number,lineId:string,handedAt?:string,receivedAt?:string,needs:Need[]}} Basket */
/** @typedef {{skuId:string,skuCode:string,discrete?:boolean,skuName?:string,specification?:string,quantity:string,stationCode:string}} Need */
/** @typedef {{id:string,code:string,skuId:string,skuCode:string,cartonCode:string,quantity:string,state:keyof typeof partStatus,reason?:string}} Part */
/** @typedef {Pick<Part,"id"|"code"|"skuId"|"skuCode"|"quantity"> & {printed?:boolean}} PartLabel */
/** @typedef {{id:string,numbers:string[],labelVersion:string,printed:boolean,confirmed:boolean,state:"allocated"|"released"|"void",imeiError?:string,checks:{format:boolean,checksum:boolean,listed:boolean,unused:boolean}}} Unit */
/** @typedef {{basket:Basket,unit:Unit,parts:Part[],drafts:PartLabel[],coverage:Record<string,{allocated:string,remaining:string}>,access:{create:boolean,scan:boolean,edit:boolean,approve:boolean,transfer:boolean,receive:boolean,pdf:boolean,demo:boolean}}} Detail */
/** @typedef {{id:string,code:string,modelName:string,colorName:string,lineName:string,count:number,free:number}} OrderOption */
/** @typedef {{id:string,cartonCode:string,line:string}} Stock */
export const basketStatus = {
  preparing: "در حال آماده‌سازی",
  ready: "آماده تحویل",
  handed_over: "تحویل مونتاژ",
  received: "دریافت در مونتاژ",
  cancelled: "لغوشده",
};
export const partStatus = {
  printed: "در انتظار اسکن",
  allocated: "داخل سبد",
  installed: "نصب‌شده",
  defective: "معیوب",
  defect_store: "قرنطینهٔ معیوبی",
  supplier_return: "تحویل تأمین‌کننده",
  replacement_reserved: "جایگزین رزروشده",
  void: "برچسب ابطال‌شده",
  returned: "برگشت به خط",
};

const clock = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});
/** @param {string | undefined} at */
export const basketDate = (at) => (at ? clock.format(new Date(at)) : "—");
