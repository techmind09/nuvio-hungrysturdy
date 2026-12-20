const test = require('node:test');
const assert = require('node:assert/strict');

test('configured catalogs are merged and routed with declared filters', async () => {
  const savedFetch = global.fetch;
  const savedUrl = process.env.STREMIO_CATALOG_MANIFEST_URL;
  process.env.STREMIO_CATALOG_MANIFEST_URL = 'https://apps.soluserv.es/stremio_catalog_plus/test/manifest.json';
  const requests = [];
  global.fetch = async url => {
    const path = new URL(url).pathname;
    requests.push(path);
    let data;
    if (path.endsWith('/manifest.json')) data = { catalogs: [
      { type: 'movie', id: 'popular', name: 'Popular', extra: [{ name: 'skip' }, { name: 'genre' }] },
      { type: 'other', id: 'ignored', name: 'Ignored' },
    ] };
    else if (path.includes('/catalog/')) data = { metas: [{ id: 'tt123', name: 'Example' }] };
    else if (path.includes('/meta/')) data = { meta: { id: 'tt123', name: 'Example' } };
    else return { ok: false };
    return { ok: true, json: async () => data };
  };
  try {
    const { combinedManifest, externalCatalog, externalMeta } = require('../external-catalog');
    const base = { catalogs: [{ type: 'movie', id: 'base' }], resources: ['catalog', { name: 'meta', idPrefixes: ['vega:'] }] };
    const merged = await combinedManifest(base);
    assert.equal(merged.catalogs.length, 2);
    assert.equal(merged.catalogs[1].id, 'scp_popular');
    assert.deepEqual(merged.resources[1].idPrefixes, ['vega:', 'tt']);
    assert.equal((await externalCatalog('movie', 'scp_popular', { skip: '20', genre: 'Sci-Fi', bad: 'x' })).metas.length, 1);
    assert.ok(requests.at(-1).endsWith('/catalog/movie/popular/skip=20&genre=Sci-Fi.json'));
    assert.deepEqual(await externalCatalog('series', 'scp_popular'), { metas: [] });
    assert.equal((await externalMeta('movie', 'tt123')).meta.id, 'tt123');
    assert.equal(await externalMeta('movie', '../invalid'), null);
  } finally {
    global.fetch = savedFetch;
    if (savedUrl === undefined) delete process.env.STREMIO_CATALOG_MANIFEST_URL;
    else process.env.STREMIO_CATALOG_MANIFEST_URL = savedUrl;
  }
});
