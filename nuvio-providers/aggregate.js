const { providers } = require('./config');
const { resolve, canonicalIdentity } = require('./resolver');

// Collect available sources within the response budget while remaining searches warm the cache.
function createAggregate({ search = resolve, entries = providers, firstWait = 14000,
  grace = 1600, collectWait = 18000, concurrency = 12, eclipsiaConcurrency = 8,
  providerWait = 12000, slowProviderWait = 45000, eclipsiaWait = 180000, searchWindow = 210000,
  ttl = 90000, emptyTtl = 2000, globalConcurrency = process.env.RENDER ? 8 : 48,
  canonicalize = canonicalIdentity } = {}) {
  const cache = new Map();
  const aliases = new Map();
  const queue = [];
  let running = 0;
  const active = { regular: 0, eclipsia: 0 };
  const capacity = Math.max(1, globalConcurrency);
  const laneLimits = { regular: Math.max(1, Math.ceil(capacity * 0.75)),
    eclipsia: Math.max(1, Math.floor(capacity * 0.25)) };
  function pump() {
    while (running < capacity && queue.length) {
      const index = queue.findIndex(item => active[item.lane] < laneLimits[item.lane]);
      if (index < 0) break;
      const [item] = queue.splice(index, 1);
      if (Date.now() >= item.deadline) { item.resolve([]); continue; }
      running++; active[item.lane]++;
      let timer;
      Promise.race([
        Promise.resolve().then(item.task).catch(() => []),
        new Promise(done => { timer = setTimeout(() => done([]), item.wait); })
      ]).then(item.resolve).finally(() => {
        clearTimeout(timer); running--; active[item.lane]--; pump();
      });
    }
  }
  function schedule(task, wait, deadline, lane) {
    if (queue.length >= 1000) return Promise.resolve([]);
    return new Promise(done => { queue.push({ task, wait, deadline, lane, resolve: done }); pump(); });
  }
  const priority = ['hdhub4u', 'sflix', 'vegamovies', 'rogmovies', 'play4u', 'kmmovies', 'india4movies', 'prmovies', 'eclkarnis', 'eclfyron', 'eclesvyl'];
  const ordered = [...entries].sort(([a], [b]) => {
    const rank = id => { const i = priority.indexOf(id); return i < 0 ? priority.length : i; };
    return rank(a) - rank(b);
  });
  function snapshot(job) {
    const seen = new Set();
    return job.results.flat().filter(s => {
      if (!s || !s.url || seen.has(s.url)) return false;
      seen.add(s.url); return true;
    });
  }
  function start(identity) {
    let notify;
    const first = new Promise(done => { notify = done; });
    const job = { results: [], first, finished: false, until: Infinity };
    let found = false;
    const searchUntil = Date.now() + searchWindow;
    const indexed = ordered.map((entry, index) => ({ entry, index }));
    const slowSources = new Set(['hdhub4u', 'sflix', 'rogmovies', 'india4movies', 'prmovies']);
    function runLane(items, limit, wait) {
      let next = 0;
      async function worker() {
        while (next < items.length && Date.now() < searchUntil) {
          const { entry, index } = items[next++];
          try {
            const streams = await schedule(() => search(entry[0], identity),
              slowSources.has(entry[0]) ? slowProviderWait : wait, searchUntil,
              entry[0].startsWith('ecl') ? 'eclipsia' : 'regular');
            if (Array.isArray(streams) && streams.length) {
              job.results[index] = streams;
              if (!found) { found = true; notify(); }
            }
          } catch {}
        }
      }
      return Array.from({ length: Math.min(limit, items.length) }, worker);
    }
    const eclipsia = indexed.filter(x => x.entry[0].startsWith('ecl'));
    const regular = indexed.filter(x => !x.entry[0].startsWith('ecl'));
    job.done = Promise.all([
      ...runLane(regular, concurrency, providerWait),
      ...runLane(eclipsia, eclipsiaConcurrency, eclipsiaWait)
    ]).then(() => {
      job.finished = true;
      job.until = Date.now() + (found ? ttl : emptyTtl);
      notify();
    });
    return job;
  }
  return async function allStreams(identity, options = {}) {
    const requestKey = JSON.stringify(identity);
    let key = aliases.get(requestKey) || requestKey;
    let job = cache.get(key);
    let started = false;
    if (!job || job.until <= Date.now()) {
      if (/^tt[0-9]+$/.test(identity.id)) {
        let timer;
        try {
          identity = await Promise.race([
            canonicalize(identity),
            new Promise(done => { timer = setTimeout(() => done(identity), 2500); })
          ]);
        } finally { clearTimeout(timer); }
      }
      key = JSON.stringify(identity);
      job = cache.get(key);
      if (!job || job.until <= Date.now()) {
        if (cache.size >= 80) cache.delete(cache.keys().next().value);
        job = start(identity);
        cache.set(key, job);
        started = true;
      }
      // Keep the original ID attached to this search even if a later metadata
      // lookup would resolve it to a different canonical key.
      if (aliases.size >= 160) aliases.delete(aliases.keys().next().value);
      aliases.set(requestKey, key);
    }
    if (job.finished) return snapshot(job);
    let timer;
    // Give the initial request time to collect results from every fast source.
    // The remaining searches continue in the shared cache after this deadline.
    const responseCollectWait = options.collectWait ?? collectWait;
    const responseFirstWait = options.firstWait ?? firstWait;
    const responseGrace = options.grace ?? grace;
    if (started && responseCollectWait > 0) {
      try {
        await Promise.race([job.done, new Promise(done => { timer = setTimeout(done, responseCollectWait); })]);
      } finally { clearTimeout(timer); }
      return snapshot(job);
    }
    if (!snapshot(job).length && responseFirstWait > 0) {
      try {
        await Promise.race([job.first, new Promise(done => { timer = setTimeout(done, responseFirstWait); })]);
      } finally { clearTimeout(timer); }
    }
    if (!job.finished && snapshot(job).length && responseGrace > 0) {
      await new Promise(done => setTimeout(done, responseGrace));
    }
    return snapshot(job);
  };
}
const allStreams = createAggregate();
module.exports = { allStreams, createAggregate };
