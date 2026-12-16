# STARNEX

Telegram Stars uchun mobilga mos demo do‘kon. Next.js frontend va API bitta ilovada, bitta root `package.json` ichida; Vercel’ga bitta project qilib deploy qilinadi. Ma’lumotlar sxemasi `database/migrations/001_initial_schema.sql` da.

## Ishga tushirish

Node.js 20+ va npm talab qilinadi.

```bash
npm install
npm run dev
```

Sayt va API bir manzilda ishlaydi: http://localhost:3000 · holat: http://localhost:3000/health. `.env.example` dan `.env.local` nusxa oling va kerakli kalitlarni kiriting.

## Vercel deploy

GitHub’dagi `starnexx` repozitoriyasini Vercel’ga import qiling. **Root Directory** repo root (`.`) bo‘lsin; alohida frontend/backend project yaratmang. Framework `Next.js`, Build Command `npm run build` va Output Directory avtomatik aniqlanadi.

Deploydan keyin Vercel project env qiymatlariga quyidagilarni kiriting:

- `TELEGRAM_BOT_TOKEN` — BotFather bergan maxfiy token.
- `TELEGRAM_WEB_APP_URL` — Vercel’dagi shu saytning HTTPS domeni.
- `TELEGRAM_WEBHOOK_SECRET` — Telegram webhook so‘rovlari uchun maxfiy tasodifiy qiymat.
- `NEXT_PUBLIC_API_URL` — bo‘sh qoldiring; frontend API’ni shu origin’dan chaqiradi.

Env’larni qo‘shgach redeploy qiling. So‘ng Telegram webhookni bir marta ro‘yxatdan o‘tkazing:

```text
POST https://api.telegram.org/bot<TOKEN>/setWebhook
url=https://<VERCEL-DOMAIN>/api/telegram/webhook
secret_token=<WEBHOOK-SECRET>
```

Bot chatida `/start` yuborilganda do‘konni ochish tugmasi chiqadi. Bot tokenini kodga, frontend env’iga yoki GitHub’ga joylamang.

## Hozirgi demo chegaralari

Mini App Telegram `initData` imzosini `TELEGRAM_BOT_TOKEN` bilan tekshiradi. Bot webhook maxfiy header bilan himoyalangan. Order API demo buyurtmalarini jarayon xotirasida saqlaydi; Vercel instansiyalari orasida yoki qayta deploydan keyin saqlanmaydi. To‘lovlar va Stars yetkazib berish yoqilmagan, admin panel demo holatida. Doimiy savdo uchun Supabase migration’ni qo‘llab, order/payment oqimini database va provayderlarga ulash kerak.

## Narx va provayderlar

1 Star = 200 so‘m, miqdor chegarasi 1–10 000. Markaziy hisob `shared/pricing.ts` da. Payment va Stars provider interfeyslari `src/lib/server/providers/` da; haqiqiy provayder API shartnomalarisiz tashqi so‘rov yuborilmaydi.

## REST API

- `GET /health` — demo API holati.
- `GET /api/config` — narx va miqdor cheklovlari.
- `POST /api/orders` — `{ "username": "some_user", "quantity": 50 }`.
- `GET /api/orders`, `GET /api/orders/:id` — demo buyurtmalar.
- `POST /api/telegram/auth` — Telegram Mini App foydalanuvchisini tekshiradi.
- `POST /api/telegram/webhook` — botning webhook update’lari.
- `POST /api/webhooks/payment` — 501; provayder webhook shartnomasi sozlanmagan.
