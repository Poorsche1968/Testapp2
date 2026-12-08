import test from 'node:test';
import assert from 'node:assert/strict';
import { wizardDestination, wizardProblem } from '../public/wizard.js';

const fakeStep = (fields = [], photos = []) => ({
  querySelectorAll(selector) { return selector === '[data-photo]' ? photos : fields; },
});
const inputField = (value, valid, options = {}) => ({
  value, validity: { valid }, type: 'number', ...options,
});

test('Weiter folgt der aktuellen Konfiguration und prüft neue Abhängigkeiten nach dem Bearbeiten', () => {
  assert.equal(wizardDestination(['km', 'time'], 'km', false, new Set()), 'time');
  assert.equal(wizardDestination(['km', 'time'], 'time', false, new Set()), 'review');
  const visited = new Set(['km', 'damage', 'time']);
  assert.equal(wizardDestination(['km', 'damage', 'place', 'time'], 'damage', true, visited), 'place');
  assert.equal(wizardDestination(['km', 'damage', 'time'], 'damage', true, visited), 'review');
  const large = Array.from({ length: 120 }, (_, index) => 'Material:' + index);
  assert.equal(wizardDestination(large, large[50], false, new Set()), large[51]);
});

test('Wizard akzeptiert null als Menge und übernimmt vorhandene HTML-Validierung', () => {
  assert.equal(wizardProblem(fakeStep([inputField('0', true, { required: true })])), null);
  assert.equal(wizardProblem(fakeStep([inputField('', true)])), null);
  for (const value of ['', '-1', '1.5', '10000000']) {
    const field = inputField(value, false, { required: true });
    assert.equal(wizardProblem(fakeStep([field]))[1], field);
  }
  assert.equal(wizardProblem(fakeStep([inputField('1.5', true)])), null);
  const space = inputField(' ', true, { type: 'text', required: true });
  assert.equal(wizardProblem(fakeStep([space]))[1], space);
  assert.equal(wizardProblem(fakeStep([inputField('', false, { disabled: true })])), null);
});

test('Pflichtfoto und unvollständiger Upload blockieren, freiwilliges Foto kann leer bleiben', () => {
  const field = {};
  const photo = { dataset: { photo: 'Außen', required: 'true' }, querySelector: () => field };
  assert.equal(wizardProblem(fakeStep([], [photo]))[1], field);
  photo.url = '/api/files/example';
  assert.equal(wizardProblem(fakeStep([], [photo])), null);
  photo.uploading = true;
  assert.equal(wizardProblem(fakeStep([], [photo]))[1], field);
  photo.uploading = false;
  delete photo.url;
  photo.dataset.required = 'false';
  assert.equal(wizardProblem(fakeStep([], [photo])), null);
});
