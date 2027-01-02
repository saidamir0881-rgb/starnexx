'use client';

import { useState } from 'react';
import { api } from '../client';
import { closedNote } from '../support';
import { Confirm, problem, type Say, type Settings } from './parts';

/** Runs one admin command and tells how it went. */
function useCommand(say: Say) {
  const [busy, setBusy] = useState(false);
  const run = async (body: object, done: string, after?: () => void) => {
    setBusy(true);
    try { await api('/api/admin', body); say(done); after?.(); } catch (error) { say(problem(error), true); }
    setBusy(false);
  };
  return { busy, run };
}

export function CloseShop({ settings, text, say, onChanged }: { settings: Settings; text: string; say: Say; onChanged: () => void }) {
  const [note, setNote] = useState(text);
  const { busy, run } = useCommand(say);
  const closed = settings.closed === 1;
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>{closed ? '⛔ Do‘kon yopiq' : 'Do‘konni vaqtincha yopish'}</h2><p>{closed ? 'Mijozlar buyurtma bera olmaydi. Siz sinab ko‘rishingiz mumkin.' : 'Yangi buyurtmalar to‘xtaydi, berilganlari yetkaziladi'}</p></div></div>
    <textarea className="note-input tall" aria-label="Mijozlarga xabar" maxLength={300} placeholder={closedNote} value={note} onChange={event => setNote(event.target.value)}/>
    <div className="settings-save tool-row">{closed && note !== text && <button className="admin-action" disabled={busy} onClick={() => run({ action: 'close', closed: true, text: note }, 'Xabar yangilandi.', onChanged)}>Xabarni saqlash</button>}
      <Confirm key={String(closed)} className={`admin-action${closed ? ' complete' : ''}`} disabled={busy} label={closed ? 'Do‘konni ochish' : 'Do‘konni yopish'} onConfirm={() => run({ action: 'close', closed: !closed, text: note }, closed ? 'Do‘kon ochildi.' : 'Do‘kon yopildi.', onChanged)}/></div>
  </section>;
}

export function CardForm({ card, name, say, onChanged }: { card: string | null; name: string; say: Say; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState('');
  const [owner, setOwner] = useState(name);
  const { busy, run } = useCommand(say);
  const digits = number.replace(/\D/g, '');
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>To‘lov kartasi</h2><p>Mijozlar pulni shu kartaga o‘tkazadi</p></div></div>
    <div className="config-row"><div><strong>{card ?? 'Kiritilmagan'}</strong><span>{name || 'Egasi ko‘rsatilmagan'}</span></div><button className="admin-action" onClick={() => setOpen(!open)}>{open ? 'Yopish' : 'Almashtirish'}</button></div>
    {open && <div className="adjust-box"><input className="note-input" aria-label="Yangi karta raqami" inputMode="numeric" autoComplete="off" placeholder="Karta raqami, 16 raqam" value={number} onChange={event => setNumber(event.target.value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 '))}/>
      <input className="note-input" aria-label="Karta egasi" maxLength={60} placeholder="Karta egasining ismi" value={owner} onChange={event => setOwner(event.target.value)}/>
      {digits.length >= 4 && !digits.startsWith('9860') && <p className="adjust-error">Bu HUMO karta emas: to‘lovlar o‘zi tasdiqlanmaydi, har birini qo‘lda tasdiqlaysiz.</p>}
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>Avtomatik tasdiqlash uchun karta @HUMOcardbot’da, bot ulangan Telegram akkauntingizda bo‘lishi kerak. Faqat karta raqamini yozing: PIN, SMS kod yoki CVV hech qachon kerak emas.</p>
      <Confirm key={number + owner} className="primary-button" disabled={busy || digits.length !== 16} label="Kartani almashtirish" onConfirm={() => run({ action: 'card', card: number, name: owner }, 'Karta almashtirildi.', () => { setOpen(false); setNumber(''); onChanged(); })}/></div>}
  </section>;
}

export function Backup({ settings, say, onChanged }: { settings: Settings; say: Say; onChanged: () => void }) {
  const { busy, run } = useCommand(say);
  const weekly = settings.weeklyBackup === 1;
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Zaxira nusxa</h2><p>Mijozlar, balanslar va buyurtmalar fayl bo‘lib Telegram’ingizga keladi</p></div></div>
    <div className="config-row"><div><strong>Hozir olish</strong><span>Bot sizga 2 ta fayl yuboradi</span></div><button className="admin-action" disabled={busy} onClick={() => run({ action: 'backup' }, 'Fayllar botdagi chatingizga yuborildi.')}>{busy ? 'Kuting…' : 'Olish'}</button></div>
    <div className="config-row"><div><strong className={weekly ? 'auto-on' : ''}>Har dushanba o‘zi kelsin</strong><span>Ertalabki hisobot bilan birga</span></div><Confirm key={String(weekly)} className={`admin-action${weekly ? '' : ' complete'}`} disabled={busy} label={weekly ? 'O‘chirish' : 'Yoqish'} onConfirm={() => run({ action: 'settings', values: { weeklyBackup: weekly ? 0 : 1 } }, 'Saqlandi.', onChanged)}/></div>
  </section>;
}

export function CustomerTools({ id, blocked, say, onChanged }: { id: number; blocked: boolean; say: Say; onChanged: () => void }) {
  const [text, setText] = useState('');
  const { busy, run } = useCommand(say);
  return <><h3>Mijozga yozish</h3><textarea className="note-input tall" aria-label="Mijozga xabar" maxLength={2000} placeholder="Xabar bot nomidan boradi" value={text} onChange={event => setText(event.target.value)}/>
    <div className="settings-save tool-row"><Confirm key={`b${blocked}`} className="admin-action" disabled={busy} label={blocked ? 'Blokdan chiqarish' : 'Bloklash'} onConfirm={() => run({ action: 'block', userId: id, blocked: !blocked }, blocked ? 'Mijoz blokdan chiqarildi.' : 'Mijoz bloklandi: endi xarid qila olmaydi.', onChanged)}/>
      <button className="admin-action complete" disabled={busy || !text.trim()} onClick={() => run({ action: 'write', userId: id, text }, 'Xabar yuborildi.', () => setText(''))}>Yuborish</button></div></>;
}

/** What the admin wants to remember. The customer never sees it. */
export function CustomerNote({ id, note, say, onChanged }: { id: number; note: string | null; say: Say; onChanged: () => void }) {
  const [text, setText] = useState(note ?? '');
  const { busy, run } = useCommand(say);
  return <><h3>Eslatma</h3><textarea className="note-input tall" aria-label="Mijoz haqida eslatma" maxLength={500} placeholder="Faqat siz ko‘rasiz, masalan: chek bilan muammo bo‘lgan" value={text} onChange={event => setText(event.target.value)}/>
    {text.trim() !== (note ?? '') && <div className="settings-save"><button className="admin-action complete" disabled={busy} onClick={() => run({ action: 'note', userId: id, text }, text.trim() ? 'Eslatma saqlandi.' : 'Eslatma o‘chirildi.', onChanged)}>Eslatmani saqlash</button></div>}</>;
}

/** What to do without a programmer, in the order in which it usually goes wrong. */
const guide: [string, string[]][] = [
  ['Mijozlar bahosi', ['Bot har yetkazishdan keyin 1–5 baho so‘raydi, bir mijozdan haftasiga ko‘pi bilan bir marta.', 'Past baho kelsa, bot sizga darhol yozadi: mijozdan sababini so‘rang.', 'Mijoz yozgan fikr sizga keladi. “Do‘konda ko‘rsatish”ni bossangiz, do‘konda chiqadi.', 'O‘chirish yoki fikrni yashirish: Reklama → Mijozlar bahosi.']],
  ['Nimalar o‘zi ishlaydi', ['To‘lov tushsa, bot uni summasidan taniydi, balansni to‘ldiradi va tanlangan Stars yoki sovg‘ani o‘zi yuboradi.', 'Telegram yangi sovg‘a chiqarsa, do‘konga o‘zi qo‘shiladi. Bot rasm chizib, hamma mijozga va kanalga yozadi (kuniga ko‘pi bilan 2 marta).', 'To‘lov ochib, to‘lamagan mijozdan bot bir marta “Yordam kerakmi?” deb so‘raydi (haftasiga ko‘pi bilan bir marta, kechasi yozmaydi).', 'Foyda 3 foizdan kamaysa, bot sizga yangi narxni tavsiya qiladi.', 'O‘chirish yoki yoqish: Sozlamalar → Xabarlar. Yangi sovg‘a e’loni: Sozlamalar → Sovg‘alar.']],
  ['Vaqtga qo‘yilgan sovg‘a', ['Mijoz sovg‘ani olayotib to‘liq soatni tanlashi mumkin (masalan 00:00), ko‘pi bilan 7 kun oldinga. Pul darhol yechiladi.', 'Bot 1 daqiqa oldin tekshiradi: sovg‘a akkauntida Stars yetmasa, Fragment’dan o‘zi oladi va roppa-rosa soatida yuboradi. Hamyonda TON yetarli bo‘lsin.', 'Mijoz vaqtigacha Tarixdan bekor qila oladi. Sovg‘a yuborib bo‘lmasa, pul balansiga o‘zi qaytadi va sizga xabar keladi.', 'Faqat “Sovg‘alarni avtomatik yuborish” yoqilgan bo‘lsa ko‘rinadi.']],
  ['Chegirma qilish', ['Sozlamalar → Chegirma: Stars yoki sovg‘aga foiz yozing, muddatini tanlang. Yangi narx va foydangiz darhol ko‘rinadi.', 'Faqat bitta narsaga qo‘yish: “Aynan bitta mahsulotga” ostida sovg‘ani yoki Stars to‘plamini tanlab, foizini yozing. Yana birini qo‘shish uchun “Yana bitta”ni bosing.', '“Nechta odamga”ga son yozsangiz, shuncha kishi olgach chegirma o‘zi to‘xtaydi va bot sizga yozadi. Bunda har kimga bitta xarid arzon bo‘ladi.', 'Muddati: 1 kun, 3 kun, 1 hafta, 1 oy yoki “Cheksiz” (o‘zingiz olib tashlaguningizcha). Yoqilgan chegirmaga narsa qo‘shsangiz, “O‘zgarmasin” turadi: muddat ham, odam hisobi ham boshidan boshlanmaydi.', 'Post o‘zi ketmaydi. “Rasmli post” belgisini qo‘ysangiz, faqat yangi qo‘shilgan chegirma yoziladi, eskilari qaytarilmaydi.', 'Muddati tugagach, eski narx o‘zi qaytadi. Oldinroq to‘xtatish: “Olib tashlash”.', 'Qizil “zarar” chiqsa, foizni kamaytiring.']],
  ['Mijoz qachon kirgan', ['Mijozlar: har bir ismning tagida do‘konga oxirgi kirgan kuni va soati turadi, eng yangisi tepada.', 'Mijozni bosing → “Do‘konga kirgan vaqtlari”: hamma kirishlari chiqadi.', 'Yarim soatdan kam tanaffus bitta kirish hisoblanadi. 2027-yil 2-yanvargacha faqat kuni yozilgan, soati yo‘q.']],
  ['Bitta mijozga chegirma', ['Mijozlar → mijozni bosing → “Shaxsiy chegirma” → “Berish”.', 'Foizini, muddatini va nechta xaridga ishlashini yozing. Arzon narxni faqat o‘sha mijoz ko‘radi.', 'Umumiy chegirma ham bo‘lsa, mijozga qaysi biri arzon bo‘lsa, o‘shasi ishlaydi.', 'NFT ijaraga ishlamaydi. To‘xtatish: “Olib tashlash”.']],
  ['Kirmay qo‘ygan mijozlarni qaytarish', ['Reklama → Xabar yuborish → “Kirmay qo‘yganlar”. Necha kundan beri kirmaganini yozing, nechta kishi ekani chiqadi.', 'Matn yozing. Chegirma ham bermoqchi bo‘lsangiz, “Har biriga shaxsiy chegirma ham berilsin”ni belgilab, foizini yozing.', '“Avval o‘zimga yuborish” bilan ko‘rib oling, keyin yuboring. O‘zi hech qachon ketmaydi.', 'Boshqa guruhlar ham shu yerda: hali xarid qilmaganlar, ko‘p pul kiritganlar, balansida puli borlar, NFT ijaraga olganlar.']],
  ['Doimiy mijoz chegirmasi', ['Sozlamalar → Doimiy mijoz chegirmasi: qancha pul kiritganga necha foiz berilishini yozing.', 'Yoqishdan oldin pastdagi foydani ko‘ring: qizil “zarar” chiqsa, foizni kamaytiring.', '“Yoqish”ni bosing. Shundan keyin mijoz belgilangan summaga yetsa, narx unga o‘zi arzonlashadi.', 'Umumiy yoki shaxsiy chegirma bilan qo‘shilmaydi: qaysi biri arzon bo‘lsa, o‘shasi ishlaydi.']],
  ['Nima ko‘p sotilyapti', ['Hisobot → “Nima ko‘p sotilyapti”: “7 kun” yoki “30 kun”ni tanlang.', 'Soni, savdosi yoki foydasi bo‘yicha saralanadi. Foydasi ko‘p, lekin kam olinayotgan narsaga chegirma qo‘ygan ma’qul.']],
  ['Do‘st taklifi', ['Bonus ikki qismdan iborat: do‘st kanalga obuna bo‘lganda va birinchi xaridini olganda. Har biri bir marta tushadi.', 'Bir kishi belgilangan sondagi do‘st uchungina bonus oladi.', 'Summalarni o‘zgartirish: Reklama → Do‘st taklif qilish.']],
  ['Telegram Premium’ni sotuvga chiqarish', ['Hozir do‘konda “Hozircha admin orqali” deb turadi: mijoz sizga yozadi, narxini kelishib, o‘zingiz olib berasiz.', 'Sozlamalar → Telegram Premium: 3, 6 va 12 oy narxini tannarxidan balandroq yozib saqlang.', '“Yoqish”ni bosing: do‘konda “Yangi” bo‘lib chiqadi. “O‘chirish” uni yana yashiradi.', 'Buyurtma tushsa, bot sizga yozadi: Fragment’da username va muddatni tanlab to‘lang, keyin “Yetkazildi”ni bosing.', 'Fragment “already subscribed” desa, bu odamda Premium bor: “Balansga qaytarish”ni bosing.', 'Avtomatik yuborishni birinchi marta yoqqaningizda bitta 3 oylik buyurtma bilan sinab ko‘ring.']],
  ['NFT ijara', ['Kalit: marketapp.org/api-token ga do‘kon hamyoni bilan kirib oling, Render’ga MARKETAPP_TOKEN nomi bilan kiriting. Boshqa hamyon bilan olingan kalit ishlamaydi.', 'Sozlamalar → NFT ijara → “Tekshirish”: nechta NFT borligi chiqadi. Avval “Faqat admin” holatida bitta arzonini o‘zingiz olib ko‘ring.', '“Hammaga ochish” mijozlarga ko‘rsatadi, “O‘chirish” yashiradi.', 'Ijara olinmasa, pul mijoz balansiga o‘zi qaytadi. Ijara olinib, profilga chiqmasa, mijoz Tarix’dan qayta ulaydi yoki siz “Balansga qaytarish”ni bosasiz.', '“Ijara to‘xtatildi” degan xabar kelsa, avval marketapp.org → Мои аренды’ni tekshiring, keyin qayta yoqing.']],
  ['Pul tushdi, lekin buyurtma tasdiqlanmadi', ['Karta ilovangizda aynan shu summa tushganini tekshiring.', 'Buyurtmalar → “Mijoz to‘ladim degan” ni tanlang va summani toping.', 'Mos kelsa, “Pul tushgan”ni ikki marta bosing. Mijoz balansi to‘ladi, tanlagan xaridi o‘zi ketadi.', 'Summa boshqacha bo‘lsa: Mijozlar → mijozni oching → “Pul qo‘shish” bilan haqiqiy tushgan summani qo‘shing.']],
  ['To‘lovlar umuman o‘zi tasdiqlanmayapti', ['Telegram → Sozlamalar → Telegram Business → Chatbots’ni oching.', 'Do‘kon boti ulanganini va @HUMOcardbot chati unga ochiqligini tekshiring.', '@HUMOcardbot’ga kirib, karta ulangan va xabar kelayotganini ko‘ring.', 'Tuzalguncha: HUMO xabarini botga forward qiling yoki buyurtmani qo‘lda tasdiqlang.']],
  ['Buyurtma avtomatik ketmadi', ['Bot sababini yozadi, Buyurtmalarda ham ko‘rinadi.', '“Pul yetmaydi” bo‘lsa, hamyonni to‘ldiring va “Avtomatik yuborish”ni bosing.', 'Qo‘lda yuborish: fragment.com/stars/buy → username → miqdor → to‘lang. Keyin “Yetkazildi”ni bosing.', '“QAYTA YUBORMANG” deb yozilgan bo‘lsa, avval fragment.com/stars/history dan ketgan-ketmaganini tekshiring, aks holda ikki marta to‘laysiz.']],
  ['TON tugab qoldi', ['Holat bo‘limida hamyon manzilini ko‘ring yoki Sozlamalar → Avtomatik yuborish → Tekshirish.', 'Shu manzilga faqat TON tarmog‘i orqali TON yuboring.', '1–2 daqiqadan keyin “Tekshirish”ni bosing, yangi qoldiq ko‘rinadi.']],
  ['Fragment uzilib qoldi', ['Kompyuterda Chrome’da fragment.com ga kiring: Telegram bilan kirib, do‘kon hamyonini ulang.', 'F12 → Application → Cookies → fragment.com ni oching.', 'stel_token va stel_ton_token qiymatlarini nusxalang.', 'Render → starnexx → Environment: FRAGMENT_STEL_TOKEN va FRAGMENT_STEL_TON_TOKEN ni yangilab, saqlang.', 'Bu qiymatlarni hech kimga yubormang, chatga ham yozmang.']],
  ['Star narxi va zarar', ['TON qimmatlashsa, tannarx oshadi. Ertalabki hisobot foyda kamayganini aytadi.', 'Sozlamalar → Avtomatik yuborish → Tekshirish: 50 ⭐ tannarxi va foydasi ko‘rinadi.', 'Sozlamalar → 1 Star narxi’ni ko‘taring. Zarar bo‘ladigan buyurtma o‘zi ketmaydi, sizga xabar keladi.']],
  ['Do‘kon ochilmayapti', ['Bir daqiqa kuting: kechasi server uxlab, uyg‘onishi mumkin.', 'render.com ga kirib, starnexx yonida “Live” yozilganini tekshiring.', 'Bo‘lmasa: Manual Deploy → Restart service.', '“Suspended” bo‘lsa, oylik bepul soat tugagan: oy boshini kuting yoki Starter tarifiga o‘ting.']],
  ['Mijoz pulini qaytarishni so‘rasa', ['Hali yetkazilmagan buyurtmada “Balansga qaytarish”ni bosing, pul mijoz balansiga tushadi.', 'Kartaga qaytarsangiz: pulni o‘zingiz o‘tkazing, keyin Mijozlar → mijoz → “Ayirish” bilan balansdan oling.', 'Yetkazilgan Stars qaytarilmaydi.']],
];
export const Guide = () => <section className="admin-section"><div className="admin-section-heading"><div><h2>Yo‘riqnoma</h2><p>Muammo chiqsa, nima qilish kerak</p></div></div>
  <div className="guide">{guide.map(([title, steps]) => <details key={title}><summary>{title}</summary><ol>{steps.map(step => <li key={step}>{step}</li>)}</ol></details>)}</div></section>;
