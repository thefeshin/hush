<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset=".github/images/hush-banner-black.png">
    <source media="(prefers-color-scheme: dark)" srcset=".github/images/hush-banner-white.png">
    <img src=".github/images/hush-banner-black.png" alt="HUSH" width="860">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/thefeshin/hush/stargazers"><img src="https://img.shields.io/github/stars/thefeshin/hush?style=flat-square" alt="GitHub Stars"></a>
  <a href="https://github.com/thefeshin/hush/network/members"><img src="https://img.shields.io/github/forks/thefeshin/hush?style=flat-square" alt="GitHub Forks"></a>
  <a href="https://github.com/thefeshin/hush/blob/main/LICENSE"><img src="https://img.shields.io/github/license/thefeshin/hush?style=flat-square" alt="License"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/PostgreSQL-316192?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker">
  <img src="https://img.shields.io/badge/Nginx-009639?style=flat-square&logo=nginx&logoColor=white" alt="Nginx">
</p>

[English](README.md) | فارسی | [License](LICENSE)

HUSH یک رله پیام‌رسانی خصوصیِ خودمیزبان است که روی رمزنگاریِ سمتِ کلاینت و حداقل‌کردنِ نیاز به اعتماد به سرور تمرکز دارد. بک‌اند صرفاً نقش رله را برای جابه‌جاییِ payloadهای رمزگذاری‌شده انجام می‌دهد و فقط متادیتای لازم برای routing، discovery و مدیریت session را نگه می‌دارد. این پروژه باید «رله چت با رمزنگاری سمت کلاینت» در نظر گرفته شود، نه یک «گاوصندوق Zero-Knowledge» به‌معنای سخت‌گیرانه‌ی رمزنگاری. این پروژه با درنظرگرفتن واقعیت اینترنت ایران ساخته شده: قطع‌و‌وصل‌های تکراری، فیلترینگ، اختلال در packetها، و دوره‌هایی که حتی SMS هم می‌تواند محدود، غیرقابل اتکا، یا در دسترس نباشد. در چنین شرایطی معمولاً فرض می‌شود پیام‌رسان‌های داخلی تحت شنود هستند و همین باعث می‌شود گزینه‌های قابل‌اعتمادِ داخل کشور برای ارتباط خصوصی خیلی محدود باشند.

## فهرست مطالب

- [HUSH چه امکاناتی می‌دهد؟](#fa-features)
- [ساختار مخزن](#fa-repo-layout)
- [نکات امنیت و Realtime](#fa-security-realtime)
- [پیش‌نیازها](#fa-prerequisites)
- [استقرار آنلاین (ماشین متصل به اینترنت)](#fa-online-deployment)
- [روش پیشنهادی (تعامل‌محور)](#fa-online-guided)
- [روش دستی Docker](#fa-online-manual)
- [توسعه محلی دستی (بدون حالت local در hush.sh)](#fa-local-development)
- [گیت‌های کیفیت CI](#fa-ci-gates)
- [بررسی‌های هم‌راستا با CI](#fa-ci-parity)
- [راهنمای عیب‌یابی CI](#fa-ci-troubleshooting)
- [استقرار آفلاین (Air-Gapped)](#fa-offline-deployment)
- [روی ماشین دارای اینترنت](#fa-offline-build)
- [انتقال به ماشین آفلاین](#fa-offline-transfer)
- [اجرای استقرار روی ماشین آفلاین](#fa-offline-run)
- [عملیات روزمره](#fa-operations)
- [وضعیت فعلی پروژه](#fa-current-status)
- [برنامه‌های بعدی](#fa-next-steps)
- [زبان و مجوز](#fa-language-license)

<a id="fa-features"></a>

## HUSH چه امکاناتی می‌دهد؟

- جریان رمزنگاری انتها-به-انتها در کلاینت (Argon2id + HKDF + AES-GCM)
- احراز هویت مبتنی بر Cookie با گردش Refresh Token
- پیام‌رسانی بلادرنگ با WebSocket و صف آفلاین
- فرانت PWA و استقرار Docker-first
- اسکریپت‌های استقرار آفلاین/Air-Gapped

<a id="fa-repo-layout"></a>

## ساختار مخزن

- `backend/`: API و WebSocket (FastAPI)
- `frontend/`: کلاینت React + TypeScript + PWA
- `cli/`: راه‌انداز و تولید secret
- `offline/`: ساخت bundle و استقرار آفلاین
- `nginx/`: پروکسی و TLS

<a id="fa-security-realtime"></a>

## نکات امنیت و Realtime

- احراز هویت WebSocket فقط از طریق cookie `access_token` انجام می‌شود.
- payload مربوط به `subscribe_user` فقط `{"type":"subscribe_user"}` است (بدون `user_id` از سمت کلاینت).
- اعتبارسنجی payload در REST/WebSocket شامل:
  - decode سخت‌گیرانه‌ی base64،
  - طول دقیق IV برابر ۱۲ بایت،
  - سقف ciphertext (پیام: 64 KiB decoded، متادیتای گفتگو: 16 KiB decoded)،
  - محدودیت‌های per-connection در WebSocket (سقف subscription + rate guard پیام ورودی).

<a id="fa-prerequisites"></a>

## پیش‌نیازها

- Docker و Docker Compose
- Python 3
- Node.js و npm (برای توسعه محلی فرانت)
- OpenSSL
- برای bootstrap آفلاین: Ubuntu 22.04 (jammy) amd64 یا Ubuntu 24.04 (noble) amd64

<a id="fa-online-deployment"></a>

## استقرار آنلاین (ماشین متصل به اینترنت)

<a id="fa-online-guided"></a>

### روش پیشنهادی (تعامل‌محور)

Linux/macOS:

```bash
chmod +x ./hush.sh
./hush.sh
```

اسکریپت `hush.sh` اکنون فقط حالت Docker را اجرا می‌کند.  
دسترسی: `https://localhost`

<a id="fa-online-manual"></a>

### روش دستی Docker

```bash
docker compose build
docker compose up -d
docker compose ps
```

bind mount مخصوص توسعه backend در `docker-compose.override.yml` نگه داشته شده است.

<a id="fa-local-development"></a>

## توسعه محلی (بدون استک کامل Docker)

1. اجرای PostgreSQL:

```bash
docker run -d --name hush-postgres -e POSTGRES_USER=hush -e POSTGRES_PASSWORD=hush -e POSTGRES_DB=hush -p 5432:5432 postgres:16-alpine
```

2. اجرای backend:

```bash
cd backend
python -m venv venv
# ویندوز: .\venv\Scripts\Activate.ps1
# لینوکس/مک: source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

تست‌های backend (اختیاری):

```bash
pip install -r requirements-dev.txt
pytest -q
```

3. اجرای frontend:

```bash
cd frontend
npm install
npm run dev
```

فرانت روی `http://localhost:3000` بالا می‌آید.

<a id="fa-ci-gates"></a>

## گیت‌های کیفیت CI

در حال حاضر دو workflow مجزا دارید:

- گیت‌های سریع (`.github/workflows/ci.yml`) روی همه‌ی `push`ها، `pull_request` و اجرای دستی:
  - `Frontend | Test and Build`
  - `Backend | Format check (Black)`
  - `Backend | Run tests (Pytest)` (فقط تست‌های غیر-integration)
- گیت‌های integration (`.github/workflows/integration.yml`) با تفکیک trigger:
  - برای PR/manual smoke:
    - `Integration | Backend realtime smoke`
    - `Integration | Frontend E2E smoke`
  - برای `main`، اجرای nightly و manual full:
    - `Integration | Backend realtime full`
    - `Integration | Frontend E2E full`

پیشنهاد branch protection:

- همه‌ی گیت‌های سریع + هر دو smoke integration روی PR اجباری باشند.
- full integration ابتدا informational بماند و بعد از پایدار شدن flake-rate اجباری شود.

<a id="fa-ci-parity"></a>

## بررسی‌های هم‌راستا با CI

این دستورات معادل اجرای CI هستند:

Frontend:

```bash
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e:smoke
npm run test:e2e:full
```

Backend:

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
black --check app tests
PYTHONPATH=. pytest -q tests --ignore=tests/integration
PYTHONPATH=. pytest -q tests/integration -m smoke
PYTHONPATH=. pytest -q tests/integration
```

<a id="fa-ci-troubleshooting"></a>

## راهنمای عیب‌یابی CI

- راهنمای کامل: `docs/ci-troubleshooting.md`

<a id="fa-offline-deployment"></a>

## استقرار آفلاین (Air-Gapped)

<a id="fa-offline-build"></a>

### روی ماشین دارای اینترنت

Linux/macOS:

```bash
bash ./offline/build-bundle.sh --target all
```

تارگت‌های پشتیبانی‌شده: Ubuntu 22.04 (jammy) amd64 و Ubuntu 24.04 (noble) amd64.

خروجی‌ها:

- `offline/bundles/jammy-amd64/*` و/یا `offline/bundles/noble-amd64/*`
- هر bundle شامل Docker image tar، تمام `.deb`های لازم، manifestها، checksumها و اسکریپت‌های deployment است
- فایل `.env` عمدا داخل bundle قرار نمی‌گیرد

<a id="fa-offline-transfer"></a>

### انتقال به ماشین آفلاین

فایل‌ها/پوشه‌های زیر را منتقل کنید:

- کل پوشه پروژه (شامل `offline/bundles/<target>-amd64/`)
- در صورت نیاز می‌توانید `.env` را برای reuse شدن secretها منتقل کنید

نمونه‌های SCP:

```bash
# انتقال کل مخزن
scp -r /path/to/hush user@AIRGAP_HOST:/opt/

# اختیاری: انتقال .env موجود برای reuse secretها
scp /path/to/hush/.env user@AIRGAP_HOST:/opt/hush/
```

<a id="fa-offline-run"></a>

### اجرای استقرار روی ماشین آفلاین

Linux/macOS:

```bash
bash ./offline/deploy-airgapped.sh
```

اگر `.env` وجود داشته باشد، اسکریپت از شما می‌پرسد همان را استفاده کند یا `.env` جدید بسازد.
اگر `.env` وجود نداشته باشد، روی همان ماشین آفلاین ساخته می‌شود و ۱۲ کلمه نمایش داده می‌شود.

معادل دستی مراحل:

```bash
bash ./offline/install-system-deps.sh
bash ./offline/init-airgap-env.sh
bash ./offline/deploy-offline.sh
```

برای چرخش secretها روی ماشین آفلاین:

```bash
bash ./offline/deploy-airgapped.sh --rotate-secrets
```

اسکریپت `install-system-deps.sh`، Docker Engine + Compose plugin + Python3/PIP/venv را فقط از `.deb`های محلی نصب می‌کند (بدون شبکه) و بررسی checksum به‌صورت اجباری انجام می‌شود.

فایل `.env` برای deployment اجباری است؛ اگر وجود نداشته باشد یا keyهای لازم را نداشته باشد، `deploy-offline.sh` با خطای واضح متوقف می‌شود و دستور بعدی را اعلام می‌کند.

<a id="fa-operations"></a>

## عملیات روزمره

```bash
docker compose logs -f
docker compose ps
docker compose restart backend
docker compose down -v
```

<a id="fa-current-status"></a>

## وضعیت فعلی پروژه

فاز P0 در **۱۰ فوریه ۲۰۲۶** تکمیل شده است:

- کنترل دسترسی مبتنی بر عضویت گفتگو برای مسیرهای REST و WebSocket اعمال شد،
- مسیر `subscribe_user` دیگر به `user_id` ارسالی کلاینت اعتماد نمی‌کند،
- احراز هویت WebSocket با query token حذف شد (فقط cookie)،
- نگهداری raw master key در `sessionStorage` حذف و به حافظه‌ی runtime محدود شد.

فاز P1 نیز در **۱۰ فوریه ۲۰۲۶** تکمیل شده است:

- قفل کلاینت به‌صورت پیش‌فرض تنظیم PIN را حذف نمی‌کند،
- مسیر fallback پیام‌ها با `POST /api/messages` هم‌راستا شد،
- اسکریپت‌های آفلاین مقدار معتبر `FAILURE_MODE=ip_temp` تولید می‌کنند،
- backend در صورت نبود secretهای ضروری یا `FAILURE_MODE` نامعتبر، در startup متوقف می‌شود،
- مسیر `/health/db` هنگام خطای دیتابیس، پاسخ sanitize‌شده با `503` می‌دهد.

فازهای پس از P1 (ریفکتور/اعتبارسنجی) نیز در **۱۰ فوریه ۲۰۲۶** تکمیل شده‌اند:

- لایه‌های ناسازگارِ thread/conversation حذف و وضعیت frontend به مدل conversation-first یکپارچه شد،
- چرخه‌عمر realtime/WebSocket در یک مسیر مرکزی مدیریت می‌شود،
- برای payloadهای رمز‌شده در REST/WebSocket اعتبارسنجی سخت‌گیرانه اعمال شد (base64 strict، طول دقیق IV، سقف ciphertext)،
- برای WebSocket محدودیت اشتراک گفتگو به ازای هر اتصال و rate guard برای پیام‌های ورودی اضافه شد.

تغییرات ناسازگار با کلاینت‌های قدیمی:

- اتصال `WebSocket` با `?token=...` دیگر پشتیبانی نمی‌شود.
- payload جدید `subscribe_user` به شکل `{"type":"subscribe_user"}` است.

<a id="fa-next-steps"></a>

## برنامه‌های بعدی

1. افزودن سناریوهای full-integration بیشتر برای raceهای عضویت گروه و idempotency رویدادهای تکراری.
2. اجباری‌کردن full integration در branch protection بعد از پایدار شدن flake-rate.
3. افزودن امکان تنظیم‌پذیری deployment-level برای محدودیت‌های payload/rate در صورت نیاز عملیاتی.

<a id="fa-language-license"></a>

## زبان و مجوز

- نسخه انگلیسی: `README.md`
- مجوز: MIT (`LICENSE`)
