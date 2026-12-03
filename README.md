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

## Real integratsiyalar

- `PaymentProvider` kontrakti va `WalletPaymentProvider` qobig'i `backend/src/providers/payment.ts` da.
- `StarsProvider`, `MockStarsProvider` va xavfsiz `PayStarsProvider` qobig'i `backend/src/providers/stars.ts` da.
- PayStars uchun endpoint va payload o'ylab topilmagan. Provayderning rasmiy hujjatlarisiz adapter so'rov yubormaydi.
- `.env.example` da ko'rsatilgan kalitlarni backendga qo'ying. `PAYSTARS_ENABLED` va `WALLET_ENABLED` sukut bo'yicha false.
- Haqiqiy ulashdan oldin provayderning autentifikatsiya/imzo spetsifikatsiyasi, idempotency qoidalari, qayta urinish va timeout siyosati belgilanib, webhook imzosi tekshirilib, tranzaksiyalar DBda atomar saqlanishi kerak.
- Telegram WebApp skripti yuklanadi, ammo Telegram `initData` backend tekshiruvi bot tokenisiz faol emas. Backend mijoz yuborgan Telegram IDga ishonmaydi; `/api/telegram/auth` hozir 501 qaytaradi.

## REST API

- `GET /health` — API holati va demo rejimi.
- `GET /api/config` — markaziy narx va limitlar.
- `POST /api/orders` — `{ "username": "some_user", "quantity": 50 }`; server narxni hisoblaydi, demo payment `pending` qoladi.
- `GET /api/orders` va `GET /api/orders/:id` — demo jarayon xotirasidagi buyurtmalar.
- `POST /api/webhooks/payment` — 501; webhook protokoli/integratsiyasi sozlanmagan.

`/admin` demo dashboard buyurtmalarni joriy brauzer `localStorage` idan ko'rsatadi; unda autentifikatsiya, server statistikasi yoki holatni o'zgartirish yo'q. Admin autentifikatsiyasi va boshqaruv API'si real xizmatga ulanmaguncha admin rejimi demo deb belgilangan.

## Tekshiruv

`npm run typecheck` va `npm run build` frontend/backend TypeScript hamda production buildni tekshiradi. Narx hisoblashning mustaqil utilitysi `shared/pricing.ts` da.
