# نقشه API فعلی

## داشبورد در فاز ۰۴

- `GET /api/v1/dashboard?lineId=&period=1` به مجوز مشاهدهٔ داشبورد نیاز دارد. بازه‌های صریح `1`، `7` و `30` بر تولید، آزمون‌های کیفیت نهایی و خرابی اعمال می‌شوند. در پیش‌فرض، پاسخ `trendDays=14` و `defectDays=30` برمی‌گرداند.
- `finishedStock` تنها برای دارندهٔ مجوز مشاهدهٔ محصول نهایی برمی‌گردد و از کارتن‌های جانمایی‌شده در محدودهٔ کاربر شمارش می‌شود. فیلد موجود `packed` همچنان شمار جداگانهٔ بسته‌بندی را برمی‌گرداند.
- `rawStock` ماندهٔ حساب دریافت و انبار را به شکل مقدار اعشاری متنی برمی‌گرداند. این شاخص موجودی جاری برای مشاهده‌کنندهٔ مجاز انبار و نمای همهٔ خطوط است. `receivedCartons` برای سازگاری در پاسخ می‌ماند.

## توزیع محصول

- `GET /api/v1/distribution/options` انبارهای مجاز، مدل‌ها و فروشندگان فعال را برای فرم‌ها می‌دهد. `GET/POST /api/v1/distribution/dealers` فهرست و ثبت فروشنده و `POST /api/v1/distribution/dealers/:id/status` فعال یا غیرفعال‌کردن را پوشش می‌دهد.
- `GET/POST /api/v1/distribution/orders` فهرست و ثبت سفارش را پوشش می‌دهد. `GET /api/v1/distribution/orders/:id` جزئیات نسخه‌دار و `GET /api/v1/distribution/orders/:id/available` موجودی آزاد هم‌مدل را برمی‌گرداند. عملیات `allocate`، `scan` و `deliver` زیر همین شناسه با POST، شمارهٔ نسخه و کلید تکرار ثبت می‌شوند.
- نمای ارسال، تعداد تحویلی، IMEI فروشنده، تاریخچهٔ خروج و وضعیت سفارش‌ها در `/api/v1/reports` در دسترس‌اند. جزئیات رهگیری گوشی، سند خروج و تحویل را در محدودهٔ مجاز دریافت می‌کند.

## چاپ گزارش

- `GET /api/v1/reports?print=true` با مجوز `reports:view` و `reports:pdf` تمام ردیف‌های مرتب و فیلترشده را مستقل از شماره و اندازهٔ صفحه به شکل JSON جریانی برای چاپ برمی‌گرداند.

## تغییرات شاخهٔ فاز ۰۱

- `GET /api/v1/inventory/stock-summary` ماندهٔ انبار، در راه و کنار خط را بر اساس نوع قطعه و تأمین‌کننده تجمیع می‌کند و دامنهٔ کاربر را اعمال می‌کند.
- `GET /api/v1/handover/deliveries/:id/export` فقط سند همان حواله را با مجوز مشاهده و PDF برمی‌گرداند.
- `GET /api/v1/shipments/:id/waybill?preview=1` بارنامه را با مجوز مشاهدهٔ محموله به شکل inline تحویل می‌دهد.
- `POST /api/v1/shipments/:id/labels/print` درخواست چاپ یک برچسب یا مجموعهٔ محموله را با هویت کاربر در ممیزی ثبت می‌کند.
- `GET /api/v1/shipments/export?all=true` همهٔ محموله‌های منطبق با فیلتر و دامنه را همراه با شمار قطعات غیرحذف‌شده به پیش‌نمایش PDF می‌دهد.
- `POST /api/v1/shipments/:id/cartons` شمارهٔ اختیاری فاکتور و مقدار با ارقام فارسی و عربی را پردازش می‌کند.
- `PATCH /api/v1/master/models/:id` و `PATCH /api/v1/master/suppliers/:id` تغییر مشخصات را با کنترل نسخه و مجوز ثبت می‌کنند.
- `POST /api/v1/inventory/cartons/:id/adjustments` از مقادیر پیش و پس از اصلاح در دفتر گردش و ممیزی نگهداری می‌کند.

مخزن `raminafhami/warehouse` در commit `8a90daee603dbed53ed23fe22c2e499ec65775ff`، پوشه `reval-app`.
پیشوند `/api/v1` در `apps/api/src/app.js` تعریف شده است. فهرست زیر از routeهای رشته‌ای ثابت استخراج شده است. ثبت endpoint معنای تأیید رفتار، قرارداد پاسخ یا سطح دسترسی آن را ندارد. مسیرهای ساخته‌شده با helper و نام پویا ممکن است نیازمند بررسی جداگانه باشند.

## مسیرهای UI و Router مرتبط

- `/login` — ورود و پوسته — `apps/api/src/identity/routes.js`
- `/users` — کاربران و نقش‌ها — `apps/api/src/identity/routes.js`
- `/master` — اطلاعات پایه — `apps/api/src/catalog/routes.js`
- `/shipments` — ورود و دریافت — `apps/api/src/shipments/routes.js`
- `/inventory` — موجودی و جانمایی — `apps/api/src/inventory/routes.js`
- `/handover` — تحویل به تولید — `apps/api/src/handover/routes.js`
- `/imei` — IMEI و برنامه تولید — `apps/api/src/imei/routes.js`
- `/basket` — آماده‌سازی سبد — `apps/api/src/basket/routes.js`
- `/assembly` — مونتاژ — `apps/api/src/assembly/routes.js`
- `/stage-qc` — کیفیت مرحله‌ای — `apps/api/src/assembly/routes.js`
- `/final-qc` — کیفیت نهایی و بسته‌بندی — `apps/api/src/finished/routes.js`. `GET /api/v1/final-qc/:id` چک‌لیست مرتب را برمی‌گرداند. `POST /api/v1/final-qc/:id/label` در صدور اولیه تأیید همهٔ موارد چیدمان را در `checklist` می‌گیرد. `POST /api/v1/final-qc/:id/pack` چک‌لیست کامل و اسکن هر جایگاه را می‌گیرد.
- `/defects` — قطعات معیوب و مرجوعی — `apps/api/src/defects/routes.js`
- `/finished` — محصول نهایی و توزیع — `apps/api/src/finished/routes.js`
- `/` — داشبورد — `apps/api/src/insights/routes.js`
- `/trace` — رهگیری یکپارچه — `apps/api/src/insights/routes.js`
- `/reports` — گزارش و خروجی PDF — `apps/api/src/insights/routes.js`
- `/audit` — ممیزی — `apps/api/src/identity/routes.js`

## مسیرهای استخراج‌شده (123)

- `GET /api/v1/health/live` — `app.js:17`
- `GET /api/v1/health/ready` — `app.js:24`
- `GET /api/v1/options` — `assembly/routes.js:58`
- `GET /api/v1/queue` — `assembly/routes.js:90`
- `GET /api/v1/testing` — `assembly/routes.js:229`
- `GET /api/v1/results` — `assembly/routes.js:249`
- `POST /api/v1/entry` — `assembly/routes.js:344`
- `GET /api/v1/visits/:id` — `assembly/routes.js:356`
- `POST /api/v1/visits/:id/` — `assembly/routes.js:368`
- `GET /api/v1/options` — `basket/routes.js:117`
- `GET /api/v1/lines` — `basket/routes.js:186`
- `GET /api/v1/` — `basket/routes.js:199`
- `GET /api/v1/:id` — `basket/routes.js:241`
- `GET /api/v1/:id/stock` — `basket/routes.js:301`
- `GET /api/v1/:id/export` — `basket/routes.js:320`
- `GET /api/v1/:id/labels/imei/:slot` — `basket/routes.js:331`
- `GET /api/v1/:id/labels/parts/:partId` — `basket/routes.js:355`
- `POST /api/v1/` — `basket/routes.js:368`
- `POST /api/v1/:id/imei/print` — `basket/routes.js:424`
- `POST /api/v1/:id/imei/scan` — `basket/routes.js:434`
- `POST /api/v1/:id/parts` — `basket/routes.js:444`
- `POST /api/v1/:id/parts/scan` — `basket/routes.js:454`
- `POST /api/v1/:id/parts/:partId/remove` — `basket/routes.js:464`
- `POST /api/v1/:id/ready` — `basket/routes.js:481`
- `POST /api/v1/:id/handover` — `basket/routes.js:491`
- `POST /api/v1/:id/receive` — `basket/routes.js:501`
- `GET /api/v1/kinds` — `catalog/routes.js:66`
- `GET /api/v1/scope-options` — `catalog/routes.js:72`
- `GET /api/v1/versions` — `catalog/routes.js:85`
- `GET /api/v1/versions/:id` — `catalog/routes.js:109`
- `POST /api/v1/versions` — `catalog/routes.js:124`
- `GET /api/v1/:kind/:id/barcode` — `catalog/routes.js:220`
- `GET /api/v1/:kind/:id` — `catalog/routes.js:243`
- `POST /api/v1/:kind` — `catalog/routes.js:255`
- `PATCH /api/v1/:kind/:id` — `catalog/routes.js:278`
- `GET /api/v1/cases` — `defects/routes.js:72`
- `GET /api/v1/cases/:id` — `defects/routes.js:104`
- `POST /api/v1/visits/:id/` — `defects/routes.js:137`
- `POST /api/v1/cases/:id/` — `defects/routes.js:161`
- `GET /api/v1/cases/:id/label` — `defects/routes.js:181`
- `GET /api/v1/parts` — `defects/routes.js:205`
- `POST /api/v1/receive` — `defects/routes.js:247`
- `GET /api/v1/returns` — `defects/routes.js:260`
- `GET /api/v1/returns/:id` — `defects/routes.js:276`
- `POST /api/v1/returns` — `defects/routes.js:286`
- `POST /api/v1/returns/:id/advance` — `defects/routes.js:297`
- `GET /api/v1/` — `finished/routes.js:75`
- `GET /api/v1/:id` — `finished/routes.js:197`
- `GET /api/v1/:id/label/:slot` — `finished/routes.js:208`
- `POST /api/v1/:id/` — `finished/routes.js:228`
- `GET /api/v1/options` — `finished/routes.js:265`
- `GET /api/v1/cartons` — `finished/routes.js:301`
- `GET /api/v1/cartons/:id` — `finished/routes.js:348`
- `GET /api/v1/cartons/:id/label` — `finished/routes.js:376`
- `POST /api/v1/cartons` — `finished/routes.js:387`
- `POST /api/v1/cartons/:id/` — `finished/routes.js:401`
- `GET /api/v1/options` — `handover/routes.js:96`
- `GET /api/v1/requests/:id` — `handover/routes.js:279`
- `POST /api/v1/requests` — `handover/routes.js:387`
- `POST /api/v1/requests/:id/reservations` — `handover/routes.js:424`
- `POST /api/v1/requests/:id/reservations/:reservationId/release` — `handover/routes.js:439`
- `POST /api/v1/requests/:id/cancel` — `handover/routes.js:455`
- `POST /api/v1/requests/:id/deliveries` — `handover/routes.js:461`
- `POST /api/v1/deliveries/:id/receipts` — `handover/routes.js:476`
- `POST /api/v1/deliveries/:id/returns` — `handover/routes.js:506`
- `POST /api/v1/auth/login` — `identity/routes.js:127`
- `GET /api/v1/auth/session` — `identity/routes.js:158`
- `GET /api/v1/demo/reference/:section` — `identity/routes.js:164`
- `GET /api/v1/demo/accounts` — `identity/routes.js:193`
- `GET /api/v1/demo/roles` — `identity/routes.js:217`
- `POST /api/v1/auth/logout` — `identity/routes.js:237`
- `POST /api/v1/auth/password` — `identity/routes.js:249`
- `GET /api/v1/users/line-filters` — `identity/routes.js:281`
- `GET /api/v1/users/:id` — `identity/routes.js:376`
- `POST /api/v1/users` — `identity/routes.js:394`
- `PATCH /api/v1/users/:id` — `identity/routes.js:412`
- `GET /api/v1/roles` — `identity/routes.js:439`
- `POST /api/v1/roles` — `identity/routes.js:460`
- `PATCH /api/v1/roles/:id` — `identity/routes.js:484`
- `GET /api/v1/options` — `imei/routes.js:88`
- `GET /api/v1/imports` — `imei/routes.js:246`
- `GET /api/v1/orders/:id` — `imei/routes.js:251`
- `GET /api/v1/units/:id/history` — `imei/routes.js:270`
- `POST /api/v1/imports` — `imei/routes.js:280`
- `POST /api/v1/orders` — `imei/routes.js:303`
- `POST /api/v1/orders/:id/units` — `imei/routes.js:324`
- `POST /api/v1/units/:id/replace` — `imei/routes.js:343`
- `POST /api/v1/units/:id/` — `imei/routes.js:369`
- `POST /api/v1/units/:id/error` — `imei/routes.js:398`
- `POST /api/v1/hamta/results` — `imei/routes.js:419`
- `POST /api/v1/units/:id/official-corrections` — `imei/routes.js:463`
- `POST /api/v1/units/:id/hamta-evidence` — `imei/routes.js:496`
- `GET /api/v1/units/:id/hamta-evidence` — `imei/routes.js:557`
- `POST /api/v1/hamta/simulate` — `imei/routes.js:575`
- `GET /api/v1/dashboard` — `insights/routes.js:76`
- `GET /api/v1/reports` — `insights/routes.js:91`
- `GET /api/v1/reports/overview` — `insights/routes.js:130`
- `GET /api/v1/trace/options` — `insights/routes.js:135`
- `GET /api/v1/trace` — `insights/routes.js:151`
- `GET /api/v1/trace/:kind/:id` — `insights/routes.js:184`
- `GET /api/v1/options` — `inventory/routes.js:94`
- `GET /api/v1/warehouse-stock/:kind` — `inventory/routes.js:303`
- `GET /api/v1/custody` — `inventory/routes.js:412`
- `GET /api/v1/ledger` — `inventory/routes.js:437`
- `GET /api/v1/cartons/:id` — `inventory/routes.js:477`
- `GET /api/v1/cartons/:id/reservations` — `inventory/routes.js:490`
- `GET /api/v1/cartons/:id/reconciliation` — `inventory/routes.js:501`
- `POST /api/v1/cartons/:id/moves` — `inventory/routes.js:549`
- `POST /api/v1/pallets/:id/moves` — `inventory/routes.js:563`
- `POST /api/v1/cartons/:id/adjustments` — `inventory/routes.js:577`
- `POST /api/v1/cartons/:id/reservations` — `inventory/routes.js:600`
- `POST /api/v1/cartons/:id/reservations/:reservationId/release` — `inventory/routes.js:623`
- `GET /api/v1/options` — `shipments/routes.js:73`
- `POST /api/v1/` — `shipments/routes.js:169`
- `GET /api/v1/:id` — `shipments/routes.js:196`
- `POST /api/v1/:id/pallets` — `shipments/routes.js:263`
- `POST /api/v1/:id/cartons` — `shipments/routes.js:277`
- `DELETE /api/v1/:id/cartons/:cartonId` — `shipments/routes.js:291`
- `POST /api/v1/:id/receipts` — `shipments/routes.js:307`
- `POST /api/v1/:id/discrepancy/resolution` — `shipments/routes.js:327`
- `PUT /api/v1/:id/waybill` — `shipments/routes.js:346`
- `GET /api/v1/:id/labels/:code` — `shipments/routes.js:376`
- `GET /api/v1/:id/waybill` — `shipments/routes.js:400`
