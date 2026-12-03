# API integratsiya yo'riqnomasi

## Wallet payment

`PaymentProvider` `createPayment` va `verifyWebhook` metodlarini belgilaydi. Provayder hujjatlari kelgach `WalletPaymentProvider` ichida faqat backenddan TLS so'rovlarini amalga oshiring. Kalitlar `WALLET_API_KEY` va `WALLET_API_URL` orqali olinadi. Webhook xom request body ustida HMAC tekshirishi, vaqt tamg'asi/replay himoyasi va provider event ID uchun unique constraint ishlatishi kerak. Faqat provayder imzosi haqiqiy, summa buyurtmaga teng, idempotency tekshiruvi o'tgan bo'lsa `payment_confirmed` holatiga o'tkazing.

## PayStars delivery

`StarsProvider` username tekshiruvi, narx, xarid va status metodlarini beradi. Hozirgi `PayStarsProvider` faqat xavfsiz adapter qobig'i. Rasmiy API hujjatlarisiz endpoint yoki parametr taxmin qilinmaydi. Hujjat va test muhiti bo'lganda real adapter yozing; yetkazib berishni `payment_confirmed` dan keyingina boshlang. Provider order ID, so'nggi urinish, xato kodi va keyingi urinish vaqtini DBda saqlang; vaqtinchalik xatolarga cheklangan exponential backoff qo'llang. Takrorlangan webhook/order bir xil natijani qaytarishi kerak.

## Telegram Mini App

Telegram yuborgan `initData` query stringni `POST /api/telegram/auth` ga `{ "initData": "..." }` sifatida uzating. Backend `TELEGRAM_BOT_TOKEN` mavjud bo'lganda HMAC imzosini, `auth_date` ni (24 soatlik oyna) tekshiradi va tekshirilgan user ma'lumotini qaytaradi. Token yo'q bo'lsa endpoint 503 qaytaradi. Keyingi bosqichda replay himoyasi va verifikatsiyalangan IDni Supabase profiliga bog'lashni qo'shing. Brauzer demo sessiyasini haqiqiy Telegram auth deb qabul qilmang.

## DB tranzaksiyalar

Order va payment yozuvlarini bir DB tranzaksiyasida yarating, idempotency kalitlarini unique qiling, pul holatini webhook bilan bir marta yangilang. Service role kalitini frontend bundle, log yoki API javobiga chiqarmang. Hozirgi demo adapter tashqi so'rov va pul harakatini bajarmaydi.
