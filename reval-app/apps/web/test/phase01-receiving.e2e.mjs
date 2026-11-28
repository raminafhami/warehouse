import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { URL, pathToFileURL } from "node:url";

const {
  REVAL_E2E_ORIGIN,
  REVAL_E2E_ADMIN,
  REVAL_E2E_PASSWORD,
  REVAL_PLAYWRIGHT_MODULE = "playwright",
  REVAL_BROWSER_EXECUTABLE,
  REVAL_E2E_SCREENSHOTS,
  REVAL_PROTOTYPE,
} = process.env;
const origin = new URL(REVAL_E2E_ORIGIN ?? "http://127.0.0.1:41984");
assert.equal(
  origin.hostname,
  "127.0.0.1",
  "Use an isolated loopback REVAL fixture.",
);
assert.ok(
  REVAL_E2E_ADMIN && REVAL_E2E_PASSWORD,
  "Provide a disposable bootstrap account.",
);
const require = createRequire(import.meta.url);
const { chromium } = require(REVAL_PLAYWRIGHT_MODULE);
const browser = await chromium.launch({
  executablePath: REVAL_BROWSER_EXECUTABLE,
});
const viewport = { width: 1440, height: 1000 };
try {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => {
    globalThis.print = () =>
      globalThis.document.documentElement.setAttribute(
        "data-reval-test-print",
        "true",
      );
  });
  const headers = { Origin: origin.origin };
  async function post(route, data) {
    const response = await page.request.post(
      new URL("/api/v1" + route, origin).href,
      { headers, data },
    );
    assert.ok(response.ok(), route + " returned HTTP " + response.status());
    return response.status() === 204
      ? undefined
      : (await response.json()).result;
  }
  const signedIn = await post("/auth/login", {
    username: REVAL_E2E_ADMIN,
    password: REVAL_E2E_PASSWORD,
  });
  if (signedIn.mustChangePassword) {
    await post("/auth/password", {
      currentPassword: REVAL_E2E_PASSWORD,
      newPassword: randomBytes(20).toString("hex"),
    });
  }
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  const add = (kind, code, data = {}, parentId) =>
    post("/master/" + kind, { code, name: code, data, parentId });
  const unit = await add("units", "U-" + suffix);
  const part = await add("partTypes", "BAT", {
    unitId: unit.id,
    minLineStock: 5,
    serialTracking: true,
  });
  const branch = await add("branches", "BR-" + suffix);
  const warehouse = await add("warehouses", "WH-" + suffix, {}, branch.id);
  const supplier = await add("suppliers", "SUP-" + suffix, {
    phone: "02100000000",
    items: ["BAT-" + suffix],
  });
  const sku = await add("skus", "BAT-" + suffix, {
    partTypeId: part.id,
    supplierId: supplier.id,
    specification: "4V",
  });

  await page.goto(new URL("/shipments", origin).href);
  await page.getByRole("button", { name: "ثبت محموله جدید" }).click();
  const dialog = page.getByRole("dialog");
  const destination = dialog.locator("[name='warehouseId']");
  await destination.waitFor({ state: "attached" });
  if ((await destination.getAttribute("type")) === "hidden")
    assert.equal(await destination.inputValue(), warehouse.id);
  else await destination.selectOption(warehouse.id);
  await dialog.getByLabel("تأمین‌کننده").selectOption(supplier.id);
  await dialog.getByLabel("شماره بارنامه / سند حمل").fill("BL-" + suffix);
  await dialog.getByLabel("تعداد کارتن طبق بارنامه").fill("1");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "waybill.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/az+S1sAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await dialog.getByRole("button", { name: /ایجاد و ادامه/ }).click();
  await page.waitForURL(/\/shipments\/[a-f0-9]{24}$/i);
  const digits = Date.now().toString();
  await page.getByLabel("بارکد پالت").fill("PLT-1405-" + digits);
  await page.getByRole("button", { name: "ثبت پالت", exact: true }).click();
  await page.getByLabel("کد کالا").selectOption(sku.id);
  await page.getByLabel("تعداد قطعه").fill("۵");
  await page.getByLabel("شماره فاکتور").fill("INV-" + suffix);
  await page.getByLabel("بارکد کارتن").fill("CTN-1405-" + digits);
  await page.getByRole("button", { name: "ثبت کارتن", exact: true }).click();
  await page
    .getByRole("cell", { name: "INV-" + suffix, exact: true })
    .waitFor();
  await page.reload();
  await page
    .getByRole("cell", { name: "INV-" + suffix, exact: true })
    .waitFor();

  const preview = page.waitForResponse((response) =>
    response.url().endsWith("/waybill?preview=1"),
  );
  await page.getByRole("button", { name: "تصویر بارنامه" }).click();
  assert.equal((await preview).status(), 200);
  await page.locator("img[alt='تصویر بارنامه']").waitFor();
  if (REVAL_E2E_SCREENSHOTS) {
    await mkdir(REVAL_E2E_SCREENSHOTS, { recursive: true });
    await page.screenshot({
      path: path.join(REVAL_E2E_SCREENSHOTS, "shipment-branch.png"),
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "چاپ برچسب پالت و کارتن" }).click();
  const labels = page.getByRole("dialog", {
    name: "برچسب‌های بارکد پالت و کارتن",
  });
  await labels.getByRole("img", { name: "بارکد PLT-1405-" + digits }).waitFor();
  await labels.getByRole("img", { name: "بارکد CTN-1405-" + digits }).waitFor();
  const printed = page.waitForResponse((response) =>
    response.url().endsWith("/labels/print"),
  );
  await labels.getByRole("button", { name: "چاپ بارکد" }).click();
  assert.equal((await printed).status(), 204);
  await page.locator("html[data-reval-test-print='true']").waitFor();
  await labels.getByRole("button", { name: "بستن" }).click();
  await page.getByRole("button", { name: "تأیید دریافت", exact: true }).click();
  await page.getByText("دریافت و گردش موجودی ثبت شد.").waitFor();
  await page.goto(new URL("/shipments", origin).href);
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  const report = page.getByRole("dialog", { name: "پیش‌نمایش PDF" });
  await report.getByText("گزارش محموله‌های ورودی", { exact: true }).waitFor();
  await report
    .getByRole("cell", { name: "BL-" + suffix, exact: true })
    .waitFor();
  await report.getByRole("button", { name: "بستن", exact: true }).click();
  await page.goto(new URL("/inventory", origin).href);
  await page
    .getByRole("button", { name: "خلاصه بر اساس قطعه و تأمین‌کننده" })
    .click();
  await page.getByRole("heading", { name: "بر اساس نوع قطعه" }).waitFor();
  await page.getByText("زیر حداقل", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "بر اساس تأمین‌کننده" }).waitFor();
  await page.getByRole("cell", { name: supplier.name, exact: true }).waitFor();
  if (REVAL_E2E_SCREENSHOTS) {
    await page.screenshot({
      path: path.join(REVAL_E2E_SCREENSHOTS, "inventory-summary-branch.png"),
    });
  }

  if (REVAL_E2E_SCREENSHOTS && REVAL_PROTOTYPE) {
    const reference = await browser.newPage({ viewport });
    await reference.route(/^https?:\/\//, (route) => route.abort());
    const url = pathToFileURL(REVAL_PROTOTYPE).href;
    await reference.goto(url);
    await reference.getByRole("button", { name: "ورود به سامانه" }).click();
    await reference.getByRole("link", { name: "ورود محموله" }).click();
    await reference.getByRole("button", { name: "ثبت محموله جدید" }).click();
    await reference.screenshot({
      path: path.join(REVAL_E2E_SCREENSHOTS, "shipment-prototype-form.png"),
    });
    await reference
      .getByRole("button", { name: "انصراف", exact: true })
      .click();
    await reference
      .getByRole("link", { name: "موجودی انبار", exact: true })
      .click();
    await reference.getByRole("tab", { name: /خلاصه بر اساس قطعه/ }).click();
    await reference.getByText("بر اساس نوع قطعه", { exact: true }).waitFor();
    await reference.screenshot({
      path: path.join(REVAL_E2E_SCREENSHOTS, "inventory-summary-prototype.png"),
    });
    await page.goto(new URL("/shipments", origin).href);
    await page.getByRole("button", { name: "ثبت محموله جدید" }).click();
    await page.getByRole("dialog").getByLabel("تأمین‌کننده").waitFor();
    await page.screenshot({
      path: path.join(REVAL_E2E_SCREENSHOTS, "shipment-branch-form.png"),
    });
  }
  console.log(
    "PASS: browser receiving, persisted invoice, waybill preview, audited label print and stock receipt",
  );
} finally {
  await browser.close();
}
