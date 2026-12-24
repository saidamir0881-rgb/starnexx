# STARNEX

Telegram Stars sotadigan Mini App: do‘kon, balans, haftalik reyting va admin panel. Next.js + Postgres.

## Qanday ishlaydi

1. Mijoz botdan do‘konni ochadi. Kirish Telegram `initData` imzosi bilan serverda tekshiriladi.
2. Buyurtma beradi: balansdan to‘laydi yoki HUMO kartaga o‘tkazadi. Har bir ochiq buyurtmaga 1–99 so‘m kamaytirilgan, takrorlanmaydigan summa beriladi — to‘lov shu summa orqali taniladi.
3. To‘lov uch yo‘ldan biri bilan tasdiqlanadi:
   - admin `@HUMOcardbot` xabarini botga forward qiladi;
   - admin Telegram Business orqali botni ulagan bo‘lsa va Telegram xabarni botga yetkazsa — avtomatik;
   - mijoz “To‘lov qildim”ni bosadi, adminga “Pul tushgan” tugmali xabar keladi (yoki admin panel).
4. Admin Stars’ni yuboradi (masalan, fragment.com orqali) va “Yetkazildi”ni bosadi. Mijozga xabar va keshbek boradi.

Mijoz forward qilgan HUMO xabari to‘lovni **tasdiqlamaydi**: u faqat qaysidir HUMO kartaga pul tushganini isbotlaydi.

## Lokal ishga tushirish

Node.js 20+ kerak. `.env.example` dan `.env.local` nusxa oling va to‘ldiring.

```bash
npm install
npm run dev
```

`DATABASE_URL` bo‘sh bo‘lsa, `.local-data/` ichidagi Postgres (PGlite) ishlatiladi. Telegram uchun HTTPS manzil kerak: `cloudflared tunnel --url http://localhost:3000`, so‘ng manzilni `TELEGRAM_WEB_APP_URL` ga yozing. Diqqat: birinchi buyurtmada bot webhook’i shu manzilga o‘tadi, shuning uchun lokal sinovda alohida test bot ishlating.

## Render’ga joylash

1. Doimiy Postgres oching (masalan, Neon) va ulanish manzilini oling.
2. Render’da **New → Blueprint** orqali repozitoriyani ulang; sozlamalar `render.yaml` da.
3. Env qiymatlarini kiriting (`.env.example` ga qarang). `ADMIN_TELEGRAM_IDS` uchun botga `/id` yuboring yoki ID’ingizni boshqa yo‘l bilan aniqlang.
4. BotFather’da menu button URL’ini sayt manziliga qo‘ying.

Jadvallar birinchi ulanishda `starnex` sxemasida avtomatik yaratiladi. Production’da bot webhook’i server ishga tushganda ro‘yxatdan o‘tadi. `/health` baza ishlayotganini ko‘rsatadi.

## Avtomatik tasdiqlash (Telegram Business)

1. BotFather’da bot uchun Business/Secretary Mode va Bot-to-Bot Communication Mode’ni yoqing.
2. Telegram Business → Chatbots’da botni ulang va `@HUMOcardbot` chatini ruxsat berilgan chatlarga qo‘shing. Ulagan akkaunt `ADMIN_TELEGRAM_IDS` da bo‘lishi shart.
3. Kichik to‘lov bilan sinang. Admin paneldagi “Avtomatik tasdiqlash” qatorida oxirgi HUMO xabari ko‘rinadi.

Telegram hujjatida boshqa bot yuborgan xabar biznes-botga yetkazilishi aniq yozilmagan. Qatorda hech narsa chiqmasa, xabar botga yetib kelmayapti — forward yoki “Pul tushgan” tugmasidan foydalaning.

## Admin panel

`/admin` — faqat `ADMIN_TELEGRAM_IDS` dagi akkauntlar uchun, do‘kon ichidagi menyu tugmasidan ochiladi. To‘lovni tasdiqlash, yetkazilgan deb belgilash, balansga qaytarish va o‘tgan hafta top-3 bonusini (o‘rinlarga qarab) berish mumkin. Balansdagi har bir o‘zgarish `starnex.ledger` da yoziladi.

## Tekshirish

```bash
npm run build
npm test
```

Testlar soxta Telegram serveri bilan ishlaydi, haqiqiy botga tegmaydi. `TEST_DATABASE_URL` berilsa, production build o‘sha (bo‘sh) Postgres bazasida tekshiriladi.
