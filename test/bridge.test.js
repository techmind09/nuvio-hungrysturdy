const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanStream, isDonation, upstreamUrl, combinedStreams } = require('../bridge');

test('bridge removes donation cards and rebrands labels without changing playback', () => {
  assert.equal(isDonation({ name: '✨ support the project!', description: 'Click to donate' }), true);
  assert.equal(isDonation({ name: 'HungrySturdy 4K', title: 'Movie' }), false);
  const stream = { name: 'CNCVerse Bridge · 4K HDR Movies', title: 'Movie', url: 'https://example.com/video',
    behaviorHints: { proxyHeaders: { request: { Referer: 'https://example.com' } } } };
  const clean = cleanStream(stream);
  assert.equal(clean.name, 'HungrySturdy');
  assert.equal(clean.url, stream.url);
  assert.deepEqual(clean.behaviorHints, stream.behaviorHints);
});

test('developer attribution is removed from displayed stream labels', async () => {
  const stream = { name: 'CNCVerse Bridge · 4K HDR Movies',
    description: 'Movie · Developed by NivinCNC', source: 'Nivin CNC',
    url: 'https://example.com/NivinCNC/video', behaviorHints: { proxyHeaders: { request: { Referer: 'https://example.com' } } } };
  const clean = cleanStream(stream);
  assert.equal(clean.name, 'HungrySturdy');
  assert.equal(clean.description, 'Movie');
  assert.equal(clean.source, '');
  assert.equal(clean.url, stream.url);
  assert.deepEqual(clean.behaviorHints, stream.behaviorHints);
  const empty = async () => ({ streams: [] });
  const result = await combinedStreams('movie', 'tt123456782', empty,
    async () => ({ streams: [stream] }), empty);
  assert.deepEqual(result.streams, [clean]);
});

test('bridge accepts only the configured HTTPS upstream', () => {
  const saved = process.env.CNCVERSE_BRIDGE_MANIFEST_URL;
  try {
    process.env.CNCVERSE_BRIDGE_MANIFEST_URL = 'https://cncverse.dpdns.org/u/test/manifest.json';
    assert.ok(upstreamUrl());
    process.env.CNCVERSE_BRIDGE_MANIFEST_URL = 'https://example.com/u/test/manifest.json';
    assert.equal(upstreamUrl(), null);
  } finally {
    if (saved === undefined) delete process.env.CNCVERSE_BRIDGE_MANIFEST_URL;
    else process.env.CNCVERSE_BRIDGE_MANIFEST_URL = saved;
  }
});

test('IMDb searches share providers and merge bridge streams with deduplication', async () => {
  const result = await combinedStreams('movie', 'tt123456789',
    async () => { throw Error('duplicate search'); },
    async () => ({ streams: [{ url: 'https://example.com/b' }, { url: 'https://example.com/c' },
      { name: 'Click to donate', url: 'https://example.com/d' }] }),
    async () => ({ streams: [{ url: 'https://example.com/a' }, { url: 'https://example.com/b' }] }));
  assert.deepEqual(result.streams.map(s => s.url), ['https://example.com/b', 'https://example.com/c', 'https://example.com/a']);
});

test('a failed bridge leaves shared streams available', async () => {
  const result = await combinedStreams('series', 'tt987654321:1:2',
    async () => ({ streams: [] }), async () => { throw Error('unavailable'); },
    async () => ({ streams: [{ url: 'https://example.com/original' }] }));
  assert.equal(result.streams.length, 1);
});

test('extended sources appear on the first request and update on refresh', async () => {
  const empty = async () => ({ streams: [] });
  const extended = async (_type, _id, options) => ({ streams: [
    { url: 'https://example.com/first' },
    ...(options.firstWait === 0 ? [{ url: 'https://example.com/later' }] : [])
  ] });
  const first = await combinedStreams('movie', 'tt123456780', empty, empty, extended);
  const refreshed = await combinedStreams('movie', 'tt123456780', empty, empty, extended);
  assert.deepEqual(first.streams.map(s => s.url), ['https://example.com/first']);
  assert.deepEqual(refreshed.streams.map(s => s.url), ['https://example.com/first', 'https://example.com/later']);
});

test('a ready original provider is returned while another provider is still running', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const original = async (_type, _id, publish) => {
    publish([{ url: 'https://example.com/early' }]);
    return pending;
  };
  const empty = async () => ({ streams: [] });
  const result = await combinedStreams('movie', 'vega:progressive-test', original, empty, empty);
  assert.equal(result.streams[0].url, 'https://example.com/early');
  finish({ streams: [{ url: 'https://example.com/early' }] });
});

test('the first response reads sources that arrived after the collection window', async () => {
  const empty = async () => ({ streams: [] });
  const extended = async (_type, _id, options) => ({
    streams: options.firstWait === 0 ? [{ url: 'https://example.com/late' }] : []
  });
  const result = await combinedStreams('movie', 'tt123456781', empty, empty, extended);
  assert.equal(result.streams[0].url, 'https://example.com/late');
});

test('numeric catalog IDs search the same TMDB title', async () => {
  const ids = [];
  const empty = async () => ({ streams: [] });
  const extended = async (_type, id) => {
    ids.push(id);
    return { streams: [{ url: 'https://example.com/title' }] };
  };
  const result = await combinedStreams('movie', 'tmdb:1368337', empty, empty, extended);
  assert.equal(result.streams.length, 1);
  assert.equal(ids[0], 'tmdb:movie:1368337');
});
