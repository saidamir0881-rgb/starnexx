# STARNEX

Telegram Stars, sovg‘alar, NFT ijara va Premium sotadigan Mini App: do‘kon, balans, bot va admin panel. Next.js + Postgres.

## Qanday ishlaydi

1. Mijoz botdan do‘konni ochadi. Kirish Telegram `initData` imzosi bilan serverda tekshiriladi.
2. Stars yoki sovg‘ani tanlaydi. Balansi yetmasa, kartaga to‘laydi (eng kami 5 000 so‘m). Har bir to‘lovga iloji boricha kam, 1–99 so‘m kamaytirilgan, takrorlanmaydigan summa beriladi: to‘lov shu summa orqali taniladi. Pul tushishi bilan tanlangan xarid o‘zi yo‘lga chiqadi, ortgani balansda qoladi.
3. To‘lov uch yo‘ldan biri bilan tasdiqlanadi:
   - admin `@HUMOcardbot` xabarini botga forward qiladi;
   - admin Telegram Business orqali botni ulagan bo‘lsa va Telegram xabarni botga yetkazsa — avtomatik;
   - mijoz “To‘ladim”ni bosadi, adminga “Pul tushgan” tugmali xabar keladi (yoki admin panel).
4. Avtomatik yuborish yoqilgan bo‘lsa, Stars hamyondan Fragment orqali, sovg‘a esa do‘kon akkauntidan o‘zi ketadi. O‘chiq bo‘lsa, admin yuborib, “Yetkazildi”ni bosadi. Mijozga xabar boradi.

Mijoz forward qilgan HUMO xabari to‘lovni **tasdiqlamaydi**: u faqat qaysidir HUMO kartaga pul tushganini isbotlaydi.

## O‘zi bajaradigan ishlar

- Telegram yangi sovg‘a chiqarsa, do‘konga qo‘shadi, rasm chizadi (`src/lib/server/gift-news.ts`) va hamma mijozga hamda kanalga yozadi, kuniga ko‘pi bilan 2 marta.
- To‘lov ochib, to‘lamagan mijozdan bir marta yordam kerakligini so‘raydi.
- Foyda 3% dan kamaysa, adminga yangi narxni tavsiya qiladi.
- Ertalabki hisobot, kutayotgan buyurtma eslatmasi, haftalik zaxira nusxa.

Hammasi admin panelda yoqiladi va o‘chiriladi.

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

`/admin` — faqat `ADMIN_TELEGRAM_IDS` dagi akkauntlar uchun, do‘kon ichidagi menyu tugmasidan ochiladi. Yuqorida hozir nima qilish kerakligi yoziladi, Sozlamalar bo‘limlarga ajratilgan. To‘lovni tasdiqlash, yetkazilgan deb belgilash, balansga qaytarish va o‘tgan hafta top-3 bonusini (o‘rinlarga qarab) berish mumkin. Balansdagi har bir o‘zgarish `starnex.ledger` da yoziladi.

## Tekshirish

```bash
npm run build
npm test
```

Testlar soxta Telegram serveri bilan ishlaydi, haqiqiy botga tegmaydi. `TEST_DATABASE_URL` berilsa, production build o‘sha (bo‘sh) Postgres bazasida tekshiriladi.
