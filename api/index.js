const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

const sflix = require("../providers/sflix");
const netnaijabox = require("../providers/netnaijabox");
const play4u = require("../providers/play4u");
const moviefoxServers = require("../providers/moviefoxServers");
const moviebox = require("../providers/moviebox");
const penguplay = require("../providers/penguplay");
const moviefoxCategories = require("../providers/moviefoxCategories");
const { pickBestMatch, qualityScore, slugToTitleAndYear } = require("../providers/titleMatcher");

const hosted = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV || process.env.VERCEL_URL);
const STREAM_DEADLINE_MS = Number(process.env.STREAM_DEADLINE_MS) || (hosted ? 12500 : 18000);
const HANDLER_DEADLINE_MS = STREAM_DEADLINE_MS + 1500;

const catalogs = [...moviefoxCategories.catalogs];
if (!catalogs.length) throw new Error("No MovieFox catalogs loaded");

const manifest = {
  id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
  version: "2.1.0",
  name: hosted ? "MovieFox" : "MovieFox Local",
  logo: "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg",
  description: "MovieFox v2.1 — TMDB, Sflix & all Provider.kt servers matched by title, live TV & sports.",
  types: ["movie", "series", "tv"],
  idPrefixes: ["tt", "tmdb:", "fox-live:", "nnb:", "p4u:", "sflix:"],
  resources: [
    "catalog",
    { name: "meta", types: ["movie", "series", "tv"], idPrefixes: ["tt", "tmdb:", "fox-live:", "nnb:", "p4u:", "sflix:"] },
    { name: "stream", types: ["movie", "series", "tv"], idPrefixes: ["tt", "tmdb:", "fox-live:", "nnb:", "p4u:", "sflix:"] }
  ],
  catalogs
};

const builder = new addonBuilder(manifest);

const sources = {
  nnb: [(k, t, x) => netnaijabox.fetchCategoryMetas(k, x), netnaijabox.getNetNaijaMeta, netnaijabox.resolveNetNaijaStreams],
  p4u: [(k, t, x) => play4u.fetchPlay4uCatalog({ ...x, catKey: k, type: t }), play4u.getPlay4uMeta, play4u.resolvePlay4uStreams],
  sflix: [(k, t, x) => sflix.fetchCategoryMetas(k, x), sflix.getSflixMeta, sflix.resolveFromSflixId]
};

function safeDecode(val) {
  const s = String(val || "").trim();
  try { return decodeURIComponent(s); } catch { return s; }
}

const cache = new Map();
function cached(k, fn, ms = 300000) {
  const v = cache.get(k);
  if (v && v.exp > Date.now()) return v.p;
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  const p = Promise.resolve()
    .then(fn)
    .then((res) => {
      if (Array.isArray(res) && res.length === 0) {
        cache.delete(k);
        return [];
      }
      return res;
    })
    .catch((e) => {
      cache.delete(k);
      console.warn("[Cache]", e.code || e.message || "Provider unavailable");
      return null;
    });
  cache.set(k, { p, exp: Date.now() + ms });
  return p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function within(task, ms, fallback) {
  let timer;
  try {
    return await Promise.race([
      task,
      new Promise((r) => {
        timer = setTimeout(r, ms, fallback);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

let busy = 0;
const queue = [];
async function limited(fn) {
  if (queue.length >= 64) return [];
  if (busy >= 6) await new Promise((r) => queue.push(r));
  busy++;
  try {
    return await fn();
  } finally {
    busy--;
    queue.shift()?.();
  }
}

function dedupeMetas(items, type) {
  const seen = new Set();
  const out = [];
  for (const m of items || []) {
    if (!m || m.type !== type || !m.id || !m.name) continue;
    const key = String(m.id).trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...m, poster: m.poster || m.background || undefined });
  }
  return out;
}

async function fetchCinemeta(type, id) {
  const cinemetaType = type === "series" ? "series" : "movie";
  const { data } = await axios.get(`${CINEMETA_BASE}/meta/${cinemetaType}/${encodeURIComponent(id)}.json`, { timeout: 3500 });
  return data?.meta || null;
}

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  const search = String(extra.search || "").trim().slice(0, 140);
  const skip = Math.max(0, Math.floor(Number(extra.skip) || 0));
  if (skip > 5000) return { metas: [] };

  const requestedGenre = String(extra.genre || "").trim();
  const genre = requestedGenre === "All" ? "" : requestedGenre;

  const c = catalogs.find((item) => item.id === id && item.type === type);
  if (!c) return { metas: [] };

  const rows = await cached(
    JSON.stringify(["cat", type, id, genre, search, skip]),
    () => limited(() => moviefoxCategories.fetchCatalog(id, type, { skip, search, genre })),
    120000
  );

  const metas = dedupeMetas(rows, type);
  return { metas, cacheMaxAge: metas.length ? 180 : 15 };
});

function getSourceMeta(type, id) {
  const src = String(id).split(":")[0];
  if (!Object.hasOwn(sources, src) || !manifest.types.includes(type)) return null;
  return cached("meta:" + type + ":" + id, () => sources[src][1](type, id), 180000);
}

builder.defineMetaHandler(async ({ type, id }) => {
  const decodedId = safeDecode(id);
  if (!manifest.types.includes(type)) return { meta: null };
  if (type === "tv" && decodedId.startsWith("fox-live:")) return { meta: moviefoxCategories.liveMeta(decodedId) };

  if (decodedId.startsWith("tmdb:")) {
    const tmdbMeta = await cached("tmdb-meta:" + type + ":" + decodedId, () => moviefoxCategories.fetchMeta(type, decodedId).catch(() => null), 180000);
    if (tmdbMeta) return { meta: tmdbMeta };

    const tmdbNum = decodedId.match(/^tmdb:(?:(?:movie|series|tv):)?(\d+)$/)?.[1];
    if (tmdbNum) {
      const info = await cached("resolve-tmdb:" + type + ":" + tmdbNum, () => moviefoxCategories.resolveId(type, tmdbNum), 180000);
      if (info?.imdbId) {
        const cinemeta = await cached("cinemeta:" + type + ":" + info.imdbId, () => fetchCinemeta(type, info.imdbId).catch(() => null), 180000);
        if (cinemeta) return { meta: { ...cinemeta, id: decodedId } };
      }
      if (info?.title) return { meta: { id: decodedId, type, name: info.title, releaseInfo: info.year || undefined } };
    }
    return { meta: null };
  }

  if (/^tt\d+$/.test(decodedId)) {
    const cinemeta = await cached("cinemeta:" + type + ":" + decodedId, () => fetchCinemeta(type, decodedId).catch(() => null), 180000);
    return { meta: cinemeta };
  }

  const m = await getSourceMeta(type, decodedId);
  if (!m) return { meta: null };
  const { _movieStreamId, _livePayload, ...meta } = m;
  return { meta };
});

async function matchSource(src, label, type, meta, se, ep) {
  const [list, , resolve] = sources[src];
  const catKey = src === "nnb" ? "trending_movies" : src === "sflix" ? "featured" : "movies";
  const queries = [meta.name, ...(Array.isArray(meta.altTitles) ? meta.altTitles : [])].filter(Boolean);

  let picked = null;
  for (const q of queries.slice(0, 2)) {
    let hits = await list(catKey, type, { search: q });
    if ((!hits || !hits.length) && q.includes(":")) {
      hits = await list(catKey, type, { search: q.split(":")[0].trim() });
    }
    const typedHits = (hits || []).filter((x) => x?.type === type);
    picked = pickBestMatch(typedHits, meta.name, (x) => x.name, { year: meta.year, type, season: se, altTitles: meta.altTitles }, 48);
    if (picked) break;
  }
  if (!picked) return [];

  const m = await getSourceMeta(type, picked.item.id);
  if (!m || m.type !== type) return [];
  const sid = type === "movie"
    ? m._movieStreamId
    : m.videos?.find((v) => Number(v.season) === Number(se) && Number(v.episode) === Number(ep))?.id;
  if (!sid) return [];

  const rows = await resolve(sid);
  return (rows || []).map((r) => ({
    ...r,
    server: r.server || label,
    matchScore: picked.score,
    matchedTitle: picked.matchedTitle
  }));
}

function parseStreamId(rawId) {
  const id = safeDecode(rawId);
  if (/^tt\d+(:\d+:\d+)?$/.test(id)) {
    const [imdb, se, ep] = id.split(":");
    return { kind: "imdb", imdbId: imdb, tmdbId: "", se: Number(se) || 1, ep: Number(ep) || 1 };
  }
  const tmdbTyped = id.match(/^tmdb:(?:movie|series|tv):(\d+)(?::(\d+):(\d+))?$/);
  if (tmdbTyped) return { kind: "tmdb", imdbId: "", tmdbId: tmdbTyped[1], se: Number(tmdbTyped[2]) || 1, ep: Number(tmdbTyped[3]) || 1 };
  const tmdbPlain = id.match(/^tmdb:(\d+)(?::(\d+):(\d+))?$/);
  if (tmdbPlain) return { kind: "tmdb", imdbId: "", tmdbId: tmdbPlain[1], se: Number(tmdbPlain[2]) || 1, ep: Number(tmdbPlain[3]) || 1 };
  return null;
}

async function resolveMetadata(type, parsed) {
  let title = "";
  let year = "";
  let imdbId = parsed.imdbId || "";
  let tmdbId = parsed.tmdbId || "";
  let altTitles = [];

  if (parsed.imdbId) {
    const [metaObj, foundTmdb] = await Promise.all([
      cached("cinemeta:" + type + ":" + parsed.imdbId, () => fetchCinemeta(type, parsed.imdbId).catch(() => null), 180000),
      cached("find-tmdb:" + type + ":" + parsed.imdbId, () => moviefoxCategories.findTmdbId({ imdbId: parsed.imdbId, type }), 300000)
    ]);
    if (metaObj) {
      title = metaObj.name || "";
      year = String(metaObj.releaseInfo || metaObj.year || "").slice(0, 4);
    }
    if (foundTmdb) tmdbId = foundTmdb;
    if (!tmdbId && title) {
      tmdbId = await cached("find-tmdb-t:" + type + ":" + title + ":" + year, () => moviefoxCategories.findTmdbId({ title, year, type }), 300000) || "";
    }
    if (tmdbId) {
      const tmdbInfo = await cached("resolve-tmdb:" + type + ":" + tmdbId, () => moviefoxCategories.resolveId(type, tmdbId), 300000);
      if (tmdbInfo) {
        if (!title && tmdbInfo.title) title = tmdbInfo.title;
        if (!year && tmdbInfo.year) year = String(tmdbInfo.year).slice(0, 4);
        altTitles = Array.isArray(tmdbInfo.altTitles) ? tmdbInfo.altTitles : [];
        if (tmdbInfo.title && tmdbInfo.title !== title && !altTitles.includes(tmdbInfo.title)) altTitles.unshift(tmdbInfo.title);
      }
    }
  } else if (parsed.tmdbId) {
    const tmdbResolved = await cached("resolve-tmdb:" + type + ":" + parsed.tmdbId, () => moviefoxCategories.resolveId(type, parsed.tmdbId), 180000);
    title = tmdbResolved?.title || "";
    year = String(tmdbResolved?.year || "").slice(0, 4);
    imdbId = tmdbResolved?.imdbId || "";
    altTitles = Array.isArray(tmdbResolved?.altTitles) ? tmdbResolved.altTitles : [];

    if (!title && imdbId) {
      const metaObj = await cached("cinemeta:" + type + ":" + imdbId, () => fetchCinemeta(type, imdbId).catch(() => null), 180000);
      if (metaObj) {
        title = metaObj.name || "";
        year = year || String(metaObj.releaseInfo || metaObj.year || "").slice(0, 4);
      }
    }
  }

  return { title, year, imdbId, tmdbId, altTitles };
}

// Resolve title, year, se, ep, tmdbId AND native target stream ID for sflix: / nnb: / p4u: category items!
async function resolveSourceItemContext(src, type, id) {
  const parts = id.split(":");
  let title = "";
  let year = "";
  let se = 1;
  let ep = 1;
  let target = id;
  let altTitles = [];

  if (src === "sflix") {
    const detailPath = parts[3] || "";
    if (parts.length >= 6) {
      se = Number(parts[4]) || 1;
      ep = Number(parts[5]) || 1;
    }
    const baseId = parts.slice(0, 4).join(":");
    const meta = await within(getSourceMeta(type, baseId), 3500, null);
    if (meta) {
      title = meta.name || "";
      year = String(meta.year || meta.releaseInfo || "").slice(0, 4);
      if (type === "movie" && parts.length <= 4 && meta._movieStreamId) target = meta._movieStreamId;
    }
    if (!title && detailPath) {
      const guess = slugToTitleAndYear(detailPath);
      title = guess.title;
      year = year || guess.year;
    }
  } else if (src === "nnb") {
    if (parts.length >= 5) {
      se = Number(parts[3]) || 1;
      ep = Number(parts[4]) || 1;
    }
    const baseId = parts.slice(0, 3).join(":");
    const meta = await within(getSourceMeta(type, baseId), 3500, null);
    if (meta) {
      title = meta.name || "";
      year = String(meta.year || meta.releaseInfo || "").slice(0, 4);
      if (type === "movie" && parts.length <= 3 && meta._movieStreamId) target = meta._movieStreamId;
    }
  } else if (src === "p4u") {
    const embedded = play4u.decodePlay4uStreamInfo(id);
    if (embedded) {
      title = embedded.title;
      year = embedded.year;
      se = embedded.se;
      ep = embedded.ep;
    } else if (parts.length >= 3 && parts[1] !== "ep") {
      const meta = await within(getSourceMeta(type, id), 3500, null);
      if (meta) {
        title = meta.name || "";
        year = String(meta.year || meta.releaseInfo || "").slice(0, 4);
        if (type === "movie" && meta._movieStreamId) target = meta._movieStreamId;
      }
    }
  }

  let tmdbId = "";
  let imdbId = "";
  if (title) {
    tmdbId = await cached("find-tmdb-t:" + type + ":" + title + ":" + year, () => moviefoxCategories.findTmdbId({ title, year, type }), 300000) || "";
    if (tmdbId) {
      const tmdbInfo = await cached("resolve-tmdb:" + type + ":" + tmdbId, () => moviefoxCategories.resolveId(type, tmdbId), 300000);
      if (tmdbInfo) {
        imdbId = tmdbInfo.imdbId || "";
        altTitles = Array.isArray(tmdbInfo.altTitles) ? tmdbInfo.altTitles : [];
        if (tmdbInfo.title && tmdbInfo.title.toLowerCase() !== title.toLowerCase() && !altTitles.includes(tmdbInfo.title)) {
          altTitles.unshift(tmdbInfo.title);
        }
        if (!year && tmdbInfo.year) year = String(tmdbInfo.year).slice(0, 4);
      }
    }
  }

  return { target, info: { title, year, imdbId, tmdbId, altTitles }, se, ep };
}

async function runAllProviders({ type, id, info, se = 1, ep = 1, deadlineMs = STREAM_DEADLINE_MS, trackReport = false, skipSources = new Set(), extraTasks = [] }) {
  const effectiveMeta = { name: info.title, altTitles: info.altTitles || [], year: info.year, releaseInfo: info.year };
  const taskDefs = [...extraTasks];

  if (info.title) {
    taskDefs.push({ name: "MovieBox", tier: 1, run: () => moviebox.getStreams({ type, title: info.title, altTitles: info.altTitles, year: info.year, season: se, episode: ep }) });
    if (!skipSources.has("nnb")) {
      taskDefs.push({ name: "NetNaijaBox", tier: 1, run: () => matchSource("nnb", "NetNaijaBox", type, effectiveMeta, se, ep) });
    }
    if (!skipSources.has("p4u")) {
      taskDefs.push({ name: "Play4u", tier: 1, run: () => matchSource("p4u", "Play4u", type, effectiveMeta, se, ep) });
    }
    if (!skipSources.has("sflix")) {
      taskDefs.push({ name: "Sflix", tier: 1, run: () => sflix.searchAndResolve({ type, title: info.title, altTitles: info.altTitles, year: info.year, season: se, episode: ep }) });
    }
  }

  const allMovieFoxTasks = moviefoxServers.getAllTasks({
    type,
    imdbId: info.imdbId,
    tmdbId: info.tmdbId,
    title: info.title,
    altTitles: info.altTitles || [],
    year: info.year,
    season: se,
    episode: ep
  });
  taskDefs.push(...allMovieFoxTasks);

  if (id && process.env.PENGU_MANIFEST_URL && /^(?:tt|tmdb:)/.test(id)) {
    taskDefs.push({ name: "PenguPlay", tier: 1, run: () => penguplay.getStreams(type, id) });
  }

  const found = [];
  const report = [];

  await within(
    Promise.all(
      taskDefs.map(async (t) => {
        // Stagger Tier 2/3 slightly so fast Tier 1 APIs finish cleanly without socket congestion on Vercel
        const delayMs = t.tier === 3 ? 240 : t.tier === 2 ? 110 : 0;
        if (delayMs > 0) await sleep(delayMs);
        const started = Date.now();
        try {
          const rows = await t.run();
          const count = Array.isArray(rows) ? rows.length : 0;
          if (count) found.push(...rows);
          if (trackReport) report.push({ server: t.name, tier: t.tier || 1, status: count ? "ok" : "empty", count, ms: Date.now() - started });
        } catch (err) {
          if (trackReport) report.push({ server: t.name, tier: t.tier || 1, status: "error", count: 0, ms: Date.now() - started, error: err?.message || "failed" });
        }
      })
    ),
    deadlineMs,
    null
  );

  return { found: found.slice(), report };
}

async function collect(type, rawId) {
  const id = safeDecode(rawId);
  const parsed = parseStreamId(id);
  if (parsed && ["movie", "series"].includes(type)) {
    const info = await resolveMetadata(type, parsed);
    if (!info.title && !info.tmdbId && !info.imdbId) return [];
    const { found } = await runAllProviders({
      type,
      id,
      info,
      se: parsed.se,
      ep: parsed.ep,
      deadlineMs: STREAM_DEADLINE_MS,
      trackReport: false
    });
    return found;
  }

  // Handle sflix: / nnb: / p4u: category items AND cross-match ALL Provider.kt servers by title & TMDB ID!
  const src = id.split(":")[0];
  if (!Object.hasOwn(sources, src)) return [];

  const ctx = await resolveSourceItemContext(src, type, id);
  const nativeTask = {
    name: src === "sflix" ? "Sflix (Native)" : src === "nnb" ? "NetNaijaBox (Native)" : "Play4u (Native)",
    tier: 1,
    run: () =>
      (src === "sflix"
        ? sflix.resolveFromSflixId(ctx.target, { matchedTitle: ctx.info.title, matchScore: 100 })
        : sources[src][2](ctx.target)
      ).then((rows) =>
        (rows || []).map((r) => ({
          ...r,
          matchedTitle: r.matchedTitle || ctx.info.title || undefined,
          matchScore: r.matchScore || (ctx.info.title ? 100 : undefined)
        }))
      )
  };

  if (!ctx.info.title && !ctx.info.tmdbId) {
    return nativeTask.run().catch(() => []);
  }

  const { found } = await runAllProviders({
    type,
    id: ctx.info.tmdbId ? `tmdb:${type === "series" ? "series" : "movie"}:${ctx.info.tmdbId}${type === "series" ? `:${ctx.se}:${ctx.ep}` : ""}` : "",
    info: ctx.info,
    se: ctx.se,
    ep: ctx.ep,
    deadlineMs: STREAM_DEADLINE_MS,
    trackReport: false,
    skipSources: new Set([src]),
    extraTasks: [nativeTask]
  });
  return found;
}

function formatStreams(raw, type, id) {
  const seen = new Set();
  const ranked = [];

  for (const item of raw || []) {
    if (item?.stremioStream) {
      const stream = item.stremioStream;
      const key = stream.url || stream.infoHash;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      ranked.push({ score: qualityScore(stream.name || stream.title), stream });
      continue;
    }

    const url = String(item?.url || "").trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);

    const headers = item.headers || {};
    const quality = item.quality || "HD";
    const matchTag = item.matchedTitle ? `\n🎯 ${item.matchedTitle}${item.matchScore ? ` (${item.matchScore}%)` : ""}` : "";
    const streamObj = {
      name: `${item.server || item.provider || "MovieFox"}\n${quality}`,
      title: `${item.info || item.provider || "MovieFox"}${matchTag}`,
      url,
      behaviorHints: {
        ...(type === "series" ? { bingeGroup: `moviefox-${item.provider || "srv"}-${String(id).split(":")[0]}` } : {}),
        ...(Object.keys(headers).length ? { notWebReady: true, proxyHeaders: { request: headers } } : {})
      }
    };
    const mBonus = Math.min(40, Math.round((Number(item.matchScore) || 60) * 0.35));
    ranked.push({ score: qualityScore(quality) + mBonus, stream: streamObj });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.map((x) => x.stream);
}

builder.defineStreamHandler(async ({ type, id }) => {
  const decodedId = safeDecode(id);
  if (!manifest.types.includes(type)) return { streams: [] };
  if (type === "tv" && decodedId.startsWith("fox-live:")) {
    const stream = moviefoxCategories.liveStream(decodedId);
    return { streams: stream ? [stream] : [] };
  }

  const raw = await cached("streams:" + type + ":" + decodedId, () => within(collect(type, decodedId), HANDLER_DEADLINE_MS, []), 60000);
  const streams = formatStreams(raw, type, decodedId);
  return { streams, cacheMaxAge: streams.length ? 60 : 10 };
});

const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  if (!["GET", "HEAD"].includes(req.method)) return res.sendStatus(405);
  next();
});

app.get("/", (req, res) => {
  const proto = req.headers["x-forwarded-proto"] || (hosted ? "https" : "http");
  const base = `${proto}://${req.headers.host}`;
  res.type("text").send(
    `${manifest.name} v${manifest.version} is running.\n` +
    `Add in Nuvio / Stremio: ${base}/manifest.json\n` +
    `Health: ${base}/health\n` +
    `Servers Map: ${base}/servers\n` +
    `Live Debug: ${base}/debug?title=Pushpa&year=2021&type=movie`
  );
});

app.get("/health", (req, res) => {
  const srv = moviefoxServers.listConfiguredServers();
  res.json({
    ok: true,
    name: manifest.name,
    version: manifest.version,
    catalogs: catalogs.length,
    deadlineMs: STREAM_DEADLINE_MS,
    tmdbConfigured: moviefoxCategories.hasTmdbKey(),
    penguConfigured: Boolean(process.env.PENGU_MANIFEST_URL),
    serverCounts: {
      directApis: srv.directApis.length,
      dedicatedSites: srv.dedicatedSites.length,
      justplayUniqueSites: srv.justplayUniqueSites.length,
      extraWrappers: srv.extraWrappers.length
    }
  });
});

app.get("/servers", (req, res) => {
  res.json(moviefoxServers.listConfiguredServers());
});

app.get("/debug", async (req, res) => {
  const type = req.query.type === "series" ? "series" : "movie";
  const rawId = safeDecode(req.query.id || "");
  const titleParam = String(req.query.title || "").trim();
  const yearParam = String(req.query.year || "").trim();
  const se = Number(req.query.season || req.query.se) || 1;
  const ep = Number(req.query.episode || req.query.ep) || 1;

  let info = { title: titleParam, year: yearParam, imdbId: "", tmdbId: "", altTitles: [] };
  let parsed = null;
  let extraTasks = [];
  let skipSources = new Set();
  let effSe = se;
  let effEp = ep;

  if (rawId) {
    parsed = parseStreamId(rawId);
    if (parsed) {
      info = await resolveMetadata(type, parsed);
      effSe = parsed.se;
      effEp = parsed.ep;
    } else {
      const src = rawId.split(":")[0];
      if (Object.hasOwn(sources, src)) {
        const ctx = await resolveSourceItemContext(src, type, rawId);
        info = ctx.info;
        effSe = ctx.se;
        effEp = ctx.ep;
        skipSources.add(src);
        extraTasks.push({
          name: `${src} (Native)`,
          tier: 1,
          run: () => (src === "sflix" ? sflix.resolveFromSflixId(ctx.target, { matchedTitle: info.title, matchScore: 100 }) : sources[src][2](ctx.target))
        });
      }
    }
  } else if (titleParam) {
    info.tmdbId = await moviefoxCategories.findTmdbId({ title: titleParam, year: yearParam, type });
    if (info.tmdbId) {
      const tmdbInfo = await moviefoxCategories.resolveId(type, info.tmdbId);
      if (tmdbInfo?.altTitles) info.altTitles = tmdbInfo.altTitles;
      if (tmdbInfo?.imdbId) info.imdbId = tmdbInfo.imdbId;
    }
  }

  if (!info.title && !rawId) {
    return res.json({
      usage: "/debug?title=Pushpa&year=2021&type=movie OR /debug?id=tmdb:690957&type=movie OR /debug?id=sflix:movie:ID:SLUG&type=movie"
    });
  }

  const started = Date.now();
  const { found, report } = await runAllProviders({
    type,
    id: rawId,
    info,
    se: effSe,
    ep: effEp,
    deadlineMs: STREAM_DEADLINE_MS,
    trackReport: true,
    skipSources,
    extraTasks
  });

  const streams = formatStreams(found, type, rawId || info.tmdbId);
  report.sort((a, b) => b.count - a.count || a.ms - b.ms);
  res.json({
    ok: true,
    version: manifest.version,
    elapsedMs: Date.now() - started,
    resolved: info,
    totalStreams: streams.length,
    workingServers: report.filter((r) => r.count > 0),
    emptyOrSlowServers: report.filter((r) => r.count === 0),
    sampleStreams: streams.slice(0, 15)
  });
});

app.use(getRouter(builder.getInterface()));
app.use((e, req, res, next) => res.status(400).json({ error: "Invalid request" }));

module.exports = app;
