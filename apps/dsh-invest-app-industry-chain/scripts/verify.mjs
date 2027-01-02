import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CLIENT_BANNER, CLIENT_FOOTER, pkg } from './build-config.mjs';
const client = await readFile('lib/client.js', 'utf8');
assert(client.startsWith(CLIENT_BANNER) && client.includes(CLIENT_FOOTER.trim()));
assert(!client.includes('dsh-invest.windows'));
assert(!/https?:\/\/[^"'\s]+\.(js|css)/.test(client));
const host = await import('../lib/index.js');
assert.equal(host.name, pkg.name);
const scenes = new Set(),
  actions = new Set(),
  bindings = new Set();
const register = (set) => (value) => {
  const id = value.id ?? value.scene ?? value.name;
  set.add(id);
  return () => set.delete(id);
};
const datasets = new Set();
const invest = {
  provideDataset: register(datasets),
  provideScene: register(scenes),
  provideSceneBinding: register(bindings),
};
const stops = [];
const services = {
  invest,
  investMarket: { catalog: () => undefined },
  investReads: {
    dataset: () => assert.fail('注册阶段不应取数'),
    detail: () => assert.fail('注册阶段不应取详情'),
  },
  investActions: { register: register(actions) },
};
host.apply({
  inject(deps, cb) {
    const off = cb({ get: (key) => {
      assert(deps.includes(key));
      return services[key];
    } });
    if (off) stops.push(off);
  },
});
assert.equal(scenes.size, 10);
assert.deepEqual(datasets, new Set(['industry:instruments', 'industry:constituents', 'industry:evidence']));
assert.deepEqual(bindings, scenes);
for (const id of scenes) assert(client.includes(id));
assert(actions.has('chain.focus') && client.includes('chain:focus'));
for (const stop of stops) stop();
assert.equal(datasets.size + scenes.size + actions.size + bindings.size, 0);
