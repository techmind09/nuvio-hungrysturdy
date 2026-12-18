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

const hosted = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV || process.env.VERCEL_URL);
const STREAM_DEADLINE_MS = hosted ? 8200 : 15000;
const HANDLER_DEADLINE_MS = hosted ? 9200 : 18000;

const catalogs = [...moviefoxCategories.catalogs];
if (!catalogs.length) throw new Error("No MovieFox catalogs loaded");

const manifest = {
  id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
  version: "1.15.0",
  name: hosted ? "MovieFox" : "MovieFox Local",
  logo: "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg",
  description: "MovieFox categories, live TV, sports & multi-server streams for Nuvio and Stremio.",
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
  return cached("meta:" + type + ":" + id, () => sources[src][1](type, id), 120000);
}

builder.defineMetaHandler(async ({ type, id }) => {
  const decodedId = decodeURIComponent(String(id || ""));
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
      if (info?.title) {
        return { meta: { id: decodedId, type, name: info.title, releaseInfo: info.year || undefined } };
      }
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

const norm = (x) => String(x || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

async function matchSource(src, type, meta, se, ep) {
  const [list, , resolve] = sources[src];
  const catKey = src === "nnb" ? "trending_movies" : src === "sflix" ? "featured" : "movies";
  let hits = await list(catKey, type, { search: meta.name });
  if ((!hits || !hits.length) && meta.name.includes(":")) {
    hits = await list(catKey, type, { search: meta.name.split(":")[0].trim() });
  }
  const wanted = norm(meta.name);
  const shortWanted = norm(meta.name.split(":")[0]);
  const hit = (hits || []).find((x) => {
    if (x.type !== type) return false;
    const candidate = norm(x.name);
    if (!candidate || !wanted) return false;
    if (candidate === wanted || candidate.includes(wanted) || wanted.includes(candidate)) return true;
    if (shortWanted && shortWanted.length >= 4 && (candidate === shortWanted || candidate.includes(shortWanted))) return true;
    const a = new Set(candidate.match(/[\p{L}\p{N}]+/gu) || []);
    const b = (wanted.match(/[\p{L}\p{N}]+/gu) || []).filter((token) => token.length > 1);
    return b.length > 0 && b.every((token) => a.has(token));
  });
  if (!hit) return [];

  const m = await getSourceMeta(type, hit.id);
  const year = parseInt(meta.releaseInfo || meta.year, 10);
  if (!m || m.type !== type || (year && m.year && Math.abs(year - Number(m.year)) > 2)) return [];

  const sid =
    type === "movie"
      ? m._movieStreamId
      : m.videos?.find((v) => Number(v.season) === Number(se) && Number(v.episode) === Number(ep))?.id;

  return sid ? resolve(sid) : [];
}

function parseStreamId(rawId) {
  const id = decodeURIComponent(String(rawId || "")).trim();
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
  const tmdbId = parsed.tmdbId || "";

  if (parsed.imdbId) {
    const metaObj = await cached("cinemeta:" + type + ":" + parsed.imdbId, () => fetchCinemeta(type, parsed.imdbId).catch(() => null), 180000);
    if (metaObj) {
      title = metaObj.name || "";
      year = String(metaObj.releaseInfo || metaObj.year || "").slice(0, 4);
    }
  } else if (parsed.tmdbId) {
    const tmdbResolved = await cached(
      "resolve-tmdb:" + type + ":" + parsed.tmdbId,
      () => moviefoxCategories.resolveId(type, parsed.tmdbId),
      180000
    );
    title = tmdbResolved?.title || "";
    year = String(tmdbResolved?.year || "").slice(0, 4);
    imdbId = tmdbResolved?.imdbId || "";

    if (!title && imdbId) {
      const metaObj = await cached("cinemeta:" + type + ":" + imdbId, () => fetchCinemeta(type, imdbId).catch(() => null), 180000);
      if (metaObj) {
        title = metaObj.name || "";
        year = year || String(metaObj.releaseInfo || metaObj.year || "").slice(0, 4);
      }
    }
  }

  return { title, year, imdbId, tmdbId };
}

async function runAllProviders({ type, id, info, se = 1, ep = 1, deadlineMs = STREAM_DEADLINE_MS, trackReport = false }) {
  const effectiveMeta = { name: info.title, year: info.year, releaseInfo: info.year };
  const taskDefs = [];

  if (info.title) {
    taskDefs.push({
      name: "MovieBox",
      run: () => moviebox.getStreams({ type, title: info.title, year: info.year, season: se, episode: ep })
    });
    taskDefs.push({
      name: "NetNaijaBox",
      run: () => matchSource("nnb", type, effectiveMeta, se, ep)
    });
    taskDefs.push({
      name: "Play4u",
      run: () => matchSource("p4u", type, effectiveMeta, se, ep)
    });
    taskDefs.push({
      name: "Sflix",
      run: () => matchSource("sflix", type, effectiveMeta, se, ep)
    });

    // EVERY site server runs as its own independent top-level task!
    // One slow/blocked site can NEVER block fast servers from pushing streams.
    const siteTasks = moviefoxServers.getAllTasks({
      type,
      imdbId: info.imdbId,
      tmdbId: info.tmdbId,
      title: info.title,
      year: info.year,
      season: se,
      episode: ep
    });
    taskDefs.push(...siteTasks);
  }

  if (id && process.env.PENGU_MANIFEST_URL) {
    taskDefs.push({
      name: "PenguPlay",
      run: () => penguplay.getStreams(type, id)
    });
  }

  const found = [];
  const report = [];

  await within(
    Promise.all(
      taskDefs.map(async (t) => {
        const started = Date.now();
        try {
          const rows = await t.run();
          const count = Array.isArray(rows) ? rows.length : 0;
          if (count) found.push(...rows);
          if (trackReport) report.push({ server: t.name, status: count ? "ok" : "empty", count, ms: Date.now() - started });
        } catch (err) {
          if (trackReport) report.push({ server: t.name, status: "error", count: 0, ms: Date.now() - started, error: err?.message || "failed" });
        }
      })
    ),
    deadlineMs,
    null
  );

  return { found: found.slice(), report };
}

async function collect(type, rawId) {
  const id = decodeURIComponent(String(rawId || ""));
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

  const src = id.split(":")[0];
  if (!Object.hasOwn(sources, src)) return [];

  let target = id;
  if (type === "movie" && (src === "p4u" || src === "sflix" || src === "nnb") && id.split(":").length <= 4) {
    const m = await getSourceMeta(type, id);
    target = m?._movieStreamId || id;
  }
  return target ? sources[src][2](target) : [];
}

function qualityScore(q = "") {
  const s = String(q).toLowerCase();
  if (s.includes("2160") || s.includes("4k")) return 400;
  if (s.includes("1440")) return 300;
  if (s.includes("1080")) return 200;
  if (s.includes("720")) return 100;
  if (s.includes("hd") || s.includes("auto")) return 80;
  return 50;
}

function formatStreams(raw) {
  const seen = new Set();
  const streams = [];

  for (const item of raw || []) {
    if (item?.stremioStream) {
      const stream = item.stremioStream;
      const key = stream.url || stream.infoHash;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      streams.push({ _score: qualityScore(stream.name || stream.title), stream });
      continue;
    }

    if (!/^https?:\/\//i.test(item?.url || "") || seen.has(item.url)) continue;
    seen.add(item.url);

    const headers = item.headers || {};
    const quality = item.quality || "HD";
    const streamObj = {
      name: `${item.server || item.provider || "MovieFox"}\n${quality}`,
      title: item.info || item.provider || "MovieFox",
      url: item.url
    };
    if (Object.keys(headers).length) {
      streamObj.behaviorHints = { notWebReady: true, proxyHeaders: { request: headers } };
    }
    streams.push({ _score: qualityScore(quality), stream: streamObj });
  }

  streams.sort((a, b) => b._score - a._score);
  return streams.map((x) => x.stream);
}

builder.defineStreamHandler(async ({ type, id }) => {
  const decodedId = decodeURIComponent(String(id || ""));
  if (!manifest.types.includes(type)) return { streams: [] };
  if (type === "tv" && decodedId.startsWith("fox-live:")) {
    const stream = moviefoxCategories.liveStream(decodedId);
    return { streams: stream ? [stream] : [] };
  }

  const raw = await cached("streams:" + type + ":" + decodedId, () => within(collect(type, decodedId), HANDLER_DEADLINE_MS, []), 60000);
  const streams = formatStreams(raw);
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
    `Servers: ${base}/servers\n` +
    `Live Debug: ${base}/debug?title=Pushpa&type=movie`
  );
});

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    name: manifest.name,
    version: manifest.version,
    catalogs: catalogs.length,
    tmdbConfigured: Boolean(process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY),
    penguConfigured: Boolean(process.env.PENGU_MANIFEST_URL)
  });
});

app.get("/servers", (req, res) => {
  res.json(moviefoxServers.listConfiguredServers());
});

app.get("/debug", async (req, res) => {
  const type = req.query.type === "series" ? "series" : "movie";
  const rawId = String(req.query.id || "").trim();
  const titleParam = String(req.query.title || "").trim();
  const yearParam = String(req.query.year || "").trim();
  const se = Number(req.query.season || req.query.se) || 1;
  const ep = Number(req.query.episode || req.query.ep) || 1;

  let info = { title: titleParam, year: yearParam, imdbId: "", tmdbId: "" };
  let parsed = null;
  if (rawId) {
    parsed = parseStreamId(rawId);
    if (parsed) {
      info = await resolveMetadata(type, parsed);
    }
  }
  if (!info.title && !rawId) {
    return res.json({
      usage: "/debug?title=Inception&year=2010&type=movie OR /debug?id=tt1375666&type=movie OR /debug?id=tmdb:27205&type=movie"
    });
  }

  const started = Date.now();
  const { found, report } = await runAllProviders({
    type,
    id: rawId,
    info,
    se: parsed?.se || se,
    ep: parsed?.ep || ep,
    deadlineMs: STREAM_DEADLINE_MS,
    trackReport: true
  });

  const streams = formatStreams(found);
  report.sort((a, b) => b.count - a.count || a.ms - b.ms);
  res.json({
    ok: true,
    elapsedMs: Date.now() - started,
    tmdbConfigured: Boolean(process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY),
    resolved: info,
    totalStreams: streams.length,
    workingServers: report.filter((r) => r.count > 0),
    otherServersCount: report.filter((r) => r.count === 0).length,
    sampleStreams: streams.slice(0, 10)
  });
});

app.use(getRouter(builder.getInterface()));
app.use((e, req, res, next) => res.status(400).json({ error: "Invalid request" }));

module.exports = app;

