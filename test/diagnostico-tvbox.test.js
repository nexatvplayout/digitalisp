// O diagnóstico remoto da TV box (15/12): o sinal de vida traz há quanto tempo o aparelho está ligado e a última queda do app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanHeartbeat } from '../server/telas-core.js';
import { TELAS_ADDED_COLS } from '../server/db/schema-telas.js';

test('o sinal de vida aceita bootSec e a última queda, e ignora lixo', () => {
  const hb = cleanHeartbeat({ bootSec: 3600.4, lastCrash: 'OutOfMemoryError: x | A.kt:10', lastCrashAt: 1797381402912 });
  assert.equal(hb.bootSec, 3600);
  assert.match(hb.lastCrash, /OutOfMemoryError/);
  assert.equal(hb.lastCrashAt, 1797381402912);
  const vazio = cleanHeartbeat({ bootSec: -1, lastCrash: null, lastCrashAt: 'x' });
  assert.deepEqual([vazio.bootSec, vazio.lastCrash, vazio.lastCrashAt], [null, null, null]);
});

test('as colunas novas são aditivas e o app manda os campos', () => {
  const cols = TELAS_ADDED_COLS.filter(([t]) => t === 'telas_devices').map(([, c]) => c);
  for (const c of ['boot_sec', 'last_crash', 'last_crash_at']) assert.ok(cols.includes(c), c);
  const eng = fs.readFileSync('android/app/src/main/java/br/com/digitalisp/telas/Engine.kt', 'utf8');
  assert.match(eng, /put\("bootSec"/);
  assert.match(eng, /put\("lastCrash", it\)/);
});
