import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../app/${p}`, import.meta.url), 'utf8');

test('every lib import in app.js carries the same ?v= as app.js in index.html', () => {
  const v = /app\.js\?v=(\d+)/.exec(read('index.html'))[1];
  const imports = [...read('app.js').matchAll(/from '\.\/lib\/[\w.-]+\.js(\?v=(\d+))?'/g)];
  assert.ok(imports.length >= 5);
  for (const m of imports) assert.equal(m[2], v, m[0]);
});
