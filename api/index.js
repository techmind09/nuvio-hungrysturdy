const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
const SOLUSERV_BASE = "https://apps.soluserv.es/stremio_catalog_plus/c.8e2ce47b1df7502fd7c8f45140d5eb89691d641a";

const sflix = require("../providers/sflix");
const netnaijabox = require("../providers/netnaijabox");
const play4u = require("../providers/play4u");
const moviefoxServers = require("../providers/moviefoxServers");
const moviebox = require("../providers/moviebox");
const moviefoxCategories = require("../providers/moviefoxCategories");

const hosted = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV || process.env.VERCEL_URL);
const allowedHosts = hosted ? new Set([
  "nuvio-hungrysturdy.vercel.app",
  "nuvio-hungrysturdy-cd4y.vercel.app",
  "moviefox-nuvio.vercel.app",
  process.env.VERCEL_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
  process.env.VERCEL_BRANCH_URL
].filter(Boolean)) : new Set(["127.0.0.1:7000"]);

const catalogs = [];
const soluservCatalogs = [];

const addSoluserv = (type, key, name, extra = [{ name: "skip" }]) =>
  soluservCatalogs.push({ type, id: "soluserv-" + key, name: "Soluserv · " + name, extra });

const sortLabels = {
  popular: "Popular",
  top: "Top Rated",
  recent: "Most Recent",
  fresh: "New This Year"
};

function addPlatform(code, label, types, sorts) {
  for (const type of types) {
    for (const sort of sorts) {
      const noun = type === "movie" ? "Movies" : "Series";
      addSoluserv(type, `provider_${code}_${sort}_cv24_9e1c0776f7`, `${label} · ${noun} · ${sortLabels[sort]}`);
    }
  }
}

[
  ["movie", "global_movie_in_theaters_50d_global_cv24_9e1c0776f7", "Movies · Now Playing · GLOBAL"],
  ["movie", "global_movie_popular_global_cv24_9e1c0776f7", "Movies · Popular · GLOBAL"],
  ["movie", "global_movie_top_global_cv24_9e1c0776f7", "Movies · Top Rated · GLOBAL"],
  ["series", "global_series_popular_global_cv24_9e1c0776f7", "Series · Popular · GLOBAL"],
  ["series", "global_series_top_global_cv24_9e1c0776f7", "Series · Top Rated · GLOBAL"],
  ["movie", "local_movie_in_theaters_50d_local_cv24_9e1c0776f7", "Movies · Now Playing · LOCAL"],
  ["movie", "local_movie_popular_local_cv24_9e1c0776f7", "Movies · Popular · LOCAL"],
  ["movie", "local_movie_top_local_cv24_9e1c0776f7", "Movies · Top Rated · LOCAL"],
  ["series", "global_series_new_recent_global_cv24_9e1c0776f7", "Series · New Releases · GLOBAL"],
  ["series", "asian_series_japanese_asian_cv24_9e1c0776f7", "Series · Japanese · Popular This Month · ASIAN WORLD"],
  ["series", "asian_series_chinese_asian_cv24_9e1c0776f7", "Series · Chinese · Popular This Month · ASIAN WORLD"],
  ["series", "asian_series_korean_asian_cv24_9e1c0776f7", "Series · Korean · Popular This Month · ASIAN WORLD"],
  ["series", "asian_series_korean_airing_week_asian_cv24_9e1c0776f7", "Series · Korean Series On Air · ASIAN WORLD"],
  ["movie", "anime_movie_now_playing_anime_cv24_9e1c0776f7", "Movies · Now Playing · ANIME"],
  ["movie", "anime_movie_recent_anime_cv24_9e1c0776f7", "Movies · Most Recent · ANIME"],
  ["movie", "anime_movie_popular_anime_cv24_9e1c0776f7", "Movies · Popular · ANIME"],
  ["movie", "anime_movie_top_anime_cv24_9e1c0776f7", "Movies · Top Rated · ANIME"],
  ["series", "anime_series_popular_anime_cv24_9e1c0776f7", "Series · Popular · ANIME"],
  ["series", "anime_series_top_anime_cv24_9e1c0776f7", "Series · Top Rated · ANIME"],
].forEach(([type, key, name]) => addSoluserv(type, key, name));

addPlatform("nfx", "Netflix", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("prv", "Amazon Prime Video", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("atv", "Apple TV", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("cru", "Crunchyroll", ["series"], ["popular", "top", "recent", "fresh"]);
addSoluserv("movie", "provider_cru_crunchyroll_best_movies_cv24_9e1c0776f7", "Crunchyroll · Best Movies");
addPlatform("p532", "aha", ["movie"], ["popular", "top", "recent"]);
addPlatform("p1898", "Amazon MX Player", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p2336", "JioHotstar", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p515", "MX Player", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p237", "Sony Liv", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p232", "Zee5", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p1968", "Crunchyroll Amazon Channel", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addSoluserv("movie", "community_marvel_studio_cv24_9e1c0776f7", "Movies · Marvel Studio");
addSoluserv("movie", "community_infantil_cv24_9e1c0776f7", "Movies · Infantil");
addSoluserv("series", "community_infantil_series_cv24_9e1c0776f7", "Series · Infantil series");

for (const sort of ["new_recent", "popular", "top"]) {
  addSoluserv(
    "series",
    `local_series_${sort}_local_cv24_9e1c0776f7`,
    `Series · ${sort === "new_recent" ? "New Releases" : sort === "popular" ? "Popular" : "Top Rated"} · LOCAL`
  );
}

addSoluserv("movie", "search_movie_cv24_9e1c0776f7", "Streaming Catalogs Plus", [{ name: "search", isRequired: true }]);
addSoluserv("series", "search_series_cv24_9e1c0776f7", "Streaming Catalogs Plus", [{ name: "search", isRequired: true }]);
addSoluserv("series", "last-videos", "Last videos");
addSoluserv("series", "calendar-videos", "Calendar videos");

const soluservPathById = new Map();
const soluservDisplayNameById = new Map();

soluservCatalogs.forEach((catalog, index) => {
  const alias = "s" + index;
  soluservPathById.set(alias, catalog.id.slice("soluserv-".length));
  soluservDisplayNameById.set(alias, catalog.name.replace(/^Soluserv · /, ""));
  catalog.id = alias;
  catalog.name = soluservDisplayNameById.get(alias);
  // Keep `extra` so Stremio/Nuvio passes `skip` / `search` properly
  if (!Array.isArray(catalog.extra)) {
    catalog.extra = [{ name: "skip" }];
  }
});

// MovieFox is the only catalog family exposed by this add-on.  The old
// Soluserv catalog registry is intentionally kept above for backwards
// compatibility with saved IDs, but it must never leak into the manifest.
soluservCatalogs.length = 0;
catalogs.push(...soluservCatalogs);
catalogs.push(...moviefoxCategories.catalogs);
if (!catalogs.length) throw Error("No MovieFox catalogs loaded");

const movieGenres = ["Action","Adventure","Animation","Comedy","Crime","Drama","Family","Fantasy","History","Horror","Mystery","Romance","Sci-Fi","Thriller","War"];
const seriesGenres = ["Action","Animation","Comedy","Crime","Drama","Family","Mystery","Reality","Sci-Fi","War"];
const browse = [
  ["mf-movies","movie","MovieFox Movies",[...movieGenres,"Music"]],
  ["sflix-movies","movie","Sflix Movies",movieGenres],
  ["mf-series","series","MovieFox Series",seriesGenres],
  ["sflix-series","series","Sflix Series",["Action","Adventure","Animation","Anime","Comedy","Crime","Drama","Family","Fantasy","History","Horror","Mystery","Reality","Romance","Sci-Fi","Thriller"]]
];
const legacy = {
  "mf-trending-movies":"nnb-trending_movies", "mf-popular-movies":"p4u-movies", "mf-in-cinema":"nnb-cinema",
  "mf-hindi-movies":"p4u-bollywood", "mf-south-movies":"nnb-south_indian","mf-hollywood-movies":"p4u-hollywood",
  "mf-punjabi-movies":"nnb-new_punjabi", "mf-bengali-movies":"nnb-new_bengali", "mf-action-movies":"p4u-action",
  "mf-horror-movies":"p4u-horror", "mf-comedy-movies":"p4u-comedy", "mf-romance-movies":"p4u-romance",
  "mf-top-series":"nnb-top_series", "mf-hindi-series":"nnb-indian_drama", "mf-anime-series":"nnb-anime",
  "mf-asian-drama":"nnb-asian_drama", "mf-turkish-drama":"nnb-turkish_drama", "mf-western-tv":"nnb-western_tv",
  "mf-reality-tv":"nnb-reality_tv", "mf-live-sports":"nnb-live"
};

const manifest = {
  id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
  version: "1.13.0",
  name: hosted ? "MovieFox" : "MovieFox Local",
  logo: "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg",
  description: "MovieFox categories, live TV and multi-server streams.",
  types: ["movie", "series", "tv"],
  resources: [
    "catalog",
    { name: "meta", types: ["movie", "series", "tv"], idPrefixes: ["tt", "tmdb:", "fox-live:"] },
    { name: "stream", types: ["movie", "series", "tv"], idPrefixes: ["tt", "tmdb:", "fox-live:"] }
  ],
  catalogs
};

const compactManifest = {
  ...manifest,
  catalogs: manifest.catalogs.map(c => ({ id: c.id, type: c.type }))
};
let compactManifestSerialization = true;
manifest.toJSON = () => {
  if (compactManifestSerialization) return compactManifest;
  const { toJSON, ...fullManifest } = manifest;
  return fullManifest;
};

const builder = new addonBuilder(manifest);
compactManifestSerialization = false;

const sources = {
  nnb: [(k,t,x)=>netnaijabox.fetchCategoryMetas(k,x), netnaijabox.getNetNaijaMeta, netnaijabox.resolveNetNaijaStreams],
  p4u: [(k,t,x)=>play4u.fetchPlay4uCatalog({...x,catKey:k,type:t}), play4u.getPlay4uMeta, play4u.resolvePlay4uStreams],
  sflix: [(k,t,x)=>sflix.fetchCategoryMetas(k,x), sflix.getSflixMeta, sflix.resolveFromSflixId]
};

const cache = new Map();
function cached(k, fn, ms = 300000) {
  const v = cache.get(k);
  if (v && v.exp > Date.now()) return v.p;
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  const p = Promise.resolve()
    .then(fn)
    .then(res => {
      if (Array.isArray(res) && res.length === 0) {
        cache.delete(k);
        return [];
      }
      return res;
    })
    .catch(e => {
      cache.delete(k);
      console.warn(e.code || "Provider unavailable");
      return null;
    });
  cache.set(k, { p, exp: Date.now() + ms });
  return p;
}

async function within(task, ms, fallback) {
  let timer;
  try {
    return await Promise.race([task, new Promise(r => { timer = setTimeout(r, ms, fallback); })]);
  } finally {
    clearTimeout(timer);
  }
}

let busy = 0;
const queue = [];
async function limited(fn) {
  if (queue.length >= 64) return [];
  if (busy >= 5) await new Promise(r => queue.push(r));
  busy++;
  try { return await fn(); } finally { busy--; queue.shift()?.(); }
}

function dedupeMetas(items, type) {
  const seen = new Set();
  const out = [];
  for (const m of items || []) {
    if (!m || m.type !== type || !m.id || !m.name) continue;
    const key = String(m.id).trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      ...m,
      poster: m.poster || m.background || undefined
    });
  }
  return out;
}

async function fetchSoluservCatalog(id, type, extra) {
  const path = id.slice("soluserv-".length);
  const params = new URLSearchParams();
  if (extra.search) params.set("search", String(extra.search).slice(0, 140));
  if (extra.genre) params.set("genre", String(extra.genre));
  if (Number(extra.skip) > 0) params.set("skip", String(Math.max(0, Math.floor(Number(extra.skip)))));

  const query = params.toString();
  const url = `${SOLUSERV_BASE}/catalog/${type}/${encodeURIComponent(path)}.json${query ? `?${query}` : ""}`;

  try {
    const { data } = await axios.get(url, { timeout: 9000 });
    if (Array.isArray(data?.metas) && data.metas.length) {
      return dedupeMetas(data.metas, type);
    }
  } catch (_) {}

  // Do NOT return Cinemeta popular here; otherwise every category shows identical posters.
  return [];
}

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  const search = String(extra.search || "").trim().slice(0, 140);
  const skip = Math.max(0, Math.floor(Number(extra.skip) || 0));
  if (skip > 5000) return { metas: [] };

  const requested = String(extra.genre || "").trim();
  const genre = requested === "All" ? "" : requested;

  if (Object.hasOwn(legacy, id)) {
    id = genre ? ("mf-" + (type === "movie" ? "movies" : "series")) : legacy[id];
  }

  const c = catalogs.find(item => item.id === id && item.type === type);
  if (!c) return { metas: [] };

  const rows = await cached(
    JSON.stringify([type, id, genre, search, skip]),
    () => limited(async () => {
      if (soluservPathById.has(id)) {
        return fetchSoluservCatalog("soluserv-" + soluservPathById.get(id), type, { skip, search, genre });
      }
      if (id.startsWith("fox-")) {
        return moviefoxCategories.fetchCatalog(id, type, skip);
      }
      return [];
    }),
    120000
  );

  const metas = dedupeMetas(rows, type);
  return { metas, cacheMaxAge: metas.length ? 120 : 15 };
});

function getMeta(type, id) {
  const src = id.split(":")[0];
  if (!Object.hasOwn(sources, src) || !manifest.types.includes(type)) return null;
  return cached("meta:" + type + ":" + id, () => sources[src][1](type, id), 120000);
}

async function getSoluservMeta(type, id) {
  const { data } = await axios.get(`${SOLUSERV_BASE}/meta/${type}/${encodeURIComponent(id)}.json`, { timeout: 9000 });
  return data?.meta || null;
}

builder.defineMetaHandler(async ({ type, id }) => {
  if (type === "tv" && id.startsWith("fox-live:")) return { meta: moviefoxCategories.liveMeta(id) };
  if (/^(tt\d+|tmdb:(movie|series):)/.test(id)) {
    const remote = await cached("soluserv-meta:" + type + ":" + id, () => getSoluservMeta(type, id).catch(() => null), 120000);
    if (remote) return { meta: remote };
    if (id.startsWith("tmdb:")) {
      const tmdb = await cached("tmdb-meta:" + type + ":" + id, () => moviefoxCategories.fetchMeta(type, id).catch(() => null), 120000);
      if (tmdb) return { meta: tmdb };
    }
  }
  const m = await getMeta(type, id);
  if (!m) return { meta: null };
  const { _movieStreamId, _livePayload, ...meta } = m;
  return { meta };
});

const norm = x => String(x || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

async function match(src, type, meta, se, ep) {
  const [list, , resolve] = sources[src];
  const hits = await list(src === "nnb" ? "trending_movies" : src === "sflix" ? "featured" : "movies", type, { search: meta.name });
  const wanted = norm(meta.name);
  const hit = hits.find(x => {
    if (x.type !== type) return false;
    const candidate = norm(x.name);
    if (!candidate || !wanted) return false;
    if (candidate === wanted || candidate.includes(wanted) || wanted.includes(candidate)) return true;
    const a = new Set(candidate.match(/[\p{L}\p{N}]+/gu) || []);
    const b = (wanted.match(/[\p{L}\p{N}]+/gu) || []).filter(token => token.length > 1);
    return b.length > 0 && b.every(token => a.has(token));
  });
  if (!hit) return [];
  const m = await getMeta(type, hit.id);
  const year = parseInt(meta.releaseInfo || meta.year);
  if (!m || m.type !== type || (year && m.year && Math.abs(year - Number(m.year)) > 1)) return [];
  const sid = type === "movie" ? m._movieStreamId : m.videos?.find(v => v.season === se && v.episode === ep)?.id;
  return sid ? resolve(sid) : [];
}

function parseStreamId(id) {
  if (/^tt\d+(:\d+:\d+)?$/.test(id)) {
    const [imdb, se, ep] = id.split(":");
    return { kind: "imdb", imdbId: imdb, tmdbId: "", se: Number(se) || 1, ep: Number(ep) || 1 };
  }
  const tmdbTyped = id.match(/^tmdb:(?:movie|series):(\d+)(?::(\d+):(\d+))?$/);
  if (tmdbTyped) {
    return { kind: "tmdb", imdbId: "", tmdbId: tmdbTyped[1], se: Number(tmdbTyped[2]) || 1, ep: Number(tmdbTyped[3]) || 1 };
  }
  const tmdbPlain = id.match(/^tmdb:(\d+)(?::(\d+):(\d+))?$/);
  if (tmdbPlain) {
    return { kind: "tmdb", imdbId: "", tmdbId: tmdbPlain[1], se: Number(tmdbPlain[2]) || 1, ep: Number(tmdbPlain[3]) || 1 };
  }
  return null;
}

async function collect(type, id) {
  const parsed = parseStreamId(id);
  if (parsed && ["movie", "series"].includes(type)) {
    let metaObj = null;
    if (parsed.imdbId) {
      metaObj = await axios
        .get(CINEMETA_BASE + "/meta/" + type + "/" + parsed.imdbId + ".json", { timeout: 6500 })
        .then(r => r.data?.meta || null)
        .catch(() => null);
    }

    const tmdbInfo = await moviefoxServers.resolveTmdbInfo({
      type,
      imdbId: parsed.imdbId,
      tmdbId: parsed.tmdbId,
      title: metaObj?.name || "",
      year: metaObj?.releaseInfo || metaObj?.year || ""
    });

    if (parsed.tmdbId) Object.assign(tmdbInfo, await moviefoxCategories.resolveId(type, parsed.tmdbId));

    // Cinemeta fallback: Nuvio sends TMDB IDs, and hosted Vercel may not have a TMDB key.
    if (parsed.tmdbId && !tmdbInfo.title) {
      const cinemetaType = type === "series" ? "series" : "movie";
      const cinemetaId = `tmdb:${cinemetaType}:${parsed.tmdbId}`;
      const fallbackMeta = await axios
        .get(CINEMETA_BASE + "/meta/" + cinemetaType + "/" + encodeURIComponent(cinemetaId) + ".json", { timeout: 6500 })
        .then(r => r.data?.meta || null)
        .catch(() => null);
      if (fallbackMeta) {
        tmdbInfo.title = fallbackMeta.name || fallbackMeta.title || "";
        tmdbInfo.year = fallbackMeta.releaseInfo || fallbackMeta.year || "";
        tmdbInfo.imdbId = tmdbInfo.imdbId || fallbackMeta.imdb_id || "";
      }
    }

    const title = metaObj?.name || tmdbInfo.title;
    const year = metaObj?.releaseInfo || metaObj?.year || tmdbInfo.year;
    if (!title && !tmdbInfo.tmdbId && !tmdbInfo.imdbId) return [];

    const effectiveMeta = metaObj || { name: title, year };
    const tasks = [];

    if (title) {
      tasks.push(
        ...Object.keys(sources).map(k => match(k, type, effectiveMeta, parsed.se, parsed.ep).catch(() => []))
      );
    }

    tasks.push(
      moviefoxServers.getStreams({
        type,
        imdbId: tmdbInfo.imdbId || parsed.imdbId,
        tmdbId: tmdbInfo.tmdbId || parsed.tmdbId,
        title,
        year,
        season: parsed.se,
        episode: parsed.ep
      }).catch(() => [])
    );

    // Collect the signed MovieBox API separately so slow site resolvers do not
    // hold back its playable links when the overall stream deadline expires.
    if (title) {
      tasks.push(moviebox.getStreams({ type, title, year, season: parsed.se, episode: parsed.ep }).catch(() => []));
    }

    const found = [];
    await within(Promise.all(tasks.map(p => p.then(rows => { if (Array.isArray(rows)) found.push(...rows); }))), 18500, null);
    return found.slice();
  }

  const src = id.split(":")[0];
  if (!Object.hasOwn(sources, src)) return [];
  let target = id;
  if (type === "movie" && (src === "p4u" || src === "sflix")) {
    const m = await getMeta(type, id);
    target = m?._movieStreamId || (src === "sflix" ? id : null);
  }
  return target ? sources[src][2](target) : [];
}

builder.defineStreamHandler(async ({ type, id }) => {
  if (!manifest.types.includes(type)) return { streams: [] };
  if (type === "tv" && id.startsWith("fox-live:")) {
    const stream = moviefoxCategories.liveStream(id);
    return { streams: stream ? [stream] : [] };
  }
  const raw = await cached("streams:" + type + ":" + id, () => within(collect(type, id), 26000, []), 60000);
  const seen = new Set();
  const streams = [];
  for (const item of raw || []) {
    if (item?.stremioStream) {
      const stream = item.stremioStream;
      const key = stream.url || stream.infoHash;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      streams.push(stream);
      continue;
    }
    if (!/^https?:\/\//i.test(item?.url) || seen.has(item.url)) continue;
    seen.add(item.url);
    const headers = item.headers || {};
    streams.push({
      name: (item.server || item.provider || "MovieFox") + "\n" + (item.quality || "HD"),
      title: item.info || item.provider || "MovieFox",
      url: item.url,
      behaviorHints: Object.keys(headers).length ? { notWebReady: true, proxyHeaders: { request: headers } } : {}
    });
  }
  return { streams, cacheMaxAge: 30 };
});

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  const { host, origin } = req.headers;
  if (!allowedHosts.has(host)) return res.sendStatus(403);
  const self = (hosted ? "https://" : "http://") + host;
  if (origin && origin !== "https://web.stremio.com" && origin !== self) return res.sendStatus(403);
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) return res.sendStatus(405);
  next();
});
app.get("/", (req, res) => {
  const base = (hosted ? "https://" : "http://") + req.headers.host;
  res.type("text").send(manifest.name + " is running. Add " + base + "/manifest.json in Stremio Web.");
});
app.use(getRouter(builder.getInterface()));
app.use((e, req, res, next) => res.status(400).json({ error: "Invalid request" }));
module.exports = app;
