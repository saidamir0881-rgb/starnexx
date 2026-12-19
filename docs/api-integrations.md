# API integratsiya yo‘riqnomasi

Frontend va REST API bitta Next.js ilovasida, `src/app/api/` route handlerlari orqali ishlaydi. Vercel’da repo root bitta project sifatida deploy qilinadi.

## Telegram Mini App va bot

`POST /api/telegram/auth` Telegram yuborgan `initData` qiymatini `TELEGRAM_BOT_TOKEN` orqali HMAC bilan tekshiradi; vaqt oynasi 24 soat. Token yo‘q bo‘lsa 503 qaytaradi. Oddiy brauzerda Telegram foydalanuvchisi tasdiqlanmaydi va Telegram ID’siga ishonilmaydi.

Vercel project env’larida `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEB_APP_URL` (saytning HTTPS domeni), `TELEGRAM_WEBHOOK_SECRET` ni o‘rnating. Telegram `setWebhook` ga `url=https://<DOMAIN>/api/telegram/webhook` va `secret_token=<WEBHOOK-SECRET>` yuboring. Handler `X-Telegram-Bot-Api-Secret-Token` ni constant-time taqqoslaydi. `/start`, `/help`, `/buy` foydalanuvchiga Mini App tugmasini yuboradi.

## Payment

`PaymentProvider` va `WalletPaymentProvider` qobig‘i `src/lib/server/providers/payment.ts` da. Provayder hujjatlari kelgach adapterga TLS so‘rovlari qo‘shilsin. Webhook xom body ustida imzoni tekshirishi, replay va idempotency himoyasidan o‘tishi, payment/order o‘zgarishlari DB tranzaksiyasida saqlanishi kerak. Hozirgi endpoint `POST /api/webhooks/payment` 501 qaytaradi.

## Stars yetkazib berish

`StarsProvider`, `MockStarsProvider` va `PayStarsProvider` qobig‘i `src/lib/server/providers/stars.ts` da. Rasmiy API hujjatlarisiz endpoint yoki payload taxmin qilinmaydi. Yetkazib berish faqat tasdiqlangan paymentdan so‘ng boshlanishi va idempotent bo‘lishi kerak. Hozir mock provider tashqi so‘rov yubormaydi.

## Database

Vercel function xotirasidagi Map vaqtinchalik va instansiyalar orasida umumiy emas. Ishlab chiqarish orderlari uchun `database/migrations/001_initial_schema.sql` ni Supabase’da qo‘llang, server-only service key saqlang, RLS va tranzaksiyalarni yoqing. Hozirgi buyurtmalar doimiy saqlanmaydi.
