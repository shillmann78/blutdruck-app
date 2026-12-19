import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, reason, sevenDay, assessmentText, seriesMean, validate, shareInTarget, partOfDay, meanArterialPressure } from '../js/bp.js';

test('Einstufung prüft Ober- und Unterwert getrennt', () => {
  assert.equal(classify(118, 76).key, 'elevated');
  assert.equal(classify(115, 68).key, 'normal');
  assert.equal(classify(127, 95).key, 'high', 'erhöhter Unterwert allein reicht');
  assert.equal(classify(138, 80).key, 'high');
  assert.equal(classify(182, 95).key, 'crisis');
  assert.equal(classify(140, 112).key, 'crisis');
  assert.equal(classify(88, 58).key, 'low');
  assert.equal(classify(130, 58).key, 'elevated', 'niedriger Unterwert bei normalem Oberwert ist nicht „niedrig“');
});

test('Begründung nennt den auffälligen Wert', () => {
  assert.equal(reason(127, 95), 'Unterwert ab 85');
  assert.equal(reason(140, 90), 'Oberwert ab 135 und Unterwert ab 85');
  assert.match(reason(185, 100), /112/);
});

test('Messserie bildet den Mittelwert und ignoriert leere Messungen', () => {
  assert.deepEqual(seriesMean([{ sys: 131, dia: 96, pulse: 66 }, { sys: 127, dia: 93, pulse: 64 }]), { sys: 129, dia: 95, pulse: 65, n: 2 });
  assert.deepEqual(seriesMean([{ sys: 120, dia: 80, pulse: 0 }, { sys: 0, dia: 0, pulse: 0 }]), { sys: 120, dia: 80, pulse: null, n: 1 });
  assert.equal(seriesMean([{ sys: 0, dia: 0 }]), null);
});

test('Plausibilitätsprüfung', () => {
  assert.equal(validate(120, 80, 70).length, 0);
  assert.ok(validate(80, 90, 70).length > 0);
  assert.ok(validate(400, 80).length > 0);
});

test('7-Tage-Auswertung verwirft ab 4 Messtagen den ersten Tag', () => {
  const now = new Date(2026, 11, 19, 20, 0);
  const r = (d, h, sys, dia) => ({ ts: `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`, sys, dia });
  const list = [r(13, 7, 160, 100), r(14, 7, 120, 80), r(15, 7, 122, 82), r(16, 20, 124, 84), r(5, 7, 200, 120)];
  const w = sevenDay(list, now);
  assert.equal(w.days, 4);
  assert.equal(w.droppedFirstDay, true);
  assert.deepEqual([w.all.sys, w.all.dia, w.all.n], [122, 82, 3]);
  assert.equal(w.am.n, 2);
  assert.equal(w.pm.n, 1);
});

test('Einschätzungstext erkennt erhöhten Unterwert', () => {
  assert.match(assessmentText({ sys: 126, dia: 94 }, { sys: 135, dia: 85 }), /Unterwert/);
  assert.match(assessmentText(null), /noch keine/);
});

test('Hilfswerte', () => {
  assert.equal(shareInTarget([{ sys: 120, dia: 80 }, { sys: 130, dia: 90 }], { sys: 135, dia: 85 }), 50);
  assert.equal(partOfDay('2026-12-19T07:10'), 'am');
  assert.equal(partOfDay('2026-12-19T21:40'), 'pm');
  assert.equal(meanArterialPressure(120, 90), 100);
});

test('Ausführliche Einschätzung mit Ampel, Typ und Grad', async () => {
  const { diagnosis, distribution } = await import('../js/bp.js');
  assert.equal(diagnosis(127, 95).title, 'Isolierte diastolische Hypertonie Grad 1');
  assert.equal(diagnosis(127, 95).ampel, 'red');
  assert.equal(diagnosis(150, 80).title, 'Isolierte systolische Hypertonie Grad 1');
  assert.equal(diagnosis(162, 92).title, 'Hypertonie Grad 2');
  assert.equal(diagnosis(130, 101).title, 'Isolierte diastolische Hypertonie Grad 2');
  assert.equal(diagnosis(185, 80).grade, 3);
  assert.equal(diagnosis(125, 75).ampel, 'yellow');
  assert.equal(diagnosis(115, 65).ampel, 'green');
  assert.equal(diagnosis(88, 55).ampel, 'blue');
  const d = distribution([{ sys: 115, dia: 65 }, { sys: 125, dia: 75 }, { sys: 127, dia: 95 }, { sys: 130, dia: 90 }]);
  assert.deepEqual([d.green, d.yellow, d.red, d.blue], [25, 25, 50, 0]);
});
