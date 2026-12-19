import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, importCSV, exportCSV, mergeReadings } from '../js/csv.js';

// Gekürzter Ausschnitt im Format der bisherigen App (Werte erfunden).
const LEGACY = `Date,Systolic (mmHg),Diastolic (mmHg),Pulse (BPM),Weight (kgs),PP (mmHg),MAP (mmHg),Notes,Tags,Site,Position,Source
2026-12-16 08:46,121,82,70,90.5,39,95.0,"Tags: Before Breakfast

Hinweise: Ort der Messung: Sitzend

Platz der Messung: Linker Arm

",Before Breakfast,Left Arm,Seated,APP
2022-02-26 19:14,118,79,72,91.0,39,92.0,"Hinweise: Hinweise

", ,,,APP
2022-02-25 19:14,abc,79,72,91.0,39,92.0,"", ,,,APP
`;

test('parseCSV versteht mehrzeilige Felder in Anführungszeichen', () => {
  const rows = parseCSV('a,b\n"x\ny",2\n');
  assert.deepEqual(rows, [['a', 'b'], ['x\ny', '2']]);
});

test('Import der bisherigen App', () => {
  const { readings, skipped, format } = importCSV(LEGACY);
  assert.equal(format, 'Bisherige App');
  assert.equal(readings.length, 2);
  assert.equal(skipped, 1);
  const [a, b] = readings;
  assert.equal(a.ts, '2026-12-16T08:46');
  assert.deepEqual([a.sys, a.dia, a.pulse, a.weight], [121, 82, 70, 90.5]);
  assert.deepEqual(a.tags, ['Vor dem Frühstück', 'Linker Arm', 'Sitzend']);
  assert.equal(a.note, '', 'Textbausteine werden entfernt');
  assert.deepEqual(b.tags, []);
  assert.equal(b.note, '');
});

test('Export und erneuter Import ergeben dieselben Werte', () => {
  const src = [{ ts: '2026-12-19T07:10', sys: 126, dia: 85, pulse: 66, weight: 90.2, n: 2, tags: ['Linker Arm', 'Sitzend'], symptoms: ['Kopfschmerz'], irregular: true, note: 'nach Kaffee, "stark"' }];
  const { readings, format } = importCSV(exportCSV(src));
  assert.equal(format, 'Blutdruck-App');
  assert.deepEqual(readings[0], src[0]);
});

test('Zusammenführen überspringt Doppelte', () => {
  const a = [{ ts: '2026-12-19T07:10', sys: 126, dia: 95 }];
  const b = [{ ts: '2026-12-19T07:10', sys: 126, dia: 95 }, { ts: '2026-12-18T07:10', sys: 120, dia: 90 }];
  const r = mergeReadings(a, b);
  assert.equal(r.added, 1);
  assert.equal(r.duplicates, 1);
  assert.equal(r.merged.length, 2);
});
