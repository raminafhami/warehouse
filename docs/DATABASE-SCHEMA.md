# ساختار دادهٔ فعلی

## منبع شاخص داشبورد در فاز ۰۴

- موجودی محصول از اعضای کارتن‌های دارای وضعیت `placed` در `reval_finished_cartons` محاسبه می‌شود. فیلتر خط از اتصال شناسهٔ عضو کارتن به پروندهٔ گوشی استفاده می‌کند. هیچ داده‌ای برای این محاسبه ذخیره یا مهاجرت نمی‌شود.
- `reval_distribution_dealers` فروشندهٔ فعال و محدودهٔ انبار را نگه می‌دارد. `reval_distribution_orders` سفارش، تخصیص، اسکن‌ها، سند خروج و گیرنده را ثبت می‌کند. `reval_final_records.distributionOrderId` رزرو یکتای گوشی را قفل می‌کند. برای محاسبهٔ موجودی، شناسهٔ گوشی‌های ارسال‌شده از اعضای تاریخی کارتن با `dispatchedUnitIds` کسر می‌شود.

## فیلدهای افزوده در شاخهٔ فاز ۰۱

- `reval_shipments.createdByName` نام دریافت‌کننده را هنگام ایجاد ثبت می‌کند. `reval_material_cartons.invoice` شمارهٔ اختیاری فاکتور است.
- `reval_stock_ledger.previousQuantity` و `resultingQuantity` مقدار پیش و پس از اصلاح را در همان تراکنش مانده ثبت می‌کنند.
- `reval_catalog.data` مشخصات تفکیک‌شده و اقلام جعبه برای مدل و شمارهٔ تماس و کد اقلام برای تأمین‌کننده را می‌پذیرد.
- `reval_audit` رویداد درخواست چاپ برچسب و سند حواله و وضعیت قبل و بعد اصلاح موجودی را ثبت می‌کند.
- این فیلدها افزایشی و اختیاری هستند. خواندن سوابق قدیمی با نبود فیلد کار می‌کند و نیازی به بازنویسی یا migration داده برای این تغییرات ندارد.

مخزن `raminafhami/warehouse` در commit `8a90daee603dbed53ed23fe22c2e499ec65775ff`، پوشه `reval-app`.
منبع داده MongoDB در حالت replica set است. مرجع ایجاد و ارتقا: `apps/api/src/database` و store هر حوزه. این نقشه از کد استخراج شده و وضعیت ایندکس‌ها و داده‌های سرور مشتری در آن گواهی نشده است.

- هویت: `user._id` در نشست و ممیزی و `roleId` در کاربر. سورس برای نام کاربری ایندکس یکتا و برای انقضای نشست TTL تعریف می‌کند.
- پایه: رکوردهای کاتالوگ و نسخه‌های BOM/مسیر. نیاز به اثبات اینکه تغییر نسخهٔ جدید سوابق قدیمی را دست‌کاری نمی‌کند.
- دریافت: محموله → پالت → کارتن، رسید → مانده و دفتر گردش و فایل پیوست.
- تولید: زوج IMEI → دستور، واحد گوشی → سبد، موقعیت و بازدید → تست و نتیجه. تطبیق روابط، اثر تکرار و تراکنش‌ها در فاز ۰۲.
- خروج: QC، رد، کارتن محصول، پروندهٔ معیوب و مرجوعی. سازگاری شمارش و شناسهٔ بین ماژولی در فاز ۰۳.
- کلید خارجی معادل SQL در سطح MongoDB فرض نشده است. برنامه باید وجود مرجع، نسخه، مجوز دامنه و سازگاری تراکنشی را در مسیرهای نوشتن اعمال کند.
- شناسه/نام مجموعه‌های محاسبه‌شده، جزئیات فیلد، ایندکس‌های مرکب و وضعیت واقعی migration در DB مشتری در بررسی ادامه‌دار ثبت شوند.

## مجموعه‌های دارای نام ثابت در سورس (42)

- `reval_assembly_commands` — `assembly/store.js`
- `reval_assembly_positions` — `assembly/store.js`
- `reval_audit` — `identity/store.js`
- `reval_basket_commands` — `basket/store.js`
- `reval_basket_parts` — `inventory/store.js`
- `reval_catalog` — `catalog/store.js`
- `reval_catalog_versions` — `catalog/store.js`
- `reval_counters` — `imei/store.js`، `shipments/store.js`
- `reval_defects` — `defects/store.js`
- `reval_demo_metadata` — `database/bootstrap.js`
- `reval_file_assets` — `shipments/store.js`
- `reval_final_checks` — `finished/store.js`
- `reval_final_records` — `finished/store.js`. فیلد اختیاری `packingItems` ترتیب اقلام و تأییدها را در زمان تأیید QC ذخیره می‌کند. پرونده‌های قدیمی بدون این فیلد قابل خواندن می‌مانند.
- `reval_final_rejections` — `finished/store.js`
- `reval_finished_cartons` — `finished/store.js`
- `reval_hamta_evidence` — `imei/store.js`
- `reval_handover_commands` — `handover/store.js`
- `reval_imei_commands` — `imei/store.js`
- `reval_imei_history` — `imei/store.js`
- `reval_imei_imports` — `imei/store.js`
- `reval_imei_pairs` — `imei/store.js`
- `reval_material_cartons` — `shipments/store.js`
- `reval_material_custody` — `inventory/store.js`
- `reval_material_deliveries` — `handover/store.js`
- `reval_material_requests` — `handover/store.js`
- `reval_pallets` — `shipments/store.js`
- `reval_phone_units` — `imei/store.js`
- `reval_production_orders` — `imei/store.js`
- `reval_receipt_commands` — `shipments/store.js`
- `reval_reference_snapshot` — `identity/routes.js`
- `reval_reservations` — `inventory/store.js`
- `reval_roles` — `catalog/records.js`، `identity/store.js`
- `reval_schema_migrations` — `database/bootstrap.js`
- `reval_sessions` — `identity/store.js`
- `reval_shipment_receipts` — `shipments/store.js`
- `reval_shipments` — `shipments/store.js`
- `reval_stage_results` — `assembly/store.js`
- `reval_station_visits` — `assembly/store.js`
- `reval_stock_balances` — `shipments/store.js`
- `reval_stock_ledger` — `shipments/store.js`
- `reval_supplier_returns` — `defects/store.js`
- `reval_users` — `identity/store.js`
