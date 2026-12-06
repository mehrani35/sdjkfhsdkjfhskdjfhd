# Mehran AI Builder — Railway Gateway v0.3.3

Gateway هوش مصنوعی روی Railway برای تیم ۱۰ کارگر Gemini. این نسخه ارکستراسیون واقعی یک Team Run را اضافه می‌کند: هر تسک تخصصی به کلید شماره‌دار خودش متصل می‌شود، ده تسک مستقل به‌صورت موازی در صف قرار می‌گیرند و بعد از پایان موج اول، Worker 10 خروجی‌ها را یکپارچه می‌کند.

## علت ارتقا از نسخه‌های قبلی

در نسخه‌های قدیمی‌تر، ساخت پروژه فقط یک تسک Planner برای Worker 1 ثبت می‌کرد. به همین دلیل فقط Worker 1 پاسخ می‌داد و بقیه کارگرها اصلاً تسکی دریافت نمی‌کردند. نسخه ۰٫۳٫۳ endpoint مخصوص Team Run دارد و هر ده تسک را هم‌زمان ایجاد می‌کند. کلاینت Windows v0.3.8 هنگام Resume پروژه قدیمیِ تک‌کارگره، آن را به یک Team Run ده‌کارگری ارتقا می‌دهد.

## مسئولیت کلیدها

| متغیر | مسئولیت |
|---|---|
| `GEMINI_API_KEY_1` | برنامه‌ریزی و معماری |
| `GEMINI_API_KEY_2` | محیط، نقشه و هندسه |
| `GEMINI_API_KEY_3` | معماری Luau و برنامه‌نویسی |
| `GEMINI_API_KEY_4` | مکانیک‌های گیم‌پلی |
| `GEMINI_API_KEY_5` | UI و زبان‌ها |
| `GEMINI_API_KEY_6` | جلوه‌ها و دارایی‌های بصری |
| `GEMINI_API_KEY_7` | اقتصاد و پیشرفت |
| `GEMINI_API_KEY_8` | QA و تست |
| `GEMINI_API_KEY_9` | بررسی مستقل، رفع باگ و بهینه‌سازی |
| `GEMINI_API_KEY_10` | یکپارچه‌سازی نهایی و نیروی ذخیره |

## Variables در Railway

ده متغیر بالا را در Railway → Service → Variables با کلیدهای واقعی خودت ثبت کن. این مقادیر را نیز نگه دار:

```env
I_GATEWAY_SECRET=your-existing-secret
GEMINI_MODEL=gemini-3.8-flash
GEMINI_COMPUTER_MODEL=gemini-3.8-flash
DATA_DIR=/data
WORKER_MAX_CONCURRENCY=1
WORKER_MAX_FAILOVERS=9
WORKER_POLL_INTERVAL_MS=5000
ALLOWED_ORIGINS=*
```

`I_GATEWAY_SECRET` نام پیشنهادی است؛ Gateway برای سازگاری قبلی `APP_ACCESS_TOKEN` و `AI_GATEWAY_SECRET` را هم می‌پذیرد. اگر از قبل `APP_ACCESS_TOKEN` داری، لازم نیست رمز کلاینت را عوض کنی. Volume موجود را روی `/data` نگه دار. کلیدها را داخل ZIP یا Git قرار نده.

**محدودیت سهمیه:** ده کلید از یک پروژه Google سهمیه آن پروژه را ده برابر نمی‌کنند. هر کارگر درخواست جداگانه‌ای می‌فرستد، اما سهمیه/Rate limit پروژه یا مدل همچنان ممکن است مشترک باشد؛ خطاهای 429 به‌صورت جدا برای هر Worker ثبت می‌شوند.

## Deploy

1. ZIP را استخراج کن.
2. محتویات `Railway-Gateway` را در ریشه Repository متصل به Railway جایگزین کن.
3. ده کلید، Secret، مدل‌ها و Volume `/data` را حفظ کن.
4. Deploy کن.
5. `GET /health` باید `version: 0.3.3` را نشان دهد.
6. در کلاینت Windows v0.3.8، `Test Railway Connection` باید نسخه Gateway جدید و ده Worker پیکربندی‌شده را گزارش کند.

Railway متغیر `PORT` را فراهم می‌کند؛ سرویس روی `0.0.0.0` گوش می‌دهد. برای ذخیره صف و Team Run فقط یک replica از این Gateway فایل‌محور اجرا کن.

## Team Run چگونه کار می‌کند؟

1. کلاینت ابتدا snapshot پروژه را یک بار در `PUT /api/v1/workspaces/:id` ذخیره می‌کند.
2. سپس `POST /api/v1/workspaces/:id/team-runs` ده تسک با `assignedWorkerId`های ۱ تا ۱۰ می‌سازد.
3. Scheduler هر تسک را به API key متناظر می‌فرستد. ده درخواست مستقل با `Promise.allSettled` dispatch می‌شوند؛ وضعیت هر تسک و تعامل Gemini جداگانه ذخیره می‌شود.
4. پس از نهایی‌شدن همه تسک‌های موج اول، Gateway یک تسک Integration برای Worker 10 ایجاد می‌کند.
5. Worker 10 خروجی‌های تخصصی را جمع‌بندی و قرارداد اجرایی و بسته ساخت/تست را آماده می‌کند.
6. کلاینت وضعیت Team Run را Poll می‌کند و تا پایان Integration، شروع Desktop Agent را مجاز نمی‌کند.

وضعیت `completed` یک تسک فقط تکمیل پاسخ Gemini را نشان می‌دهد؛ به‌معنی اجرای کد در Roblox Studio نیست. اجرای محلی، Play Solo و ذخیره Place باید توسط Windows Desktop Agent تأیید شوند.

## APIهای Team Run

- `POST /api/v1/workspaces/:id/team-runs` — ساخت موج ده‌کارگری.
- `GET /api/v1/workspaces/:id/team-runs?id=<teamRunId>` — وضعیت موج، تسک‌ها، خروجی‌ها و نتیجه Integration.
- `GET /api/v1/workspaces/:id/board` — وضعیت Workerها، تسک‌ها و handoffهای Workspace.

تمام مسیرها به `Authorization: Bearer <I_GATEWAY_SECRET>` نیاز دارند.

## عیب‌یابی

- `WORKER_KEY_MISSING`: متغیر `GEMINI_API_KEY_n` همان Worker ثبت نشده است.
- `GEMINI_KEY_REJECTED`: کلید نامعتبر/غیرفعال است؛ مقدار همان متغیر را اصلاح و Deploy کن.
- `GEMINI_RATE_LIMIT`: محدودیت Gemini؛ `retry-after` و زمان cooldown را در Diagnostics بررسی کن.
- `GEMINI_MODEL_NOT_FOUND`: نام مدل انتخاب‌شده برای پروژه/کلید در دسترس نیست.
- اگر فقط یک Worker فعال شد، در Gateway v0.3.3 بررسی کن پاسخ POST تیم شامل ۱۰ `assignedWorkers` با شناسه‌های ۱ تا ۱۰ باشد. در Worker Board هم `teamRunId` یکسان و `assignedWorkerId`های متمایز را بررسی کن.

## تست توسعه

```bash
npm test
```

تست Team Run با Gemini mock اجرا می‌شود و اثبات می‌کند ده کلید جداگانه فراخوانی می‌شوند و Worker 10 پس از موج اول Integration می‌کند. این تست، اعتبار واقعی کلیدهای Railway یا سهمیه زنده Gemini را اثبات نمی‌کند.
