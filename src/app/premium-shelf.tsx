import { Was } from './shelf';
import { ArrowRight } from 'lucide-react';
import { money } from './client';
import type { PremiumPlan } from './premium';

/** The star of Telegram Premium, in the colours Telegram gives it. */
export function PremiumArt({ size = 26 }: { size?: number }) {
  return <svg className="premium-art" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="premium-fill" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset=".45" stopColor="#d9d9e0"/><stop offset="1" stopColor="#8f8f9a"/></linearGradient></defs><path d="M24 4.5l5.9 12.3 13.4 1.8-9.8 9.4 2.4 13.4L24 35l-11.9 6.4 2.4-13.4-9.8-9.4 13.4-1.8z" fill="url(#premium-fill)" stroke="#f3bd45" strokeWidth="1.6" strokeLinejoin="round"/><path d="M23 11l-3.7 8.2-8.6 1.3" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity=".85"/></svg>;
}

export function PremiumShelf({ plans, onPick }: { plans: PremiumPlan[]; onPick: (plan: PremiumPlan) => void }) {
  const dearest = Math.max(...plans.map(plan => plan.price / plan.months));
  const best = plans.reduce((a, b) => b.price / b.months < a.price / a.months ? b : a);
  return <><div className="shelf-note"><span>Premium’i yo‘q akkauntga sovg‘a bo‘lib boradi</span></div>
    <div className="premium-grid">{plans.map((plan, i) => { const saved = Math.round(100 - plan.price / plan.months / dearest * 100); return <button className={`shelf-card premium-card${plan === best && saved > 0 ? ' best' : ''}`} key={plan.months} style={{ '--i': i } as React.CSSProperties} onClick={() => onPick(plan)}>
      <PremiumArt size={50}/><span className="premium-text"><strong>{plan.months} oy{saved > 0 && <em>−{saved}%</em>}</strong><small>oyiga {money(Math.round(plan.price / plan.months))}</small></span><span className="card-price"><Was price={plan.was}/>{money(plan.price)}</span></button>; })}</div></>;
}

/** Premium without prices yet: the admin sells it in a chat. */
export const PremiumAsk = ({ onAsk }: { onAsk: () => void }) => <div className="premium-ask"><PremiumArt size={84}/><strong>Telegram Premium</strong><em>Hozircha admin orqali</em>
  <p>Adminga yozing: narxini aytadi va o‘zingizga yoki do‘stingizga olib beradi.</p><button className="primary-button" onClick={onAsk}>Adminga yozish <ArrowRight size={18}/></button></div>;

/** Tells about Premium until the customer has looked at it once. */
export const PremiumNews = ({ onOpen }: { onOpen: () => void }) => <button className="premium-news" onClick={onOpen}><PremiumArt size={46}/><span><em>YANGI</em><strong>Telegram Premium ham bor!</strong><small>So‘mda, balansingizdan oling</small></span><ArrowRight size={20}/></button>;
