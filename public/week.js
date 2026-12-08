import { berlinInput, dateInput } from './sample.js';
import { workStatus } from './clock.js';

export function offsetDay(day, delta) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function weekRange(day = dateInput(Date.now()).slice(0, 10)) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))
    throw Error('Ungültiges Datum.');
  const date = new Date(day + 'T12:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day)
    throw Error('Ungültiges Datum.');
  const monday = offsetDay(day, -((date.getUTCDay() + 6) % 7));
  const days = Array.from({ length: 8 }, (_, i) => offsetDay(monday, i));
  const limits = days.map((key) => Date.parse(berlinInput(key + 'T00:00')));
  return { monday, days, limits };
}

export function weeklyTotals(range, data, now = Date.now()) {
  const days = range.days
    .slice(0, 7)
    .map((day) => ({ day, working: 0, paused: 0, stamps: [] }));
  let previous = data.before;
  let cursor = range.limits[0];
  const end = Math.min(now, range.limits[7]);
  const addTime = (to) => {
    const status = workStatus(previous);
    if (status === 'out') return;
    for (const [index, day] of days.entries()) {
      const start = Math.max(cursor, range.limits[index]);
      const stop = Math.min(to, range.limits[index + 1]);
      if (stop > start) day[status] += stop - start;
    }
  };
  for (const stamp of data.stamps) {
    const at = Date.parse(stamp.at);
    if (at < range.limits[0] || at > end || at >= range.limits[7]) continue;
    addTime(at);
    const index = range.limits.findIndex((limit) => limit > at) - 1;
    days[index].stamps.push(stamp);
    previous = stamp;
    cursor = at;
  }
  addTime(end);
  return days;
}
