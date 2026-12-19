import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sealWithPassword, openWithPassword } from '../js/crypto.js';

test('Backup lässt sich nur mit dem richtigen Passwort öffnen', async () => {
  const data = { readings: [{ sys: 120, dia: 80 }] };
  const sealed = await sealWithPassword('richtig-123', data, { app: 'mein-blutdruck' });
  assert.equal(sealed.app, 'mein-blutdruck');
  assert.ok(!JSON.stringify(sealed).includes('"sys"'), 'kein Klartext in der Datei');
  assert.deepEqual(await openWithPassword('richtig-123', sealed), data);
  await assert.rejects(openWithPassword('falsch-123', sealed));
});
