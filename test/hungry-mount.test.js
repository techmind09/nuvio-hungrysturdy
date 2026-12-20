const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const handler = require('../api');

test('HungrySturdy routes coexist with the catalog service', async () => {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const health = await fetch(base + '/hungrysturdy/health').then(r => r.json());
    assert.equal(health.ok, true);
    assert.ok(health.providers.includes('sflix'));
    const invalid = await fetch(base + '/hungrysturdy/aggregate/movie/invalid.json');
    assert.equal(invalid.status, 400);
    const addon = await fetch(base + '/hungrysturdy/stremio/manifest.json').then(r => r.json());
    assert.equal(addon.name, 'HungrySturdy Streams');
    const main = await fetch(base + '/manifest.json').then(r => r.json());
    assert.ok(Array.isArray(main.catalogs));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
