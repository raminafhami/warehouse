import { request } from "../request/identity.js";

/** @typedef {{id:string, code:string, supplierName:string, warehouseName:string, scope:Record<string,string>, waybillNumber:string, purchaseOrder:string, notes:string, expectedCartons:number, scannedCartons:number, receivedCartons:number, quarantinedCartons:number, palletCount:number, status:"receiving"|"discrepancy"|"approved", version:number, createdAt:string, createdByName?:string, totalPieces?:string, waybill?:{fileId:string,name:string,size:number,contentType:string,uploadedAt?:string,uploadedBy?:string}, discrepancy?:{reason:string,kind?:"short"|"over"|"damaged"|"type",countDifference:number}, resolution?:{reason:string}}} Shipment */
/** @typedef {{id:string,code:string,name:string}} Choice */
/** @typedef {{id:string,code:string,generated?:boolean,placement?:{locationId:string,code:string}}} Pallet */
/** @typedef {{id:string,palletId:string,code:string,skuCode:string,skuName?:string,partName?:string,partTypeId?:string,locationCode?:string|null,lot?:string,invoice?:string,boardImeis?:string[],quantity:string,condition:"accepted"|"quarantine",state:"scanned"|"received"}} Carton */
/** @typedef {{id:string,at:string,cartonCount:number,quarantinedCount:number,totalReceived:number,reason:string}} Receipt */
/** @typedef {Choice & {occupied:boolean,allowedPartTypeIds?:string[],restrictedToModels:boolean}} PlacementLocation */
/** @typedef {{shipment:Shipment,pallets:Pallet[],cartons:Carton[],receipts:Receipt[],skus:(Choice & {specification?:string,trackBoardImei?:boolean})[],locations:PlacementLocation[]}} ShipmentDetail */
export const statusLabels = {
  receiving: "در حال ثبت",
  discrepancy: "مغایرت باز",
  approved: "تأییدشده",
};
export const dateLabel = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Tehran",
});

/** @param {File} file */
export async function prepareWaybill(file) {
  const limit = 1536 * 1024;
  if (file.type === "application/pdf" && file.size <= limit) return file;
  if (file.type === "image/png" || file.type === "image/jpeg") {
    const image = await globalThis.createImageBitmap(file).catch(() => {
      throw new Error("تصویر قابل خواندن نیست.");
    });
    try {
      const ratio = Math.min(1, 1600 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("آماده‌سازی تصویر بارنامه ممکن نیست.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.82),
      );
      if (blob instanceof Blob && blob.size <= limit)
        return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {
          type: "image/jpeg",
        });
    } finally {
      image.close();
    }
  }
  throw new Error("فایل JPG، PNG یا PDF تا حداکثر ۱٫۵ مگابایت انتخاب کنید.");
}

/** @param {string} id @param {File} file */
export function uploadWaybill(id, file) {
  return request("/shipments/" + id + "/waybill", {
    method: "PUT",
    body: file,
    headers: { "X-Filename": encodeURIComponent(file.name) },
  });
}

/** @param {import("../request/identity.js").Profile} profile @param {Shipment} shipment @param {string} action */
export function allowShipmentAction(profile, shipment, action) {
  return (
    profile.permissions.includes("shipments:" + action) &&
    (profile.organizationWide ||
      profile.scopes.some(
        (scope) =>
          Object.keys(scope).length > 0 &&
          Object.entries(scope).every(
            ([key, value]) => shipment.scope[key] === value,
          ),
      ))
  );
}
