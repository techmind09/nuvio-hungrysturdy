const BRAND = /CNCVerse\s*Bridge(?:\s*[·•-]\s*4K HDR Movies)?/gi;
const searches = new Map();

function upstreamUrl() {
  try {
    const url = new URL(process.env.CNCVERSE_BRIDGE_MANIFEST_URL);
    return url.protocol === 'https:' && url.hostname === 'cncverse.dpdns.org' && !url.port &&
      !url.username && !url.password && /^\/u\/[a-zA-Z0-9_-]+\/manifest\.json$/.test(url.pathname) ? url : null;
  } catch { return null; }
}

function cleanText(value) {
  if (typeof value !== 'string' || /^https?:\/\//i.test(value)) return value;
  return value.replace(BRAND, 'HungrySturdy')
    .replace(/(?:[·•—–-]\s*)?(?:(?:developed|created|maintained)\s+by\s+|by\s+)?@?Nivin[\s_-]*CNC\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ').trim();
}

function isDonation(stream) {
  return /support the project|click to donate|donation goal|donate to (?:the )?project/i
    .test([stream.name, stream.title, stream.description].filter(Boolean).join('\n'));
}

function cleanStream(stream) {
  const copy = { ...stream };
  for (const key of ['name', 'title', 'description', 'source']) if (key in copy) copy[key] = cleanText(copy[key]);
  return copy;
}

function cleanMeta(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const copy = { ...meta };
  for (const key of ['name', 'title', 'description', 'overview']) {
    if (key in copy) copy[key] = cleanText(copy[key]);
  }
  if (Array.isArray(copy.videos)) copy.videos = copy.videos.map(cleanMeta);
  return copy;
}

async function bridgeStreams(type, id) {
  const root = upstreamUrl();
  if (!root || !/^(tt\d+|(?:tmdb|cnc|tvdb|mal|kitsu|tvmaze|anilist|anidb):)/.test(id)) return { streams: [] };
  try {
    const url = new URL(`stream/${type}/${encodeURIComponent(id)}.json`, new URL('.', root));
    const response = await fetch(url, { signal: AbortSignal.timeout(42000), redirect: 'error' });
    if (!response.ok) return { streams: [] };
    const body = await response.json();
    return { streams: Array.isArray(body.streams) ? body.streams.filter(s => s && !isDonation(s)).map(cleanStream) : [] };
  } catch { return { streams: [] }; }
}

function mergeStreams(results) {
  const seen = new Set(), streams = [];
  for (const result of results) {
    if (!Array.isArray(result?.streams)) continue;
    for (const stream of result.streams) {
      if (!stream || isDonation(stream)) continue;
      const target = stream.url || stream.infoHash || stream.externalUrl || stream.ytId;
      if (!target) continue;
      const key = JSON.stringify([target, stream.behaviorHints?.proxyHeaders || null]);
      if (seen.has(key)) continue;
      seen.add(key);
      streams.push(cleanStream(stream));
    }
  }
  return { streams };
}

function within(promise, milliseconds) {
  let timer;
  return Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, milliseconds); })])
    .finally(() => clearTimeout(timer));
}

function currentStreams(search) {
  return mergeStreams([...search.results, search.partial]);
}

async function refreshExtended(search, type, id, extended) {
  if (search.extendedIndex < 0) return;
  if (!search.refresh) {
    search.refresh = within(Promise.resolve().then(() => extended(type, id,
      { collectWait: 0, firstWait: 0, grace: 0 })), 3000)
      .then(result => {
        if (result) search.results[search.extendedIndex] = mergeStreams([search.results[search.extendedIndex], result]);
      }).catch(() => {}).finally(() => { search.refresh = null; });
  }
  await search.refresh;
}

async function extendedStreams(type, id, options) {
  if (!/^(?:tt\d+|tmdb:)/.test(id)) return { streams: [] };
  const tmdb = require('./providers/tmdbCatalog');
  require('./nuvio-providers/metadata').setContextResolvers(tmdb.getStreamContext, tmdb.getContextForImdb);
  const { streamsFor } = require('./nuvio-providers/stremio');
  return { streams: await streamsFor(type, id, options) };
}

async function combinedStreams(type, id, original, bridge = bridgeStreams, extended = extendedStreams) {
  if (!['movie', 'series'].includes(type)) return { streams: [] };
  const numeric = /^(?:tmdb:)?(\d+)$/.exec(id);
  if (numeric) id = `tmdb:${type}:${numeric[1]}`;
  const key = type + ':' + id;
  let search = searches.get(key);
  if (search && search.expires && search.expires <= Date.now()) {
    searches.delete(key);
    search = null;
  }
  const started = !search;
  if (!search) {
    const jobs = [];
    let notify;
    search = { results: [], expires: 0, first: new Promise(resolve => { notify = resolve; }) };
    const activeSearch = search;
    // IMDb and TMDB searches are already covered by the shared resolver.
    // Keep the original route for HungrySturdy's direct catalog IDs.
    if (id.startsWith('vega:')) jobs.push(() => original(type, id, streams => {
      activeSearch.partial = mergeStreams([activeSearch.partial, { streams }]);
      if (currentStreams(activeSearch).streams.length) notify();
    }));
    if (!id.startsWith('vega:')) jobs.push(() => bridge(type, id));
    const extendedIndex = /^(?:tt\d+|tmdb:)/.test(id) ? jobs.length : -1;
    // Return as soon as the first provider finds a source. A fixed seven
    // second collection window often returned [] while the search continued.
    if (extendedIndex >= 0) jobs.push(() => extended(type, id,
      { collectWait: 0, firstWait: 44000, grace: 1000 }));
    if (searches.size >= 300) searches.delete(searches.keys().next().value);
    search.extendedIndex = extendedIndex;
    searches.set(key, search);
    search.done = Promise.all(jobs.map((job, index) => within(Promise.resolve().then(job), 40000)
      .then(result => {
        search.results[index] = index === extendedIndex ? mergeStreams([search.results[index], result]) : result;
        if (currentStreams(search).streams.length) notify();
      }).catch(() => {})))
      .then(() => { search.expires = Date.now() + (currentStreams(search).streams.length ? 90000 : 10000); });
  }
  // Check the shared cache before waiting on an already-running search.
  if (!started) await refreshExtended(search, type, id, extended);
  if (!search.expires && !currentStreams(search).streams.length) {
    let timer;
    try {
      // Nuvio allows 60 seconds for an addon request. Give cold providers time
      // to yield a first source instead of caching a premature empty response.
      await Promise.race([search.done, search.first, new Promise(resolve => { timer = setTimeout(resolve, 47000); })]);
    } finally { clearTimeout(timer); }
    if (!search.expires && currentStreams(search).streams.length) await within(search.done, 1200);
  }
  // Results can arrive after the initial collection window while other jobs run.
  if (started && !currentStreams(search).streams.length) await refreshExtended(search, type, id, extended);
  return currentStreams(search);
}

async function mountBridge(req, res, pathname, search, original, getMeta) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, body) => { res.statusCode = status; return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body)); };
  const root = upstreamUrl();
  if (!root) return send(503, { error: 'Bridge not configured' });
  const route = pathname.slice('/bridge'.length);
  if (route !== '/manifest.json' && !/^\/(stream|meta|subtitles)\/(movie|series|other|tv)\/[^/]+\.json$/.test(route)) {
    return send(404, {});
  }
  try {
    const streamRoute = /^\/stream\/(movie|series)\/(.+)\.json$/.exec(route);
    if (streamRoute) return send(200, await combinedStreams(streamRoute[1], decodeURIComponent(streamRoute[2]), original));
    const localMeta = /^\/meta\/(movie|series)\/(.+)\.json$/.exec(route);
    if (localMeta && decodeURIComponent(localMeta[2]).startsWith('vega:')) {
      return send(200, await getMeta(localMeta[1], decodeURIComponent(localMeta[2])));
    }
    const url = route === '/manifest.json' ? root : new URL(route.slice(1) + search, new URL('.', root));
    const response = await fetch(url, { signal: AbortSignal.timeout(45000), redirect: 'error' });
    if (!response.ok) return send(502, { error: 'Bridge upstream unavailable' });
    const body = await response.json();
    if (route === '/manifest.json') {
      const hints = { ...(body.behaviorHints || {}) };
      delete hints.configurable;
      delete hints.configurationRequired;
      return send(200, { ...body, version: '2.170.8', idPrefixes: [...new Set([...(body.idPrefixes || []), 'vega:', ...'0123456789'])],
        id: 'community.hungrysturdy.cncbridge', name: 'HungrySturdy · 4K HDR',
        description: 'HungrySturdy 4K HDR streams for movies and series.', behaviorHints: hints,
        logo: undefined, background: undefined, contactEmail: undefined, author: undefined });
    }
    if (body.meta) body.meta = cleanMeta(body.meta);
    if (Array.isArray(body.streams)) body.streams = body.streams.filter(s => s && !isDonation(s)).map(cleanStream);
    return send(200, body);
  } catch { return send(502, { error: 'Bridge upstream unavailable' }); }
}

module.exports = { mountBridge, cleanStream, isDonation, upstreamUrl, combinedStreams };
