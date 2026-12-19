const { CATALOG_ROWS } = require('../manifest.js');
const vegamovies = require('./vegamovies');
const tmdbCatalog = require('./tmdbCatalog');

function tryLoad(displayName, loader) {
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
const EXTRA_PROVIDERS = [
  tryLoad('HDHub4u', () => require('./hdhub4u')),
  tryLoad('Play4u', () => require('./play4u')),
  tryLoad('Sflix', () => require('./sflix')),
  tryLoad('KMMovies', () => require('./kmmovies')),
  tryLoad('India4Movies', () => require('./india4movies')),
  tryLoad('Prmovies', () => require('./prmovies')),
];

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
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
    return tmdbCatalog.getStreamContext(type, id);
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

    if (typeof vegamovies.getStreamContext === 'function') {
      const ctx = await withTimeout(vegamovies.getStreamContext(id), 8000, null);
      if (ctx && ctx.title) return { type, ...ctx, season, episode };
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
  const row = CATALOG_ROWS.find((r) => r.id === id && r.type === type);
  if (row && row.source === 'tmdb' && !(extra.search && extra.search.trim())) {
    return tmdbCatalog.getCatalog(row, extra);
  }
  return vegamovies.getCatalog(type, id, extra);
}

async function getMeta(type, id) {
  if (id.startsWith('tmdb:')) {
    return tmdbCatalog.getMeta(type, id);
  }
  return vegamovies.getMeta(type, id);
}

async function runExtraProvider(entry, ctx) {
  if (!entry.mod) return [];
  return withTimeout(entry.mod.getStreamsForTitle(ctx), 18000, []);
}

async function getStreams(type, id) {
  let vegaPromise;
  let extraPromise;

  if (id.startsWith('tmdb:')) {
    const ctx = await withTimeout(resolveContext(type, id), 8000, null);
    if (!ctx) return { streams: [] };

    const vegaImdbId = ctx.imdbId
      ? ctx.season && ctx.episode
        ? `${ctx.imdbId}:${ctx.season}:${ctx.episode}`
        : ctx.imdbId
      : null;

    vegaPromise = vegaImdbId
      ? withTimeout(vegamovies.getStreams(type, vegaImdbId), 18000, { streams: [] })
      : Promise.resolve({ streams: [] });

    extraPromise = Promise.all(EXTRA_PROVIDERS.map((p) => runExtraProvider(p, ctx))).then((r) =>
      r.flat()
    );
  } else {
    vegaPromise = withTimeout(vegamovies.getStreams(type, id), 18000, { streams: [] });
    extraPromise = resolveContext(type, id).then(async (ctx) => {
      if (!ctx) return [];
      const results = await Promise.all(EXTRA_PROVIDERS.map((p) => runExtraProvider(p, ctx)));
      return results.flat();
    });
  }

  const [vegaRes, extraStreams] = await Promise.all([vegaPromise, extraPromise]);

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

// Har server ka live status check karne ke liye (/debug/:type/:id.json)

async function debugStreams(type, id) {
  const ctx = await withTimeout(resolveContext(type, id), 8000, null);

  async function probe(name, loadError, fn) {
    if (loadError) return { name, status: 'load_error', count: 0, ms: 0, error: loadError };
    const t0 = Date.now();
    const trace = {};
    try {
      const res = await Promise.race([
        fn(trace).then((list) => ({ status: 'ok', list })),
        new Promise((resolve) => setTimeout(() => resolve({ status: 'timeout', list: [] }), 18000)),
      ]);
      const list = Array.isArray(res.list) ? res.list : [];
      return {
        name,
        status: res.status,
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
    probe('VegaMovies', null, async () => {
      const r = await vegamovies.getStreams(type, vegaTargetId);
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
