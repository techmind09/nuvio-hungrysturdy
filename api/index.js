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
const STREAM_DEADLINE_MS = hosted ? 11000 : 18000;
const HANDLER_DEADLINE_MS = hosted ? 14000 : 24000;

const catalogs = [...moviefoxCategories.catalogs];
if (!catalogs.length) throw new Error("No MovieFox catalogs loaded");

const manifest = {
  id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
  version: "1.14.0",
  name: hosted ? "MovieFox" : "MovieFox Local",
  logo: "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg",
  description: "MovieFox categories, live TV, sports & multi-server streams for Nuvio and Stremio.",
  types: ["movie", "series", "tv"],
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
  const { data } = await axios.get(`${CINEMETA_BASE}/meta/${cinemetaType}/${encodeURIComponent(id)}.json`, { timeout: 4500 });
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
  if (!manifest.types.includes(type)) return { meta: null };
  if (type === "tv" && id.startsWith("fox-live:")) return { meta: moviefoxCategories.liveMeta(id) };

  if (id.startsWith("tmdb:")) {
    const tmdbMeta = await cached("tmdb-meta:" + type + ":" + id, () => moviefoxCategories.fetchMeta(type, id).catch(() => null), 180000);
    if (tmdbMeta) return { meta: tmdbMeta };

    const tmdbNum = id.match(/^tmdb:(?:(?:movie|series):)?(\d+)$/)?.[1];
    if (tmdbNum) {
      const normalizedId = `tmdb:${type === "series" ? "series" : "movie"}:${tmdbNum}`;
      const cinemeta = await cached("cinemeta:" + type + ":" + normalizedId, () => fetchCinemeta(type, normalizedId).catch(() => null), 180000);
      if (cinemeta) return { meta: cinemeta };
    }
    return { meta: null };
  }

  if (/^tt\d+$/.test(id)) {
    const cinemeta = await cached("cinemeta:" + type + ":" + id, () => fetchCinemeta(type, id).catch(() => null), 180000);
    return { meta: cinemeta };
  }

  const m = await getSourceMeta(type, id);
  if (!m) return { meta: null };
  const { _movieStreamId, _livePayload, ...meta } = m;
  return { meta };
});

const norm = (x) => String(x || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

async function matchSource(src, type, meta, se, ep) {
  const [list, , resolve] = sources[src];
  const hits = await list(src === "nnb" ? "trending_movies" : src === "sflix" ? "featured" : "movies", type, { search: meta.name });
  const wanted = norm(meta.name);
  const hit = (hits || []).find((x) => {
    if (x.type !== type) return false;
    const candidate = norm(x.name);
    if (!candidate || !wanted) return false;
    if (candidate === wanted || candidate.includes(wanted) || wanted.includes(candidate)) return true;
    const a = new Set(candidate.match(/[\p{L}\p{N}]+/gu) || []);
    const b = (wanted.match(/[\p{L}\p{N}]+/gu) || []).filter((token) => token.length > 1);
    return b.length > 0 && b.every((token) => a.has(token));
  });
  if (!hit) return [];

  const m = await getSourceMeta(type, hit.id);
  const year = parseInt(meta.releaseInfo || meta.year, 10);
  if (!m || m.type !== type || (year && m.year && Math.abs(year - Number(m.year)) > 1)) return [];

  const sid =
    type === "movie"
      ? m._movieStreamId
      : m.videos?.find((v) => Number(v.season) === Number(se) && Number(v.episode) === Number(ep))?.id;

  return sid ? resolve(sid) : [];
}

function parseStreamId(id) {
  if (/^tt\d+(:\d+:\d+)?$/.test(id)) {
    const [imdb, se, ep] = id.split(":");
    return { kind: "imdb", imdbId: imdb, tmdbId: "", se: Number(se) || 1, ep: Number(ep) || 1 };
  }
  const tmdbTyped = id.match(/^tmdb:(?:movie|series):(\d+)(?::(\d+):(\d+))?$/);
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
    const [tmdbResolved, cinemetaResolved] = await Promise.all([
      cached("resolve-tmdb:" + type + ":" + parsed.tmdbId, () => moviefoxCategories.resolveId(type, parsed.tmdbId), 180000),
      cached(
        `cinemeta:${type}:tmdb:${type}:${parsed.tmdbId}`,
        () => fetchCinemeta(type, `tmdb:${type === "series" ? "series" : "movie"}:${parsed.tmdbId}`).catch(() => null),
        180000
      )
    ]);
    title = tmdbResolved?.title || cinemetaResolved?.name || "";
    year = String(tmdbResolved?.year || cinemetaResolved?.releaseInfo || cinemetaResolved?.year || "").slice(0, 4);
    imdbId = tmdbResolved?.imdbId || cinemetaResolved?.imdb_id || "";
  }

  return { title, year, imdbId, tmdbId };
}

async function collect(type, id) {
  const parsed = parseStreamId(id);
  if (parsed && ["movie", "series"].includes(type)) {
    const info = await resolveMetadata(type, parsed);
    if (!info.title && !info.tmdbId && !info.imdbId) return [];

    const effectiveMeta = { name: info.title, year: info.year, releaseInfo: info.year };
    const tasks = [];

    if (info.title) {
      tasks.push(
        moviebox.getStreams({ type, title: info.title, year: info.year, season: parsed.se, episode: parsed.ep }).catch(() => [])
      );

      for (const key of Object.keys(sources)) {
        tasks.push(matchSource(key, type, effectiveMeta, parsed.se, parsed.ep).catch(() => []));
      }

      tasks.push(
        moviefoxServers
          .getStreams({
            type,
            imdbId: info.imdbId,
            tmdbId: info.tmdbId,
            title: info.title,
            year: info.year,
            season: parsed.se,
            episode: parsed.ep
          })
          .catch(() => [])
      );
    }

    tasks.push(penguplay.getStreams(type, id).catch(() => []));

    const found = [];
    await within(
      Promise.all(
        tasks.map((p) =>
          p.then((rows) => {
            if (Array.isArray(rows) && rows.length) found.push(...rows);
          })
        )
      ),
      STREAM_DEADLINE_MS,
      null
    );
    return found.slice();
  }

  const src = String(id).split(":")[0];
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

builder.defineStreamHandler(async ({ type, id }) => {
  if (!manifest.types.includes(type)) return { streams: [] };
  if (type === "tv" && id.startsWith("fox-live:")) {
    const stream = moviefoxCategories.liveStream(id);
    return { streams: stream ? [stream] : [] };
  }

  const raw = await cached("streams:" + type + ":" + id, () => within(collect(type, id), HANDLER_DEADLINE_MS, []), 60000);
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
  return { streams: streams.map((x) => x.stream), cacheMaxAge: streams.length ? 60 : 15 };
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
  res.type("text").send(`${manifest.name} v${manifest.version} is running.\nAdd in Nuvio / Stremio: ${base}/manifest.json`);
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

app.use(getRouter(builder.getInterface()));
app.use((e, req, res, next) => res.status(400).json({ error: "Invalid request" }));

module.exports = app;

