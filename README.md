# STARNEX

Telegram Stars savdosi uchun mobilga mos demo platforma. Interfeys `frontend/` da Next.js App Router, TypeScript va Lucide bilan; REST API `backend/` da Express va TypeScript bilan. `database/migrations/001_initial_schema.sql` Supabase PostgreSQL sxemasini yaratadi.

## Ishga tushirish

Node.js 20+ va npm talab qilinadi. Maxfiy kalitlarsiz demo ishlaydi.

```bash
cp .env.example .env
npm install
npm --prefix frontend install
npm --prefix backend install
npm run dev
```

Web: http://localhost:3000 · API: http://localhost:4000/health

UI buyurtma va balans demo holatlarini shu brauzerning `localStorage` ida saqlaydi. API buyurtmalari jarayon xotirasida saqlanadi va server qayta ishga tushganda tozalanadi. Mock to'lov hech qachon tasdiqlanmaydi; Stars yetkazib berish amalga oshirilmaydi. Tashqi integratsiya ulangan deb ko'rsatilmaydi.

## Narx va cheklovlar

Markaziy narx formulasi `shared/pricing.ts` va `backend/src/config.ts` da: 1 Star = 200 so'm. Standart miqdor chegarasi 1–10 000, butun son. API foydalanuvchi yuborgan narxni qabul qilmaydi, serverda o'zi hisoblaydi. UI ham hisob-kitobni ko'rsatadi.

## Supabase

Supabase loyihasida `database/migrations/001_initial_schema.sql` ni qo'llang. Migration jadvallar, order/payment holatlari, indekslar va RLS siyosatlarini o'rnatadi. Birinchi adminni ishonchli server muhitidan `admin_users` ga kiriting. Service role kalitini faqat backendda saqlang. Hozirgi Express API Supabase ulanishini ataylab yoqmaydi: env bo'shligida demo ishlaydi va ma'lumotlar bazasi ulangan deb yolg'on bildirmaydi.

## Telegram bot

`@BotFather` orqali bot yarating va tokenni faqat serverdagi `.env` faylining `TELEGRAM_BOT_TOKEN` qiymatiga kiriting. Mini App manzili uchun `TELEGRAM_WEB_APP_URL` ga ommaviy HTTPS URL (masalan, joylashtirilgan sayt domeni) kiriting. Backend ishga tushganda bot polling orqali `/start`, `/help` va `/buy` buyruqlarini qabul qilib, Mini App tugmasini yuboradi. Lokal `http://localhost:3000` Telegram Mini App URL sifatida ishlamaydi; bot uchun HTTPS hosting kerak. Bot tokenini chatga, frontend kodiga yoki ommaviy repozitoriyga joylamang.

Mini App ichida Telegram `initData` backendga yuboriladi va `TELEGRAM_BOT_TOKEN` bilan imzo tekshiriladi. Oddiy brauzerda ochilganda Telegram foydalanuvchisi autentifikatsiya qilinmaydi. Bot integratsiyasi do‘konni ochadi; haqiqiy to‘lov va Stars yetkazish alohida provayder integratsiyasini talab qiladi.

## Vercel deploy

Repozitoriyani Vercel’ga ikki loyiha qilib ulang: birinchisida Root Directory `frontend`, ikkinchisida `backend` bo‘lsin. Vercel Next.js va Express’ni o‘zi taniydi. Avval API’ni deploy qiling, so‘ng uning HTTPS domenini frontend loyihasining `NEXT_PUBLIC_API_URL` qiymatiga kiriting. API loyihasida `FRONTEND_ORIGIN` qiymatini frontend deploy domeniga sozlang. Bot uchun API env’da `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEB_APP_URL` (frontend domeni), `TELEGRAM_WEBHOOK_SECRET` ni belgilang; frontend domainini deploy qilgach webhookni quyidagi Telegram Bot API so‘rovi bilan ro‘yxatdan o‘tkazing:

```text
POST https://api.telegram.org/bot<TOKEN>/setWebhook
url=https://<API-DOMAIN>/api/telegram/webhook
secret_token=<WEBHOOK-SECRET>
```

Deployni yangi env qiymatlari bilan qayta bajaring. Vercel’da bot webhook orqali ishlaydi; lokal ishlab chiqishda esa `.env` dagi token va URL mavjud bo‘lsa polling yoqiladi. Hozirgi demo API orderlarni xotirada saqlaydi, shuning uchun Vercel instansiyalari o‘rtasida ular doimiy emas; haqiqiy launchdan oldin ma’lumotlar bazasini ulash kerak.

## Real integratsiyalar

- `PaymentProvider` kontrakti va `WalletPaymentProvider` qobig'i `backend/src/providers/payment.ts` da.
- `StarsProvider`, `MockStarsProvider` va xavfsiz `PayStarsProvider` qobig'i `backend/src/providers/stars.ts` da.
- PayStars uchun endpoint va payload o'ylab topilmagan. Provayderning rasmiy hujjatlarisiz adapter so'rov yubormaydi.
- `.env.example` da ko'rsatilgan kalitlarni backendga qo'ying. `PAYSTARS_ENABLED` va `WALLET_ENABLED` sukut bo'yicha false.
- Haqiqiy ulashdan oldin provayderning autentifikatsiya/imzo spetsifikatsiyasi, idempotency qoidalari, qayta urinish va timeout siyosati belgilanib, webhook imzosi tekshirilib, tranzaksiyalar DBda atomar saqlanishi kerak.
- Telegram WebApp `initData` backendda `TELEGRAM_BOT_TOKEN` orqali tekshiriladi; token bo'lmasa `/api/telegram/auth` 503 qaytaradi. Backend tekshirilmagan mijoz Telegram IDga ishonmaydi.

## REST API

- `GET /health` — API holati va demo rejimi.
- `GET /api/config` — markaziy narx va limitlar.
- `POST /api/orders` — `{ "username": "some_user", "quantity": 50 }`; server narxni hisoblaydi, demo payment `pending` qoladi.
- `GET /api/orders` va `GET /api/orders/:id` — demo jarayon xotirasidagi buyurtmalar.
- `POST /api/telegram/webhook` — Vercel’dagi Telegram bot webhooki; `TELEGRAM_WEBHOOK_SECRET` bilan himoyalangan.
- `POST /api/webhooks/payment` — 501; webhook protokoli/integratsiyasi sozlanmagan.

`/admin` demo dashboard buyurtmalarni joriy brauzer `localStorage` idan ko'rsatadi; unda autentifikatsiya, server statistikasi yoki holatni o'zgartirish yo'q. Admin autentifikatsiyasi va boshqaruv API'si real xizmatga ulanmaguncha admin rejimi demo deb belgilangan.

## Tekshiruv

`npm run typecheck` va `npm run build` frontend/backend TypeScript hamda production buildni tekshiradi. Narx hisoblashning mustaqil utilitysi `shared/pricing.ts` da.
