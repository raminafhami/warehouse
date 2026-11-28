# REVAL | راهنمای اجرای نسخهٔ بازبینی

اجرای بازبینی را با شاخهٔ `codex/reval-phase-01`، Node.js 22 و MongoDB replica set آزمایشی انجام دهید. مقدارهای محیط را بر اساس نمونه در فایل محلی جدا نگه دارید. این تغییرات فاز ۰۴ migration تازه‌ای ندارند.

از مسیر `reval-app`، وابستگی‌ها را با `npm ci` نصب کنید و `npm run typecheck`، `npm run build`، `npm test` و `npm run test:integration` را اجرا کنید. برای آزمون یکپارچه، `TEST_MONGODB_URI` به دیتابیس `reval_test` در replica set آزمایشی اشاره می‌کند.

روش staging، تنظیمات محیط، healthcheck و راه‌اندازی Mongo در [README سامانه](../reval-app/README.md) آمده است. staging پایگاه، نام پروژهٔ Compose و ولوم مستقل دارد. در بازبینی نسخه، readiness، ورود، گزارش، بازیابی داده پس از restart و تطابق نسخهٔ buildشده با شاخه را ثبت کنید.

ساخت فرانت‌اند، بررسی نحو نقطهٔ ورود Backend و اعتبارسنجی تنظیمات Compose توسعه و staging با مقدارهای آزمایشی موفق بودند. ساخت تصویر و راه‌اندازی کامل Compose در این نوبت اجرا نشد.

استقرار مشتری پس از تأیید پذیرش انجام می‌شود. [گزارش پذیرش](FINAL-ACCEPTANCE-REPORT.md)
