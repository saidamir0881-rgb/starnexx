'use client';

import { useEffect } from 'react';
import { api } from '../client';
import { chooseSeason, seasonByDate, seasonInfo, seasons } from '../season';
import { problem, type Say, type Settings } from './parts';

/** Which season the shop wears: the calendar's own, or one that the admin has fixed. */
export function SeasonSettings({ settings, say, onChanged }: { settings: Settings; say: Say; onChanged: () => void }) {
  const chosen = settings.season, today = seasonInfo[seasonByDate()];
  useEffect(() => { chooseSeason(chosen); }, [chosen]);
  const choose = async (season: number) => {
    try { await api('/api/admin', { action: 'settings', values: { season } }); say(season ? `Do‘konda endi ${seasonInfo[seasons[season - 1]].name} mavzusi.` : 'Mavzu endi faslga qarab o‘zi almashadi.'); onChanged(); }
    catch (error) { say(problem(error), true); }
  };
  return <section className="admin-section config-section"><div className="admin-section-heading"><div><h2>Do‘kon mavzusi</h2><p>{chosen ? 'Mavzuni o‘zingiz tanlagansiz, o‘zi almashmaydi' : `O‘zi almashadi. Hozir: ${today.emoji} ${today.name}`}</p></div></div>
    <div className="config-row"><div><strong className={chosen ? '' : 'auto-on'}>Avtomatik</strong><span>Har fasl boshida o‘zi almashadi</span></div>{chosen ? <button className="admin-action complete" onClick={() => choose(0)}>Yoqish</button> : <b className="auto-on">Yoqilgan</b>}</div>
    {seasons.map((season, i) => <div className="config-row season-row" key={season}><i className={`season-swatch ${season}`}>{seasonInfo[season].emoji}</i><div><strong className={chosen === i + 1 ? 'auto-on' : ''}>{seasonInfo[season].name}</strong><span>{seasonInfo[season].months}</span></div>
      <a className="admin-action" href={`/?mavzu=${i + 1}`}>Ko‘rish</a>{chosen === i + 1 ? <b className="auto-on">Tanlangan</b> : <button className="admin-action" onClick={() => choose(i + 1)}>Qo‘yish</button>}</div>)}
    <p className="muted" style={{ margin: 0, fontSize: 12 }}>“Ko‘rish” mavzuni faqat sizga ko‘rsatadi, mijozlarda hech narsa o‘zgarmaydi.</p>
  </section>;
}
