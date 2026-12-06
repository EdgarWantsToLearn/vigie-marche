import { marketIdeas } from './ideas.mjs';

const dayMs = 86_400_000;

export function homeCandidates(rows, now = Date.now()) {
  const start = now - 7 * dayMs;
  return marketIdeas(rows, 30, now).candidates.flatMap(item => {
    const recentBuys = item.buys.filter(row => {
      const time = Date.parse(row.published);
      return time > start && time <= now;
    }).sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
    if (!recentBuys.length) return [];
    return [{ ...item, recentBuys, publication: recentBuys[0] }];
  });
}

export function moveSincePublication(bars, published) {
  const time = Date.parse(published);
  if (!Number.isFinite(time)) return null;
  const day = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Paris' }).format(time);
  const sessions = new Map();
  for (const bar of bars ?? []) {
    const date = typeof bar?.timestamp === 'string' ? bar.timestamp.slice(0, 10) : '';
    if (date > day && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(bar.close) && bar.close > 0) {
      sessions.set(date, bar.close);
    }
  }
  const points = [...sessions].sort(([a], [b]) => a.localeCompare(b));
  if (points.length < 2) return null;
  const [start, base] = points[0];
  const [end, last] = points.at(-1);
  return { change: (last - base) / base * 100, start, end };
}
