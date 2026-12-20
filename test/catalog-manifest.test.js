const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const handler = require('../api');
const { manifest } = require('../manifest');

test('only HungrySturdy catalogs are served and removed catalog URLs are retired', async () => {
  const saved = process.env.STREMIO_CATALOG_MANIFEST_URL;
  process.env.STREMIO_CATALOG_MANIFEST_URL = 'https://apps.soluserv.es/stremio_catalog_plus/test/manifest.json';
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const live = await fetch(base + '/manifest.json').then(r => r.json());
    assert.deepEqual(live.catalogs, manifest.catalogs);
    assert.equal(live.catalogs.some(c => c.id.startsWith('scp_')), false);
    assert.equal((await fetch(base + '/catalog/movie/scp_global_movie_popular_global_cv24.json')).status, 404);
    const health = await fetch(base + '/health').then(r => r.json());
    assert.equal(health.catalogs, manifest.catalogs.length);
  } finally {
    if (saved === undefined) delete process.env.STREMIO_CATALOG_MANIFEST_URL;
    else process.env.STREMIO_CATALOG_MANIFEST_URL = saved;
    await new Promise(resolve => server.close(resolve));
  }
});
