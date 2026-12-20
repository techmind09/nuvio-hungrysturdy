const { CATALOG_ROWS } = require('../manifest.js');

function safeLoadModule(name, loader) {
  try {
    return { name, mod: loader(), loadError: null };
  } catch (err) {
    return { name, mod: null, loadError: err.message };
  }
}

function safeLoadExtra(displayName, loader) {
  try {
    const mod = loader();
    if (mod && typeof mod.getStreamsForTitle === 'function') {
      return { name: mod.name || displayName, mod, loadError: null };
    }
    return { name: displayName, mod: null, loadError: 'Missing getStreamsForTitle export' };
  } catch (err) {
    return { name: displayName, mod: null, loadError: err.message };
  }
}

// Static require strings (Vercel bundler ke liye zaroori)
const vegamoviesEntry = safeLoadModule('vegamovies', () => require('./vegamovies'));
const tmdbEntry = safeLoadModule('tmdbCatalog', () => require('./tmdbCatalog'));

const EXTRA_PROVIDERS = [
  safeLoadExtra('HDHub4u', () => require('./hdhub4u')),
  safeLoadExtra('Play4u', () => require('./play4u')),
  safeLoadExtra('Sflix', () => require('./sflix')),
  safeLoadExtra('KMMovies', () => require('./kmmovies')),
  safeLoadExtra('India4Movies', () => require('./india4movies')),
  safeLoadExtra('Prmovies', () => require('./prmovies')),
];

// Some providers need a second page/redirect hop before returning links. Keep
// the shared deadline long enough for those hops, while still preventing a
// single unavailable site from blocking the addon forever.
const PROVIDER_TIMEOUT_MS = 30000;

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

// Convert synchronous provider throws into rejected promises so one broken
// server cannot abort the other sources.
function invokeWithTimeout(fn, ms, fallback) {
  return withTimeout(Promise.resolve().then(fn), ms, fallback);
}

function normalizeContext(ctx, type) {
  if (!ctx || !ctx.title) return null;
  const title = String(ctx.title).replace(/\s+/g, ' ').trim();
  if (!title) return null;
  const yearMatch = ctx.year ? String(ctx.year).match(/\d{4}/) : null;
  return {
    ...ctx,
    type: ctx.type === 'series' || type === 'series' ? 'series' : 'movie',
    title,
    year: yearMatch ? yearMatch[0] : null,
    season: Number.isFinite(Number(ctx.season)) ? Number(ctx.season) : null,
    episode: Number.isFinite(Number(ctx.episode)) ? Number(ctx.episode) : null,
    imdbId: ctx.imdbId ? String(ctx.imdbId) : null,
  };
}

async function fetchCinemeta(type, imdbId) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://v3-cinemeta.strem.io/meta/${type === 'series' ? 'series' : 'movie'}/${imdbId}.json`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const j = await res.json();
    const m = j && j.meta;
    if (!m || !m.name) return null;
    return {
      title: m.name,
      year: m.year ? String(m.year).slice(0, 4) : null,
      imdbId,
    };
  } catch {
    return null;
  }
}

function titleFromVegaUrl(url) {
  try {
    const slug = new URL(url).pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || '';
    const cleaned = slug
      .replace(/^download-/i, '')
      .replace(/-(480p|720p|1080p|2160p|4k|hindi|dual-audio|web-dl|bluray|hdrip).*$/i, '')
      .replace(/-/g, ' ')
      .trim();
    const yearMatch = /\b(19\d{2}|20\d{2})\b/.exec(cleaned);
    return {
      title: cleaned.replace(/\b(19\d{2}|20\d{2})\b/g, '').replace(/\s+/g, ' ').trim(),
      year: yearMatch ? yearMatch[1] : null,
      imdbId: null,
    };
  } catch {
    return null;
  }
}

async function resolveContext(type, id) {
  if (id.startsWith('tmdb:')) {
    if (tmdbEntry.mod && typeof tmdbEntry.mod.getStreamContext === 'function') {
      const ctx = await invokeWithTimeout(
        () => tmdbEntry.mod.getStreamContext(type, id),
        8000,
        null
      );
      return normalizeContext(ctx, type);
    }
    return null;
  }

  if (id.startsWith('tt')) {
    const parts = id.split(':');
    const imdbId = parts[0];
    const season = parts[1] ? parseInt(parts[1], 10) : null;
    const episode = parts[2] ? parseInt(parts[2], 10) : null;
    const info = await fetchCinemeta(type, imdbId);
    if (!info) return null;
    return { type, ...info, season, episode };
  }

  if (id.startsWith('vega:')) {
    const parts = id.split(':');
    const season = parts[2] !== undefined ? parseInt(parts[2], 10) : null;
    const episode = parts[3] !== undefined ? parseInt(parts[3], 10) : null;

    if (vegamoviesEntry.mod && typeof vegamoviesEntry.mod.getStreamContext === 'function') {
      const ctx = await invokeWithTimeout(
        () => vegamoviesEntry.mod.getStreamContext(id),
        8000,
        null
      );
      const normalized = normalizeContext({ type, ...ctx, season, episode }, type);
      if (normalized) return normalized;
    }

    try {
      const url = Buffer.from(parts[1], 'base64url').toString('utf8');
      const parsed = titleFromVegaUrl(url);
      if (parsed && parsed.title) return { type, ...parsed, season, episode };
    } catch {
      return null;
    }
  }

  return null;
}

function qualityScore(stream) {
  const txt = `${stream.name || ''} ${stream.title || ''}`;
  const m = /(\d{3,4})p/i.exec(txt);
  if (m) return parseInt(m[1], 10);
  if (/4k|uhd/i.test(txt)) return 2160;
  return 0;
}

async function getCatalog(type, id, extra = {}) {
  try {
    const row = CATALOG_ROWS.find((r) => r.id === id && r.type === type);
    if (row && row.source === 'tmdb' && !(extra.search && extra.search.trim())) {
      if (tmdbEntry.mod && typeof tmdbEntry.mod.getCatalog === 'function') {
        return await tmdbEntry.mod.getCatalog(row, extra);
      }
      return { metas: [] };
    }
    if (vegamoviesEntry.mod && typeof vegamoviesEntry.mod.getCatalog === 'function') {
      return await vegamoviesEntry.mod.getCatalog(type, id, extra);
    }
    return { metas: [] };
  } catch (err) {
    console.error('[getCatalog Error]', type, id, err.message);
    return { metas: [] };
  }
}

async function getMeta(type, id) {
  try {
    if (id.startsWith('tmdb:')) {
      if (tmdbEntry.mod && typeof tmdbEntry.mod.getMeta === 'function') {
        return await tmdbEntry.mod.getMeta(type, id);
      }
      return { meta: null };
    }
    if (vegamoviesEntry.mod && typeof vegamoviesEntry.mod.getMeta === 'function') {
      return await vegamoviesEntry.mod.getMeta(type, id);
    }
    return { meta: null };
  } catch (err) {
    console.error('[getMeta Error]', type, id, err.message);
    return { meta: null };
  }
}

async function runExtraProvider(entry, ctx) {
  if (!entry.mod) return [];
  return invokeWithTimeout(
    () => entry.mod.getStreamsForTitle(ctx),
    PROVIDER_TIMEOUT_MS,
    []
  );
}

async function getStreams(type, id, onStreams) {
  const publish = list => {
    if (Array.isArray(list) && list.length && typeof onStreams === 'function') onStreams(list);
    return list;
  };
  const vegaMod = vegamoviesEntry.mod;
  let vegaPromise = Promise.resolve({ streams: [] });
  let extraPromise = Promise.resolve([]);

  if (id.startsWith('tmdb:')) {
    const ctx = await invokeWithTimeout(() => resolveContext(type, id), 8000, null);
    if (!ctx) return { streams: [] };

    const vegaImdbId = ctx.imdbId
      ? ctx.season && ctx.episode
        ? `${ctx.imdbId}:${ctx.season}:${ctx.episode}`
        : ctx.imdbId
      : null;

    if (vegaMod && typeof vegaMod.getStreams === 'function' && vegaImdbId) {
      vegaPromise = invokeWithTimeout(
        () => vegaMod.getStreams(type, vegaImdbId),
        PROVIDER_TIMEOUT_MS,
        { streams: [] }
      );
    }

    extraPromise = Promise.allSettled(EXTRA_PROVIDERS.map((p) => runExtraProvider(p, ctx).then(publish))).then(
      (results) =>
        results.flatMap((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []))
    );
  } else {
    if (vegaMod && typeof vegaMod.getStreams === 'function') {
      vegaPromise = invokeWithTimeout(
        () => vegaMod.getStreams(type, id),
        PROVIDER_TIMEOUT_MS,
        { streams: [] }
      );
    }
    extraPromise = invokeWithTimeout(() => resolveContext(type, id), 8000, null).then(async (ctx) => {
      if (!ctx) return [];
      const results = await Promise.allSettled(EXTRA_PROVIDERS.map((p) => runExtraProvider(p, ctx).then(publish)));
      return results.flatMap((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []));
    });
  }

  const [vegaRes, extraStreams] = await Promise.all([
    vegaPromise.then(result => { publish(result?.streams); return result; }), extraPromise
  ]);
  const combined = [...((vegaRes && vegaRes.streams) || []), ...(extraStreams || [])];

  const seen = new Set();
  const dedup = [];
  for (const s of combined) {
    if (!s || !s.url || seen.has(s.url)) continue;
    seen.add(s.url);
    dedup.push(s);
  }

  dedup.sort((a, b) => qualityScore(b) - qualityScore(a));
  return { streams: dedup };
}

async function debugStreams(type, id) {
  const ctx = await withTimeout(resolveContext(type, id), 8000, null);

  async function probe(name, loadError, fn) {
    if (loadError) return { name, status: 'load_error', count: 0, ms: 0, error: loadError };
    const t0 = Date.now();
    const trace = {};
    try {
      const res = await Promise.race([
        fn(trace).then((list) => ({ status: 'ok', list })),
        new Promise((resolve) => setTimeout(() => resolve({ status: 'timeout', list: [] }), PROVIDER_TIMEOUT_MS)),
      ]);
      const list = Array.isArray(res.list) ? res.list : [];
      return {
        name,
        status: res.status === 'ok' && list.length === 0 ? 'empty' : res.status,
        count: list.length,
        ms: Date.now() - t0,
        sample: list[0] ? list[0].title : null,
        trace: Object.keys(trace).length ? trace : undefined,
      };
    } catch (err) {
      return { name, status: 'error', count: 0, ms: Date.now() - t0, error: err.message, trace };
    }
  }

  const vegaTargetId =
    id.startsWith('tmdb:') && ctx && ctx.imdbId
      ? ctx.season && ctx.episode
        ? `${ctx.imdbId}:${ctx.season}:${ctx.episode}`
        : ctx.imdbId
      : id;

  const jobs = [
    probe('VegaMovies', vegamoviesEntry.loadError, async () => {
      if (!vegamoviesEntry.mod || typeof vegamoviesEntry.mod.getStreams !== 'function') return [];
      const r = await vegamoviesEntry.mod.getStreams(type, vegaTargetId);
      return (r && r.streams) || [];
    }),
    ...EXTRA_PROVIDERS.map((entry) =>
      probe(entry.name, entry.loadError, (trace) =>
        ctx && entry.mod ? entry.mod.getStreamsForTitle(ctx, trace) : Promise.resolve([])
      )
    ),
  ];

  const report = await Promise.all(jobs);
  return { query: { type, id }, context: ctx, servers: report };
}

function getStatus() {
  return {
    vegamovies: vegamoviesEntry.loadError || 'loaded',
    tmdbCatalog: tmdbEntry.loadError || 'loaded',
    extraProviders: EXTRA_PROVIDERS.map((p) => ({
      name: p.name,
      status: p.loadError || 'loaded',
    })),
  };
}

module.exports = {
  getCatalog,
  getMeta,
  getStreams,
  debugStreams,
  getStatus,
};
