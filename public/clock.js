export const workLabels = {
  arrive: 'Kommen',
  pause: 'Pause beginnen',
  resume: 'Pause beenden',
  location: 'Arbeitsort gewechselt',
  leave: 'Gehen',
};
export const workPlaces = { office: 'Büro', field: 'Außendienst' };
export const defaultPause = {
  enabled: false,
  afterMinutes: 360,
  durationMinutes: 30,
};
export function pausePreferences(raw) {
  if (
    !raw ||
    typeof raw.enabled !== 'boolean' ||
    !Number.isInteger(raw.afterMinutes) ||
    raw.afterMinutes < 1 ||
    raw.afterMinutes > 1440 ||
    !Number.isInteger(raw.durationMinutes) ||
    raw.durationMinutes < 1 ||
    raw.durationMinutes > 240
  )
    return null;
  return {
    enabled: raw.enabled,
    afterMinutes: raw.afterMinutes,
    durationMinutes: raw.durationMinutes,
  };
}
const plusMinutes = (at, minutes) =>
  new Date(new Date(at).getTime() + minutes * 60000).toISOString();
export function newPausePlan(settings, at) {
  return settings.enabled
    ? {
        phase: 'waiting',
        dueAt: plusMinutes(at, settings.afterMinutes),
        durationMinutes: settings.durationMinutes,
      }
    : null;
}
export function duePause(plan, last, till) {
  if (!plan || new Date(plan.dueAt) > till) return null;
  const start = plan.phase === 'waiting';
  if (workStatus(last) !== (start ? 'working' : 'paused')) return null;
  return {
    stamp: {
      event: start ? 'pause' : 'resume',
      location: last.location,
      at: new Date(plan.dueAt).toISOString(),
      automatic: true,
    },
    plan: start
      ? {
          ...plan,
          phase: 'paused',
          dueAt: plusMinutes(plan.dueAt, plan.durationMinutes),
        }
      : null,
  };
}
export function workStatus(last) {
  return !last || last.event === 'leave'
    ? 'out'
    : last.event === 'pause'
      ? 'paused'
      : 'working';
}
export function workTransition(last, event, place) {
  const status = workStatus(last);
  if (
    status === 'out'
      ? event !== 'arrive'
      : status === 'paused'
        ? !['resume', 'leave'].includes(event)
        : !['pause', 'location', 'leave'].includes(event)
  )
    throw Error(
      'Dieser Stempelvorgang passt nicht zum aktuellen Arbeitsstatus.',
    );
  if (event === 'arrive' || event === 'location') {
    if (!Object.hasOwn(workPlaces, place))
      throw Error('Bitte Büro oder Außendienst auswählen.');
    if (event === 'location' && last.location === place)
      throw Error('Dieser Arbeitsort ist bereits aktiv.');
    return place;
  }
  return last.location;
}
