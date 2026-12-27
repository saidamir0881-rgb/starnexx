export const seasons = ['winter', 'spring', 'summer', 'autumn'] as const;
export type Season = typeof seasons[number];
export const seasonInfo: Record<Season, { name: string; emoji: string; months: string }> = {
  winter: { name: 'Qish', emoji: '❄️', months: 'dekabr – fevral' },
  spring: { name: 'Bahor', emoji: '🌸', months: 'mart – may' },
  summer: { name: 'Yoz', emoji: '☀️', months: 'iyun – avgust' },
  autumn: { name: 'Kuz', emoji: '🍂', months: 'sentabr – noyabr' },
};

/** The season in Uzbekistan at this moment: winter starts on 1 December, spring on 1 March, and so on. */
export const seasonByDate = (at = Date.now()): Season => seasons[Math.floor((new Date(at + 5 * 3_600_000).getUTCMonth() + 1) % 12 / 3)];

const KEY = 'starnex-season';
/** Runs before the first paint, so that the page never shows the colours of another season. The rules are those of `chooseSeason`. */
export const seasonScript = `(function(){var s=${JSON.stringify(seasons)},n=0;try{n=+new URLSearchParams(location.search).get('mavzu')||+localStorage.getItem('${KEY}')||0}catch(e){}document.documentElement.dataset.season=s[n-1]||s[Math.floor((new Date(Date.now()+18e6).getUTCMonth()+1)%12/3)]})()`;

/** `choice` is the admin's setting: 0 follows the calendar, 1–4 is a fixed season; undefined while it is not known yet. `?mavzu=1…4` shows a season only to whoever opens it. */
export function chooseSeason(choice?: number): Season {
  let number = choice;
  try {
    if (choice === undefined) number = Number(localStorage.getItem(KEY));
    else if (choice) localStorage.setItem(KEY, String(choice));
    else localStorage.removeItem(KEY);
  } catch { /* storage may be blocked */ }
  const season = seasons[(Number(new URLSearchParams(location.search).get('mavzu')) || number || 0) - 1] ?? seasonByDate();
  document.documentElement.dataset.season = season;
  return season;
}
