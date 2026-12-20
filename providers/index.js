const { CATALOG_ROWS } = require('../manifest.js');

function safeLoadModule(name, loader) {
  try {
    return { name, mod: loader(), loadError: null };
  } catch (err) {
    return { name, mod: null, loadError: err.message };
  }
}

function safeLoadServer(displayName, loader) {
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

const vegamoviesEntry = safeLoadModule('vegamovies', () => require('./vegamovies.js'));
const tmdbEntry = safeLoadModule('tmdbCatalog', () => require('./tmdbCatalog.js'));

const STREAM_SERVERS = [
  safeLoadServer('VegaMovies', () => require('./vegamovies.js')),
  safeLoadServer('HDHub4u', () => require('./hdhub4u.js')),
  safeLoadServer('Sflix', () => require('./sflix.js')),
];

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function fetchImdbMeta(type, imdbId) {
  // 1. Try Cinemeta first
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://v3-cinemeta.strem.io/meta/${type === 'series' ? 'series' : 'movie'}/${imdbId}.json`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const j = await res.json();
      const m = j && j.meta;
      if (m && m.name) {
        return {
          title: m.name,
          altTitles: [],
          year: m.year ? String(m.year).slice(0, 4) : null,
          imdbId,
        };
      }
    }
  } catch {
    // fall through to TMDB
  }

  // 2. Fallback to TMDB /find for brand-new 2026 Indian/regional titles missing from Cinemeta
  if (tmdbEntry.mod && typeof tmdbEntry.mod.findByImdbId === 'function') {
    return tmdbEntry.mod.findByImdbId(type, imdbId);
  }
  return null;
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
      altTitles: [],
      year: yearMatch ? yearMatch[1] : null,
      imdbId: null,
    };
  } catch {
    return null;
  }
}

async function resolveContext(type, id) {
  // Direct title debug helper: title:Jailer 2 or title:Jailer 2|2026
  if (id.startsWith('title:')) {
    const raw = id.slice(6);
    const [t, y] = raw.split('|');
    return {
      type,
      title: (t || '').trim(),
      altTitles: [],
      year: y ? y.trim() : null,
      imdbId: null,
      season: null,
      episode: null,
    };
  }

  if (id.startsWith('tmdb:')) {
    if (tmdbEntry.mod && typeof tmdbEntry.mod.getStreamContext === 'function') {
      return tmdbEntry.mod.getStreamContext(type, id);
    }
    return null;
  }

  if (id.startsWith('tt')) {
    const parts = id.split(':');
    const imdbId = parts[0];
    const season = parts[1] ? parseInt(parts[1], 10) : null;
    const episode = parts[2] ? parseInt(parts[2], 10) : null;
    const info = await fetchImdbMeta(type, imdbId);
    if (!info) return null;
    return { type, ...info, season, episode };
  }

  if (id.startsWith('vega:')) {
    const parts = id.split(':');
    const season = parts[2] !== undefined ? parseInt(parts[2], 10) : null;
    const episode = parts[3] !== undefined ? parseInt(parts[3], 10) : null;

    if (vegamoviesEntry.mod && typeof vegamoviesEntry.mod.getStreamContext === 'function') {
      const ctx = await withTimeout(vegamoviesEntry.mod.getStreamContext(id), 7000, null);
      if (ctx && ctx.title) return { type, altTitles: [], ...ctx, season, episode };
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

async function getStreams(type, id) {
  const SERVER_TIMEOUT_MS = 14000;
  let results = [];

  if (id.startsWith('vega:')) {
    // Direct VegaMovies post + title-matched HDHub4u & Sflix in parallel
    const vegaDirect =
      vegamoviesEntry.mod && typeof vegamoviesEntry.mod.getStreams === 'function'
        ? withTimeout(
            vegamoviesEntry.mod.getStreams(type, id).then((r) => (r && r.streams) || []),
            SERVER_TIMEOUT_MS,
            []
          )
        : Promise.resolve([]);

    const othersPromise = resolveContext(type, id).then(async (ctx) => {
      if (!ctx || !ctx.title) return [];
      const others = STREAM_SERVERS.filter((s) => s.name !== 'VegaMovies' && s.mod);
      const lists = await Promise.all(
        others.map((s) => withTimeout(s.mod.getStreamsForTitle(ctx), SERVER_TIMEOUT_MS, []))
      );
      return lists.flat();
    });

    const [vList, oList] = await Promise.all([vegaDirect, othersPromise]);
    results = [...vList, ...oList];
  } else {
    // Title-first unified matching across ALL 3 servers (VegaMovies + HDHub4u + Sflix)
    const ctx = await withTimeout(resolveContext(type, id), 7000, null);
    if (!ctx || !ctx.title) return { streams: [] };

    const lists = await Promise.all(
      STREAM_SERVERS.map((s) =>
        s.mod ? withTimeout(s.mod.getStreamsForTitle(ctx), SERVER_TIMEOUT_MS, []) : Promise.resolve([])
      )
    );
    results = lists.flat();
  }

  const seen = new Set();
  const dedup = [];
  for (const s of results) {
    if (!s || !s.url || seen.has(s.url)) continue;
    seen.add(s.url);
    dedup.push(s);
  }

  dedup.sort((a, b) => qualityScore(b) - qualityScore(a));
  return { streams: dedup };
}

async function debugStreams(type, id) {
  const ctx = await withTimeout(resolveContext(type, id), 7000, null);

  async function probe(entry) {
    if (entry.loadError || !entry.mod) {
      return { name: entry.name, status: 'load_error', count: 0, ms: 0, error: entry.loadError };
    }
    const t0 = Date.now();
    const trace = {};
    try {
      const res = await Promise.race([
        (ctx ? entry.mod.getStreamsForTitle(ctx, trace) : Promise.resolve([])).then((list) => ({
          status: 'ok',
          list,
        })),
        new Promise((resolve) => setTimeout(() => resolve({ status: 'timeout', list: [] }), 14000)),
      ]);
      const list = Array.isArray(res.list) ? res.list : [];
      return {
        name: entry.name,
        status: res.status,
        count: list.length,
        ms: Date.now() - t0,
        sample: list[0] ? list[0].title : null,
        trace: Object.keys(trace).length ? trace : undefined,
      };
    } catch (err) {
      return {
        name: entry.name,
        status: 'error',
        count: 0,
        ms: Date.now() - t0,
        error: err.message,
        trace,
      };
    }
  }

  const report = await Promise.all(STREAM_SERVERS.map(probe));
  return { query: { type, id }, context: ctx, servers: report };
}

function getStatus() {
  return {
    vegamovies: vegamoviesEntry.loadError || 'loaded',
    tmdbCatalog: tmdbEntry.loadError || 'loaded',
    servers: STREAM_SERVERS.map((p) => ({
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
