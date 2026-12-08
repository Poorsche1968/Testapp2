export const materialStockStatusLabels = Object.freeze({
  complete: 'Vollständig vorhanden',
  partial: 'Teilweise vorhanden',
  missing: 'Vollständig fehlend',
  over: 'Über Soll',
  unrecorded: 'Nicht erfasst',
  noTarget: 'Soll nicht festgelegt',
});

export function materialStockStatusKey({ qty, target } = {}) {
  if (qty == null) return 'unrecorded';
  if (target == null) return 'noTarget';
  const actual = Number(qty);
  const required = Number(target);
  if (!Number.isFinite(actual) || !Number.isFinite(required) || actual < 0 || required < 0) return 'unrecorded';
  if (actual > required) return 'over';
  if (actual === required) return 'complete';
  if (actual === 0) return 'missing';
  return 'partial';
}

export function materialStockStatus(item) {
  return materialStockStatusLabels[materialStockStatusKey(item)];
}

export function materialStockStatusTone(item) {
  const status = materialStockStatusKey(item);
  if (status === 'complete' || status === 'over') return 'good';
  if (status === 'partial' || status === 'missing') return 'alert';
  return 'muted';
}

export function summarizeMaterialStock(items = []) {
  const summary = {
    positions: items.length,
    complete: 0,
    partial: 0,
    missing: 0,
    over: 0,
    unrecorded: 0,
    noTarget: 0,
    confirmedShortages: 0,
    vehicleCount: 0,
  };
  const vehicles = new Set();
  for (const item of items) {
    const status = materialStockStatusKey(item);
    summary[status] += 1;
    if (item.qty != null && item.target != null && Number(item.qty) < Number(item.target)) {
      summary.confirmedShortages += 1;
    }
    const vehicle = item.vehicle ?? item.vehicleId ?? item.vehicleName;
    if (vehicle != null) vehicles.add(String(vehicle));
  }
  summary.vehicleCount = vehicles.size;
  return summary;
}
