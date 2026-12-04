import { fail, one, rows, tx } from './core.mjs';
import { weekRange } from '../public/week.js';

export async function readWorkWeek(account, day) {
  let range;
  try {
    range = weekRange(day);
  } catch {
    fail('Das Datum der Woche ist ungültig.');
  }
  const from = new Date(range.limits[0]);
  const to = new Date(range.limits[7]);
  return tx(async (c) => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const before = await one(
      c,
      'SELECT event,location,stamped_at AS at,automatic FROM recorded_work_stamps WHERE account=$1 AND stamped_at<$2 ORDER BY stamped_at DESC,id DESC LIMIT 1',
      account,
      from,
    );
    const stamps = await rows(
      c,
      'SELECT event,location,stamped_at AS at,automatic FROM recorded_work_stamps WHERE account=$1 AND stamped_at>=$2 AND stamped_at<$3 ORDER BY stamped_at,id',
      account,
      from,
      to,
    );
    return { before: before || null, stamps, now: new Date().toISOString() };
  });
}
