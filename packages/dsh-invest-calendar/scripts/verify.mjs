import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import pkg from '../package.json' with { type: 'json' };
import * as host from '../lib/index.js';

assert.equal(host.name, pkg.name);
let client;
runInNewContext(await readFile('lib/client.js', 'utf8'), {
  window: { __ModuleLoader__: { load({ id, factory }) {
    assert.equal(id, pkg.name);
    client = factory(key => {
      assert.ok(['react', 'react/jsx-runtime', 'dsh-invest/client'].includes(key), key);
      return {};
    });
  } } },
});
assert.equal(client.name, pkg.name);
assert.equal(typeof client.CalendarView, 'function');
const pages = new Set();
let stop;
client.apply({
  inject(keys, run) {
    if (keys.includes('investHome')) return;
    stop = run({ get: () => ({ pages: { register({ kind }) {
      pages.add(kind);
      return () => pages.delete(kind);
    } } }) });
  },
});
assert.ok(pages.has('calendar'));
stop();
assert.equal(pages.size, 0);
