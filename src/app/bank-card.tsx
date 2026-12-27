import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** The card the customer sends money to, drawn like a real one. A press anywhere on it copies the number. */
export function BankCard({ number, name, onCopy }: { number: string; name: string; onCopy: () => Promise<boolean> }) {
  const [copied, setCopied] = useState(0);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(0), 1800); return () => window.clearTimeout(timer); }, [copied]);
  const digits = number.replace(/\D/g, ''), groups = digits.match(/.{1,4}/g) ?? [];
  const brand = /^(9860|4073)/.test(digits) ? 'HUMO' : /^(8600|5614)/.test(digits) ? 'UZCARD' : 'KARTA';
  return <button type="button" className={`bank-card${copied ? ' copied' : ''}`} aria-label={`Karta raqamini nusxalash: ${groups.join(' ')}${name ? `, ${name}` : ''}`} onClick={() => void onCopy().then(done => done && setCopied(Date.now()))}>
    <span className="bank-card-face">
      <span className="bank-card-top"><b>{brand}</b><i>{copied ? <><Check size={13}/> Nusxalandi</> : <><Copy size={13}/> Nusxalash</>}</i></span>
      <span className="bank-card-middle">
        <svg className="bank-card-chip" viewBox="0 0 46 34" aria-hidden="true"><defs><linearGradient id="chip" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fbe9b0"/><stop offset=".5" stopColor="#d6a748"/><stop offset="1" stopColor="#f3d68a"/></linearGradient></defs><rect x=".5" y=".5" width="45" height="33" rx="6" fill="url(#chip)" stroke="#8d6a22"/><path d="M0 12h15M0 22h15M31 12h15M31 22h15M15 1v32M31 1v32M15 17h16" stroke="#8d6a22" fill="none"/><rect x="15" y="9" width="16" height="16" rx="4" fill="url(#chip)" stroke="#8d6a22"/></svg>
        <svg className="bank-card-waves" viewBox="0 0 20 24" aria-hidden="true"><path d="M3 8q3 4 0 8M8 5q5.500 7 0 14M13 2q8 10 0 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
      </span>
      <span className="bank-card-number">{groups.map((group, index) => <span key={index} style={{ animationDelay: `${.45 + index * .09}s, ${index * .07}s` }}>{group}</span>)}</span>
      <span className="bank-card-name">{name || ' '}</span>
    </span>
  </button>;
}
