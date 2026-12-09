/** @typedef {{id:string,code:string,name:string,lineId:string,lineName:string,maxRetests:number}} Station */
/** @typedef {{id:string,name:string}} Option */
/** @typedef {{id:string,code:string,unitCode:string,modelId:string,modelName:string,orderCode:string,status:string,visitId?:string,imei?:string,stationId:string,stationCode:string,stationName?:string,routeIndex:number,routeLength:number,maxRetests:number,attempt?:number}} QueueItem */
/** @typedef {{models:(Option&{stationIds:string[]})[],counts:{stationId:string,modelId:string,count:number}[]}} LineBoard */
/** @typedef {{items:QueueItem[],count:number,models:Option[],access:{scan:boolean,pdf:boolean}}} Queue */
/** @typedef {{id:string,unitCode:string,imei?:string,stationCode:string,stationName:string,lineName:string,modelName:string,status:"installing"|"testing"|"transferred",version:number,index:number,enteredName?:string,entryAt:string,completedAt?:string,exitAt?:string}} Visit */
/** @typedef {{id:string,code:string,name:string,results:string[]}} Test */
/** @typedef {{id:string,visitId:string,unitCode:string,imei?:string,actorName?:string,partCode?:string,testId:string,testName:string,stationName:string,answer:string,outcome:keyof typeof outcomes,attempt:number,revision:number,replacesId?:string,reason?:string,at:string}} Result */
/** @typedef {{_id:{testId:string,name:string,routingVersionId:string},total:number,failed:number,review:number,retests:number}} Rate */
/** @typedef {{visit:Visit,basketCode:string,routeLength:number,history:Visit[],defects:import('../pages/DefectActions.jsx').Defect[],canOpenDefect:boolean,settings:{operation:string,requirements:string[],tests:Test[],maxRetests:number},needs:import('../basket/api.js').Need[],parts:import('../basket/api.js').Part[],results:Result[],access:{install:boolean,complete:boolean,test:boolean,correct:boolean,transfer:boolean}}} VisitDetail */
export const outcomes = { pass: "قبول", fail: "رد", review: "نیازمند بررسی" };
/** @type {Record<string,string>} */
export const stages = {
  queued: "منتظر ورود",
  installing: "در حال مونتاژ",
  testing: "در انتظار کنترل کیفیت",
  transferred: "منتقل‌شده",
};

/** @param {number} number */
export const assemblyNumber = (number) => number.toLocaleString("fa-IR");

const date = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Tehran",
});
/** @param {string|undefined} timestamp */
export function assemblyDate(timestamp) {
  const parsed = Date.parse(timestamp ?? "");
  return Number.isNaN(parsed) ? "—" : date.format(parsed);
}
