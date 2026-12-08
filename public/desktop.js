const germanOrder = new Intl.Collator('de', { numeric: true });
const tripLength = (trip) => trip.end ? Date.parse(trip.end) - Date.parse(trip.start) : -1;
const tripComparators = {
  newest: (a, b) => Date.parse(b.start) - Date.parse(a.start),
  oldest: (a, b) => Date.parse(a.start) - Date.parse(b.start),
  vehicle: (a, b) => germanOrder.compare(a.vehicleName, b.vehicleName),
  driver: (a, b) => germanOrder.compare(a.driverName, b.driverName),
  duration: (a, b) => tripLength(b) - tripLength(a),
};

export function paginateTrips(matching, sort, index, size = 25) {
  const pages = Math.ceil(matching.length / size);
  const page = Math.max(0, Math.min(index, pages - 1));
  const offset = size * page;
  const sorted = matching.toSorted(tripComparators[sort] || tripComparators.newest);
  return { page, pages, offset, displayed: sorted.slice(offset, offset + size) };
}

export function stockDisplay({ qty, target }) {
  if (qty == null) return { label: 'Nicht erfasst', tone: '', ratio: null };
  if (target == null) return { label: 'Kein festgelegtes Soll', tone: '', ratio: null };
  if (qty < target)
    return { label: 'Fehlbestand', tone: 'alert', ratio: Math.max(0, qty / target * 100) };
  return { label: qty > target ? 'Über Soll' : 'Soll erreicht', tone: 'good', ratio: 100 };
}

export function elapsedDisplay(start, now) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':');
}
