// Connects the Telegram account that gives the shop's gifts. Run it on your own computer: npm run gift-login
// The result opens that account, so it is copied to the clipboard for Render and never shown or saved.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { MemoryStorage, TelegramClient } from '@mtcute/node';

let hidden = false;
const input = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const write = input._writeToOutput.bind(input);
// Secrets are shown as stars, so it is clear that something is being typed.
let prompt = '';
input._writeToOutput = text => {
  if (!hidden || /^[\r\n]+$/.test(text)) return write(text);
  write(text.startsWith(prompt) ? prompt + '*'.repeat(text.length - prompt.length) : '*'.repeat(text.length));
};
// Ctrl+C is easily pressed while copying, and closing here would waste the code that Telegram has sent.
input.on('SIGINT', () => { console.log('\nCtrl+C bu yerda ishlamaydi. Javobni yozib, Enter bosing. (Chiqish uchun oynani yoping.)'); input.prompt(true); });
const ask = (question, secret = false) => new Promise(resolve => {
  prompt = question;
  input.question(question, answer => { hidden = false; resolve(answer.trim()); });
  hidden = secret;
});
async function until(question, valid, hint, secret) {
  for (;;) { const answer = await ask(question, secret); if (valid(answer)) return answer; console.log(hint); }
}

console.log('\nSTARNEX: sovg‘a akkauntini ulash\n\nhttps://my.telegram.org sahifasidagi "API development tools" bo‘limidan ikkita qiymat kerak.\nMaxfiy qiymatlar ekranda * bo‘lib ko‘rinadi.\n');
let client;
try {
  const apiId = await until('1. api_id: ', value => /^\d{3,12}$/.test(value), 'Faqat raqamlardan iborat bo‘ladi.');
  const apiHash = await until('2. api_hash (* bo‘lib ko‘rinadi): ', value => /^[a-f0-9]{32}$/i.test(value), '32 ta belgi bo‘lishi kerak.', true);
  client = new TelegramClient({ apiId: Number(apiId), apiHash, storage: new MemoryStorage(), disableUpdates: true, logLevel: 1 });
  const user = await client.start({
    phone: () => until('3. Sovg‘a akkauntining raqami (+998...): ', value => /^\+?\d[\d\s-]{8,}$/.test(value), 'Raqamni + bilan to‘liq yozing.'),
    code: async () => (await until('4. Telegram’ga kelgan kod (* bo‘lib ko‘rinadi): ', value => /^\d{4,8}$/.test(value.replace(/\D/g, '')), 'Kod faqat raqamlardan iborat.', true)).replace(/\D/g, ''),
    password: () => ask('5. Ikki bosqichli parol (* bo‘lib ko‘rinadi): ', true),
    codeSentCallback: () => console.log('Kod yuborildi. Uni shu akkauntning Telegram’idan oling.'),
    invalidCodeCallback: type => console.log(type === 'password' ? 'Parol noto‘g‘ri.' : 'Kod noto‘g‘ri.'),
  });
  const secret = `${apiId}:${apiHash}:${await client.exportSession()}`;
  const copied = spawnSync(process.platform === 'win32' ? 'clip' : 'pbcopy', { input: secret }).status === 0;
  console.log(`\n✅ ${user.displayName}${user.username ? ` (@${user.username})` : ''} ulandi.`);
  if (!user.username) console.log('⚠️ Akkauntga username qo‘ying: Stars shu username’ga olinadi.');
  console.log(copied ? '\nKalit nusxalandi. Endi Render → Environment’da:\n  Key:   GIFT_ACCOUNT\n  Value: Ctrl+V\nKalitni hech kimga, chatga ham yubormang. Render’ga qo‘ygach, boshqa narsa nusxalab, uni xotiradan o‘chiring.'
    : '\n❌ Kalitni nusxalab bo‘lmadi. Qayta urinib ko‘ring.');
} catch (error) { console.log(`\n❌ Ulanmadi: ${error instanceof Error ? error.message : error}`); process.exitCode = 1; }
input.close();
await client?.destroy().catch(() => {});
process.exit();
