# Mehran AI Builder — Railway Gateway v0.3.1

دروازه Gemini روی Railway با ۱۰ کلید شماره‌دار، صف تخصصی، تخصیص انعطاف‌پذیر و endpoint جدید Computer Use برای عامل دسکتاپ Windows.

## چرا حتماً باید به v0.3.1 ارتقا بدهی؟

کلاینت خودکار ویندوز از `POST /api/v1/computer/step` استفاده می‌کند. این مسیر در نسخه‌های ۰٫۲٫۰ و ۰٫۲٫۱ وجود ندارد. Gateway جدید در `/api/v1/config` نیز `computerUse: true` را اعلام می‌کند. بنابراین برای کنترل واقعی Studio باید این نسخه Deploy شود.

## متغیرهای Railway

در Railway → Service → Variables این متغیرها را نگه دار/ثبت کن:

```env
GEMINI_API_KEY_1=...
GEMINI_API_KEY_2=...
GEMINI_API_KEY_3=...
GEMINI_API_KEY_4=...
GEMINI_API_KEY_5=...
GEMINI_API_KEY_6=...
GEMINI_API_KEY_7=...
GEMINI_API_KEY_8=...
GEMINI_API_KEY_9=...
GEMINI_API_KEY_10=...
I_GATEWAY_SECRET=همان_رمز_فعلی_کلاینت
GEMINI_MODEL=gemini-3.8-flash
GEMINI_COMPUTER_MODEL=gemini-3.8-flash
DATA_DIR=/data
WORKER_MAX_CONCURRENCY=1
WORKER_MAX_FAILOVERS=9
WORKER_POLL_INTERVAL_MS=5000
ALLOWED_ORIGINS=*
```

`GEMINI_COMPUTER_MODEL` اختیاری است؛ اگر حذف شود از `GEMINI_MODEL` استفاده می‌شود. مدل Computer Use باید برای هر کلید انتخاب‌شده در پروژه Gemini فعال و مجاز باشد.

Gateway این نام‌های Secret را با همان مقدار می‌پذیرد: `I_GATEWAY_SECRET` (پیشنهادی)، `AI_GATEWAY_SECRET` و `APP_ACCESS_TOKEN` (سازگاری قبلی). اگر Railway تو از قبل `APP_ACCESS_TOKEN` دارد، برای ارتقا می‌توانی همان را نگه داری؛ لازم نیست ۱۰ API Key را تغییر بدهی.

کلیدهای Gemini را داخل ZIP، GitHub یا کلاینت ویندوز قرار نده. فقط در Railway Variables ثبت کن. ۱۰ کلید از یک پروژه Google سهمیه آن پروژه را ۱۰ برابر نمی‌کنند؛ این مجموعه برای تخصص‌بندی و Failover است.

## Deploy نسخه ۰٫۳٫۱

۱. ZIP را استخراج کن.
۲. محتویات `Railway-Gateway` را در ریشه Repository متصل به Railway جایگزین کن.
۳. Variables قبلی را حفظ کن و فقط در صورت نیاز `GEMINI_COMPUTER_MODEL` را اضافه کن.
۴. Volume موجود را روی `/data` نگه دار؛ حذفش نکن.
۵. Deploy مجدد انجام بده.
۶. `/health` باید `version: 0.3.1` را نشان بدهد.
۷. کلاینت در `/api/v1/config` وجود `computerUse: true` را بررسی خواهد کرد.

Railway `PORT` را تزریق می‌کند؛ لازم نیست دستی تنظیم شود. فقط یک replica از gateway فایل‌محور اجرا کن.

## API جدید Computer Use

`POST /api/v1/computer/step` با `Authorization: Bearer <secret>`، محتوای تاریخچه مدل و اسکرین‌شات را دریافت می‌کند و یک candidate شامل متن و/یا functionCall برای desktop action برمی‌گرداند. این endpoint از Computer Use دسکتاپ Gemini استفاده می‌کند، prompt-injection detection را فعال می‌کند و thinking level را با mode انتخاب می‌کند و سقف خروجی Computer Use را برای پاسخ‌های عمیق‌تر روی ۸۱۹۲ توکن تنظیم می‌کند.

کلاینت محلی عمل را روی Studio اجرا می‌کند، اسکرین‌شات جدید می‌گیرد و نتیجه را در درخواست بعدی می‌فرستد. Gateway به‌تنهایی به ویندوز کاربر دسترسی ندارد.

## نقش ۱۰ کلید برای Computer Use

Worker 10 اولویت اول Computer Use است؛ برای خطاهای قابل‌بازیابی مانند 429/502/503/504 یا کلید ردشده، کلیدهای دیگر به ترتیب امتحان می‌شوند. این مسیر یک عامل دسکتاپ ترتیبی است، نه ۱۰ عامل هم‌زمان. صف ۱۰ کارگر متخصص برای وظایف متنی و تخصصی جداگانه باقی می‌ماند.

## تست توسعه

```bash
npm test
```

تست‌ها از API واقعی Gemini استفاده نمی‌کنند؛ endpoint با `fetch` آزمایشی Mock می‌شود. این تست‌ها منطق درخواست و Failover را تأیید می‌کنند، نه سهمیه/دسترسی واقعی کلیدهای Gemini.
