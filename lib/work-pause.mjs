import { db, ensure, fail, one, rows, tx } from './core.mjs';
import {
  duePause,
  newPausePlan,
  pausePreferences,
  workTransition,
} from '../public/clock.js';

const preferenceFields =
  'auto_pause_enabled AS enabled, auto_pause_after_minutes AS "afterMinutes", auto_pause_duration_minutes AS "durationMinutes"';
export const readPausePreferences = (c, id) =>
  one(c, 'SELECT ' + preferenceFields + ' FROM accounts WHERE id=$1', id);
export const readPausePlan = (c, id) =>
  one(
    c,
    'SELECT phase,due_at AS "dueAt",duration_minutes AS "durationMinutes" FROM work_pause_plans WHERE account=$1',
    id,
  );
const readLast = (c, id) =>
  one(
    c,
    `WITH head AS (
      SELECT id,event,location,stamped_at FROM effective_work_stamps
      WHERE account=$1 AND source_correction_id IS NULL ORDER BY id DESC LIMIT 1
    )
    SELECT event,location FROM (
      SELECT * FROM head
      UNION ALL
      SELECT id,event,location,stamped_at FROM effective_work_stamps
      WHERE account=$1 AND source_correction_id IS NOT NULL
        AND (NOT EXISTS (SELECT 1 FROM head) OR stamped_at>(SELECT stamped_at FROM head))
    ) candidates ORDER BY stamped_at DESC,id DESC LIMIT 1`,
    id,
  );
const deletePlan = (c, id) =>
  c.query('DELETE FROM work_pause_plans WHERE account=$1', [id]);

export async function savePausePreferences(c, id, raw) {
  const settings = pausePreferences(raw);
  ensure(
    settings,
    'Bitte gib gültige Minutenwerte für Pausenbeginn und Pausendauer ein.',
  );
  await one(c, 'SELECT id FROM accounts WHERE id=$1 FOR UPDATE', id);
  await c.query(
    'UPDATE accounts SET auto_pause_enabled=$1,auto_pause_after_minutes=$2,auto_pause_duration_minutes=$3 WHERE id=$4',
    [settings.enabled, settings.afterMinutes, settings.durationMinutes, id],
  );
  // Turning automation off cancels a pending start. Once a pause has started,
  // it retains its scheduled end unless the user stamps out or ends it first.
  if (!settings.enabled)
    await c.query(
      "DELETE FROM work_pause_plans WHERE account=$1 AND phase='waiting'",
      [id],
    );
}

// The caller holds the account lock. All writers, including the timer, use it.
async function applyDue(c, id, till) {
  let plan = await readPausePlan(c, id);
  if (!plan || new Date(plan.dueAt) > till) return;
  let last = await readLast(c, id);
  while (plan && new Date(plan.dueAt) <= till) {
    const next = duePause(plan, last, till);
    if (!next) {
      await deletePlan(c, id);
      break;
    }
    await c.query(
      'INSERT INTO work_stamps (account,event,location,stamped_at,automatic) VALUES ($1,$2,$3,$4,true)',
      [id, next.stamp.event, next.stamp.location, next.stamp.at],
    );
    plan = next.plan;
    last = next.stamp;
    if (plan)
      await c.query(
        'UPDATE work_pause_plans SET phase=$1,due_at=$2 WHERE account=$3',
        [plan.phase, plan.dueAt, id],
      );
    else await deletePlan(c, id);
  }
}

export async function stampWork(c, id, p) {
  await one(c, 'SELECT id FROM accounts WHERE id=$1 FOR UPDATE', id);
  const { at } = await one(c, 'SELECT clock_timestamp() AS at');
  await applyDue(c, id, at);
  const last = await readLast(c, id);
  let location;
  try {
    location = workTransition(last, p.event, p.location);
  } catch (error) {
    fail(error.message, 409);
  }
  await c.query(
    'INSERT INTO work_stamps (account,event,location,stamped_at) VALUES ($1,$2,$3,$4)',
    [id, p.event, location, at],
  );

  if (p.event === 'arrive') {
    const plan = newPausePlan(await readPausePreferences(c, id), at);
    if (plan)
      await c.query(
        "INSERT INTO work_pause_plans (account,phase,due_at,duration_minutes) VALUES ($1,'waiting',$2,$3)",
        [id, plan.dueAt, plan.durationMinutes],
      );
  } else if (p.event !== 'location') await deletePlan(c, id);
}

export async function reconcileDuePause(id) {
  const due = await one(
    db,
    'SELECT 1 FROM work_pause_plans WHERE account=$1 AND due_at<=clock_timestamp()',
    id,
  );
  if (!due) return;
  await tx(async (c) => {
    await one(c, 'SELECT id FROM accounts WHERE id=$1 FOR UPDATE', id);
    const { at } = await one(c, 'SELECT clock_timestamp() AS at');
    await applyDue(c, id, at);
  });
}

export async function sweepDuePauses() {
  const due = await rows(
    db,
    'SELECT account FROM work_pause_plans WHERE due_at<=clock_timestamp() ORDER BY due_at LIMIT 100',
  );
  for (const item of due) await reconcileDuePause(item.account);
}
