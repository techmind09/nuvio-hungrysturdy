const test = require('node:test');
const assert = require('node:assert/strict');
const { createAggregate } = require('../aggregate');

test('returns early results while slow providers continue and shares searches', async () => {
  let release;
  const slow = new Promise(done => { release = done; });
  const calls = [];
  const aggregate = createAggregate({
    entries: [['slow'], ['sflix'], ['other']], concurrency: 2, firstWait: 100, grace: 1, collectWait: 0,
    search: async id => {
      calls.push(id);
      if (id === 'slow') await slow;
      return [{ url: 'https://example.org/' + id }];
    }
  });
  const identity = { type: 'movie', id: '123' };
  const first = await aggregate(identity);
  assert.ok(first.some(s => s.url.endsWith('/sflix')));
  const second = await aggregate(identity);
  assert.ok(second.length >= first.length);
  assert.equal(calls.filter(x => x === 'sflix').length, 1);
  release();
});

test('empty searches time out and duplicate URLs are removed', async () => {
  const aggregate = createAggregate({
    entries: [['a'], ['b']], firstWait: 20, grace: 1, collectWait: 0,
    search: async () => [{ url: 'https://example.org/shared' }]
  });
  assert.equal((await aggregate({ id: '1' })).length, 1);
  const hanging = createAggregate({
    entries: [['a']], firstWait: 5, collectWait: 0, search: () => new Promise(() => {})
  });
  assert.deepEqual(await hanging({ id: '2' }), []);
});

test('a hanging provider does not prevent later providers from being searched', async () => {
  const aggregate = createAggregate({
    entries: [['hang'], ['available']], concurrency: 1, providerWait: 10,
    firstWait: 100, grace: 1, collectWait: 0,
    search: id => id === 'hang' ? new Promise(() => {}) : Promise.resolve([{ url: 'https://example.org/available' }])
  });
  assert.equal((await aggregate({ id: '3' }))[0].url, 'https://example.org/available');
});

test('the initial response collects later sources within the time budget', async () => {
  const aggregate = createAggregate({
    entries: [['fast'], ['later']], collectWait: 100,
    search: async id => {
      if (id === 'later') await new Promise(done => setTimeout(done, 15));
      return [{ url: 'https://example.org/' + id }];
    }
  });
  assert.equal((await aggregate({ id: '4' })).length, 2);
});

test('queued sources can finish after the regular provider deadline', async () => {
  const aggregate = createAggregate({
    entries: [['regular'], ['eclslow']], providerWait: 5, eclipsiaWait: 100, collectWait: 150,
    search: async id => {
      if (id === 'eclslow') await new Promise(done => setTimeout(done, 20));
      return [{ url: 'https://example.org/' + id }];
    }
  });
  assert.equal((await aggregate({ id: '5' })).length, 2);
});

test('slow Eclipsia searches leave capacity for regular sources', async () => {
  let release;
  const pending = new Promise(done => { release = done; });
  const aggregate = createAggregate({
    entries: [['ecl1'], ['ecl2'], ['regular']], globalConcurrency: 2,
    collectWait: 30, search: id => id.startsWith('ecl') ? pending :
      Promise.resolve([{ url: 'https://example.org/regular' }])
  });
  const result = await aggregate({ id: 'lane-test' });
  assert.equal(result[0].url, 'https://example.org/regular');
  release([]);
});

test('a refresh keeps the same search when metadata becomes available later', async () => {
  let lookups = 0, searches = 0;
  const aggregate = createAggregate({
    entries: [['regular']], collectWait: 50, grace: 0,
    canonicalize: async identity => ++lookups === 1 ? identity : { ...identity, id: 'tmdb:movie:123' },
    search: async () => { searches++; return [{ url: 'https://example.org/video' }]; }
  });
  const identity = { type: 'movie', id: 'tt1234567' };
  assert.equal((await aggregate(identity)).length, 1);
  assert.equal((await aggregate(identity)).length, 1);
  assert.equal(lookups, 1);
  assert.equal(searches, 1);
});
