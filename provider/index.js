const vegamovies = require('./vegamovies');
const hdhub4u = require('./hdhub4u');

// Aage jitne bhi naye server providers aayenge, yaha add honge:
const EXTRA_PROVIDERS = [
  hdhub4u,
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
  // Case 1: Nuvio native IMDb/TMDB ID (tt1234567 or tt1234567:1:2)
  if (id.startsWith('tt')) {
    const parts = id.split(':');
    const imdbId = parts[0];
    const season = parts[1] ? parseInt(parts[1], 10) : null;
    const episode = parts[2] ? parseInt(parts[2], 10) : null;
    const info = await fetchCinemeta(type, imdbId);
    if (!info) return null;
    return { type, ...info, season, episode };
  }

  // Case 2: VegaMovies catalog ID (vega:<base64url>[:season:episode])
  if (id.startsWith('vega:')) {
    const parts = id.split(':');
    const season = parts[2] !== undefined ? parseInt(parts[2], 10) : null;
    const episode = parts[3] !== undefined ? parseInt(parts[3], 10) : null;

    if (typeof vegamovies.getStreamContext === 'function') {
      const ctx = await withTimeout(vegamovies.getStreamContext(id), 8000, null);
      if (ctx && ctx.title) return { type, ...ctx, season, episode };
    }

    // Fallback: URL slug se title/year nikalo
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

async function getStreams(type, id) {
  // VegaMovies + Context resolution parallel chalao
  const vegaPromise = withTimeout(vegamovies.getStreams(type, id), 22000, { streams: [] });
  const ctxPromise = resolveContext(type, id);

  const extraPromise = ctxPromise.then(async (ctx) => {
    if (!ctx) return [];
    const results = await Promise.all(
      EXTRA_PROVIDERS.map((p) =>
        withTimeout(p.getStreamsForTitle(ctx), 22000, [])
      )
    );
    return results.flat();
  });

  const [vegaRes, extraStreams] = await Promise.all([vegaPromise, extraPromise]);

  const combined = [
    ...((vegaRes && vegaRes.streams) || []),
    ...(extraStreams || []),
  ];

  // Duplicate URLs remove karke quality ke hisaab se sort karo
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

module.exports = {
  getCatalog: vegamovies.getCatalog,
  getMeta: vegamovies.getMeta,
  getStreams,
};
