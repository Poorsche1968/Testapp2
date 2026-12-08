import assert from 'node:assert/strict';
import test from 'node:test';
import { elapsedDisplay, paginateTrips, stockDisplay } from '../public/desktop.js';

test('Fahrten werden über alle geladenen Treffer sortiert und blättern ohne Datenänderung', () => {
  const trips = Array.from({ length: 56 }, (_, index) => ({
    vehicleName: 'Bus ' + (index + 1),
    driverName: 'Beispiel',
    start: new Date(Date.UTC(2026, 0, 1, index)).toISOString(),
    end: null,
  }));
  const first = paginateTrips(trips, 'newest', 0);
  assert.equal(first.pages, 3);
  assert.equal(first.displayed[0].vehicleName, 'Bus 56');
  const final = paginateTrips(trips, 'vehicle', 9);
  assert.equal(final.page, 2);
  assert.equal(final.offset, 50);
  assert.equal(final.displayed[0].vehicleName, 'Bus 51');
  assert.equal(final.displayed.length, 6);
  assert.equal(trips[0].vehicleName, 'Bus 1');
  assert.deepEqual(paginateTrips([], 'newest', 0).displayed, []);
});

test('Bestand unterscheidet nicht erfasst, kein Soll, Fehlbestand, null Soll und Überbestand', () => {
  assert.equal(stockDisplay({ qty: null, target: 5 }).ratio, null);
  assert.equal(stockDisplay({ qty: 0, target: null }).label, 'Kein festgelegtes Soll');
  assert.deepEqual(stockDisplay({ qty: 2, target: 5 }), { label: 'Fehlbestand', tone: 'alert', ratio: 40 });
  assert.equal(stockDisplay({ qty: 0, target: 0 }).label, 'Soll erreicht');
  assert.equal(stockDisplay({ qty: 8, target: 5 }).ratio, 100);
  assert.equal(stockDisplay({ qty: 8, target: 5 }).label, 'Über Soll');
});

test('Dashboard-Uhr basiert auf dem gespeicherten Arbeitsbeginn und kann mehr als 24 Stunden darstellen', () => {
  const start = '2026-11-27T06:00:00Z';
  assert.equal(elapsedDisplay(start, Date.parse('2026-11-28T08:05:07Z')), '26:05:07');
  assert.equal(elapsedDisplay(start, Date.parse('2026-11-27T05:59:59Z')), '00:00:00');
});
