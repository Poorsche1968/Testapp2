const eventLabels = Object.freeze({
  take: 'Fahrzeugübernahme',
  return: 'Fahrzeugrückgabe',
  trip: 'Fahrt',
  damage: 'Schadensmeldung',
  'damage-repair': 'Schadensbehebung',
  maintenance: 'Wartung',
  'maintenance-plan': 'Wartungstermin',
  'maintenance-status': 'Wartungsstatus',
  'maintenance-update': 'Wartungseintrag',
  document: 'Dokument',
  inventory: 'Bestandsaufnahme',
  odometer: 'Kilometerstandkorrektur',
  'vehicle-master': 'Stammdatenänderung',
  'vehicle-state': 'Fahrzeugstatusänderung',
  'vehicle-document': 'Dokumentenänderung',
  'vehicle-odometer': 'Kilometerstandkorrektur',
});
const statusLabels = Object.freeze({
  planned: 'Geplant', soon: 'Bald fällig', due: 'Fällig', overdue: 'Überfällig',
  in_progress: 'In Bearbeitung', completed: 'Abgeschlossen', cancelled: 'Abgebrochen',
});
const dateTimeFormatter = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short',
});
const dateFormatter = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', dateStyle: 'medium',
});
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
});
const kmFormatter = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const isoDay = /^\d{4}-\d{2}-\d{2}$/;

export function historyEventLabel(type) {
  return eventLabels[type] || 'Sonstiges Ereignis';
}

export function formatDateOnly(value) {
  const text = String(value || '');
  if (isoDay.test(text)) return text.slice(8, 10) + '.' + text.slice(5, 7) + '.' + text.slice(0, 4);
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : dateFormatter.format(date);
}

export function historyDate(event) {
  if (!event || !event.at) return '—';
  const value = event.at;
  if (event.dateOnly || (typeof value === 'string' && isoDay.test(value))) return formatDateOnly(value);
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}

export function historyDay(event) {
  if (!event || !event.at) return '';
  const value = event.at;
  if ((event.dateOnly || typeof value === 'string') && isoDay.test(String(value))) return String(value).slice(0, 10);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(dayFormatter.formatToParts(date)
    .filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}

export function historyInRange(event, from, to) {
  const day = historyDay(event);
  return Boolean(day) && (!from || day >= from) && (!to || day <= to);
}

function dueText(value) {
  const parts = [];
  if (value && value.dueDate) parts.push('Fälligkeit: ' + formatDateOnly(value.dueDate));
  if (value && value.dueKm != null) parts.push('Fälligkeit bei ' + kmFormatter.format(value.dueKm) + ' km');
  return parts.join(' / ') || 'Keine Fälligkeit hinterlegt';
}

function maintenanceDescription(item, values) {
  const category = item.categoryLabel || item.category || 'Wartung';
  const description = values.description || item.description || '';
  return [category, description, dueText(values)].filter(Boolean).join(' · ');
}

export function maintenanceHistoryRows(items = [], audits = [], includeActor = false) {
  const bySubject = new Map();
  for (const audit of audits) {
    const key = String(audit.subject || '');
    if (!bySubject.has(key)) bySubject.set(key, []);
    bySubject.get(key).push(audit);
  }
  const events = [];
  for (const item of items) {
    const itemAudits = bySubject.get(String(item.id)) || [];
    if (!itemAudits.length && item.createdAt) {
      events.push({
        id: item.id, at: item.createdAt, type: 'maintenance-plan',
        actor: includeActor ? item.createdBy : undefined,
        description: 'Wartungstermin erfasst · ' + maintenanceDescription(item, item),
        link: 'maintenance:' + item.id,
      });
    }
    let hasCompletionEvent = false;
    for (const audit of itemAudits) {
      const oldValue = audit.oldValue;
      const newValue = audit.newValue || {};
      if (oldValue == null) {
        events.push({
          id: String(audit.id), at: audit.at, type: 'maintenance-plan',
          actor: includeActor ? audit.actor : undefined,
          description: 'Wartungstermin erfasst · ' + maintenanceDescription(item, newValue),
          link: 'maintenance:' + item.id,
        });
        continue;
      }
      const oldStatus = oldValue.status || '';
      const newStatus = newValue.status || '';
      const statusChanged = oldStatus !== newStatus;
      const scheduleChanged = oldValue.dueDate !== newValue.dueDate || oldValue.dueKm !== newValue.dueKm;
      let description = statusChanged
        ? 'Status geändert: ' + (statusLabels[oldStatus] || oldStatus || '—') + ' → ' + (statusLabels[newStatus] || newStatus || '—')
        : (scheduleChanged ? 'Fälligkeit aktualisiert' : 'Wartungseintrag aktualisiert');
      if (scheduleChanged) description += ' · Fälligkeit: ' + dueText(newValue);
      if (newStatus === 'completed' && oldStatus !== 'completed' && newValue.completedOn) {
        description += ' · Durchführung am ' + formatDateOnly(newValue.completedOn);
        if (newValue.completedKm != null) description += ' bei ' + kmFormatter.format(newValue.completedKm) + ' km';
      }
      events.push({
        id: String(audit.id), at: audit.at,
        type: statusChanged ? 'maintenance-status' : 'maintenance-update',
        actor: includeActor ? audit.actor : undefined,
        description: description, link: 'maintenance:' + item.id,
      });
      if (newStatus === 'completed' && oldStatus !== 'completed' && newValue.completedOn) {
        events.push({
          id: String(audit.id) + ':performed', at: newValue.completedOn, dateOnly: true,
          type: 'maintenance', actor: includeActor ? audit.actor : undefined,
          description: 'Wartung durchgeführt · ' + maintenanceDescription(item, newValue) +
            ' · Kilometerstand bei Durchführung: ' +
            (newValue.completedKm == null ? 'nicht hinterlegt' : kmFormatter.format(newValue.completedKm) + ' km'),
          link: 'maintenance:' + item.id,
        });
        hasCompletionEvent = true;
      }
    }
    if (!itemAudits.length && !hasCompletionEvent && item.status === 'completed' && item.completedOn) {
      events.push({
        id: item.id + ':performed', at: item.completedOn, dateOnly: true, type: 'maintenance',
        actor: includeActor ? item.updatedBy : undefined,
        description: 'Wartung durchgeführt · ' + maintenanceDescription(item, item) +
          ' · Kilometerstand bei Durchführung: ' +
          (item.completedKm == null ? 'nicht hinterlegt' : kmFormatter.format(item.completedKm) + ' km'),
        link: 'maintenance:' + item.id,
      });
    }
  }
  return events;
}

