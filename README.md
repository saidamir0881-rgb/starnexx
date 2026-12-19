# STARNEX

Telegram Stars uchun mobilga mos do‘kon. Next.js frontend va API bitta ilovada. Ilovani o‘z kompyuteringizda ishga tushirib, HTTPS tunnel orqali Telegram Mini App sifatida ochish mumkin. GitHub yoki tashqi database shart emas.

## Ishga tushirish

Node.js 20+ va npm talab qilinadi.

```bash
npm install
npm run dev
```

Sayt va API bir manzilda ishlaydi: http://localhost:3000 · holat: http://localhost:3000/health. `.env.example` dan `.env.local` nusxa oling va kerakli kalitlarni kiriting.

## Telegram Mini App’ni localhost bilan ishlatish

Telegram `localhost` manzilini ocholmaydi. Sayt kompyuteringizda ishlaydi, HTTPS tunnel esa Telegram’dan unga vaqtincha kirish beradi. GitHub’ga yuklash va database o‘rnatish shart emas.

1. BotFather’da bot yarating (yoki mavjud bot tokenini oling). Tokenni faqat `.env.local` ichiga yozing:

   ```env
   TELEGRAM_BOT_TOKEN=BotFather_bergan_token
   ```

2. Birinchi terminalda Next.js serverni ishga tushiring:

   ```bash
   npm run dev
   ```

3. Cloudflare Tunnel (`cloudflared`) ni o‘rnating. Ikkinchi terminalda vaqtinchalik HTTPS tunnel oching:

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

   Terminal ko‘rsatgan `https://....trycloudflare.com` manzilini nusxalang. Tunnel terminalini ochiq qoldiring.

4. BotFather’da `/setmenubutton` buyrug‘ini yuboring, botni tanlang, tugma nomini kiriting (masalan, `Do‘kon`) va tunnel bergan HTTPS manzilni URL sifatida yuboring. Shundan so‘ng bot chatidagi Menu tugmasi Mini App’ni ochadi.

5. `.env.local` ichiga bot tokeni bilan birga quyidagini kiriting va Next.js serverini qayta ishga tushiring:

   ```env
   TELEGRAM_WEB_APP_URL=https://....trycloudflare.com
   ```

Tunnel URL’i har ishga tushirganda o‘zgarishi mumkin. Yangi URL chiqqanda BotFather’dagi menu button URL’ini va `.env.local` dagi `TELEGRAM_WEB_APP_URL` qiymatini yangilang. URL o‘zgargach serverni qayta ishga tushiring.

Telegram ichida Mini App ochilganda foydalanuvchi `initData` serverda bot tokeni bilan tekshiriladi. Mini App’ni ochish uchun bot webhooki shart emas; BotFather’dagi menu button yetarli.

## Telegram Business va HUMO xabarlari

1. BotFather’da bot uchun **Business Mode** va botlararo aloqa rejimini yoqing.
2. Telegram Business sozlamalarida `@starnex_app` botini ulang; `@HUMOcardbot` chatiga kirish va javob yozish huquqlarini bering.
3. `.env.local` ga qabul qiluvchi HUMO karta raqamini `NEXT_PUBLIC_HUMO_PAYMENT_CARD` ga va karta egasining ismini `NEXT_PUBLIC_HUMO_PAYMENT_CARD_NAME` ga yozing. To‘liq karta raqamini Git’ga qo‘shmang.

Bot `@HUMOcardbot` dan kelgan `CLICK EWALLET HUMO>T` “To‘ldirish” xabaridagi kirim summasini aynan shu summadagi kutilayotgan buyurtma bilan bog‘laydi. Xabardagi `HUMOCARD` oxirgi raqamlari qabul qiluvchi karta raqami bilan taqqoslanmaydi. Asosiy summadan 1–99 so‘m kamaytirib, har bir faol buyurtmaga takrorlanmaydigan to‘lov summasi ajratiladi. Balans buyurtmalari va balanslar `.local-data/orders.json` faylida saqlanadi. CLICK tugmasi uchun merchant ma’lumotlari (`CLICK_MERCHANT_ID`, `CLICK_SERVICE_ID`) talab qilinadi.

Buyurtma to‘lovi tasdiqlanadi; Telegram Stars’ni avtomatik yuborish uchun yetkazib berish provayderi alohida ulanishi kerak.

## Vercel deploy (ixtiyoriy)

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

## Hozirgi ulanish holati

Mini App Telegram `initData` imzosini `TELEGRAM_BOT_TOKEN` bilan tekshiradi. Bot webhook maxfiy header bilan himoyalangan. Lokal buyurtmalar `.local-data/orders.json` faylida turadi. Bu fayl faqat shu kompyuterda; Git’ga qo‘shilmaydi.

## Narx va provayderlar

1 Star = 200 so‘m, miqdor chegarasi 1–10 000. Markaziy hisob `shared/pricing.ts` da. Buyurtma va balanslar serverdagi `.local-data/orders.json` faylida saqlanadi; brauzer keshi balans manbai hisoblanmaydi. Payment va Stars provider interfeyslari `src/lib/server/providers/` da; haqiqiy provayder API shartnomalarisiz tashqi so‘rov yuborilmaydi.

## REST API

- `GET /health` — API holati.
- `GET /api/config` — narx va miqdor cheklovlari.
- `POST /api/orders` — `{ "username": "some_user", "quantity": 50 }`.
- `GET /api/orders/:id` — shu Telegram foydalanuvchisining buyurtmasi.
- `POST /api/telegram/auth` — Telegram Mini App foydalanuvchisini tekshiradi.
- `POST /api/telegram/webhook` — botning webhook update’lari.
- `POST /api/webhooks/payment` — 501; provayder webhook shartnomasi sozlanmagan.
