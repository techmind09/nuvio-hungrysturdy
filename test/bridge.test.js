const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanStream, isDonation, upstreamUrl } = require('../bridge');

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
