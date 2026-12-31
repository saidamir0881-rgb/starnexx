'use client';

import { useState } from 'react';
import { Clock3, Zap } from 'lucide-react';
import { planDays, sendTime } from './gifts';

const HOUR = 3600, DAY = 24 * HOUR, TASHKENT = 5 * HOUR;
/** The start of the day in Tashkent that this moment (Unix time) belongs to. */
const dayOf = (at: number) => Math.floor((at + TASHKENT) / DAY) * DAY - TASHKENT;

/** Now, or a whole hour of the coming days by the clock of Tashkent. `value`: Unix time, null for now. */
export function GiftTime({ value, onChange }: { value: number | null; onChange: (at: number | null) => void }) {
  const [now] = useState(() => Date.now() / 1000);
  // The shop needs a few minutes before the first hour.
  const first = Math.ceil((now + 5 * 60) / HOUR) * HOUR, last = Math.floor((now + planDays * DAY) / HOUR) * HOUR, today = dayOf(now);
  const days: number[] = [];
  for (let day = dayOf(first); day <= last; day += DAY) days.push(day);
  const chosen = value === null ? null : dayOf(value);
  const hours = chosen === null ? [] : Array.from({ length: 24 }, (_, hour) => chosen + hour * HOUR).filter(at => at >= first && at <= last);
  const tap = (at: number | null) => { window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.(); onChange(at); };
  const pickDay = (day: number) => {
    const same = value === null ? 9 * HOUR : value - dayOf(value);
    tap(Math.min(last, Math.max(first, day + same)));
  };
  return <div className="gift-time"><span className="field-label" id="gift-time">Qachon yuboramiz?</span>
    <div className="time-switch" role="group" aria-labelledby="gift-time"><button aria-pressed={value === null} onClick={() => tap(null)}><Zap size={16}/> Hozir</button><button aria-pressed={value !== null} onClick={() => value === null && tap(first)}><Clock3 size={16}/> Vaqtini tanlash</button></div>
    {value !== null && <><div className="time-days" role="group" aria-label="Kuni">{days.map(day => <button key={day} aria-pressed={day === chosen} onClick={() => pickDay(day)}>{day === today ? 'Bugun' : day === today + DAY ? 'Ertaga' : sendTime(day * 1000).split(',')[0]}</button>)}</div>
      <div className="time-hours" role="group" aria-label="Soati">{hours.map(at => <button key={at} aria-pressed={at === value} onClick={() => tap(at)}>{sendTime(at * 1000).slice(-5)}</button>)}</div>
      <p className="form-hint">Pul hozir balansdan yechiladi, sovg‘a <b>{sendTime(value * 1000)}</b> da o‘zi ketadi (Toshkent vaqti). Ungacha Tarixdan bekor qilsangiz, pul qaytadi.</p></>}
  </div>;
}
