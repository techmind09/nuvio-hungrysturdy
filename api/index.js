const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

function safeRequire(relPath) {
  try {
    return require(relPath);
  } catch {
    return null;
  }
}

const sflix = safeRequire("../providers/sflix");
const netnaijabox = safeRequire("../providers/netnaijabox");
const play4u = safeRequire("../providers/play4u");
const uhdMovies = safeRequire("../providers/uhdmovies");
const streamPlay = safeRequire("../providers/streamplay");
const streamHubOne = safeRequire("../providers/streamhubone");
const movieBox = safeRequire("../providers/moviebox");
const netNaija = safeRequire("../providers/netnaija");

const hosted = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV || process.env.VERCEL_URL);
const allowedHosts = hosted
  ? new Set(
      [
        "nuvio-hungrysturdy.vercel.app",
        "nuvio-hungrysturdy-cd4y.vercel.app",
        "moviefox-nuvio.vercel.app",
        process.env.VERCEL_URL,
        process.env.VERCEL_PROJECT_PRODUCTION_URL,
        process.env.VERCEL_BRANCH_URL
      ].filter(Boolean)
    )
  : new Set(["127.0.0.1:7000"]);

const MOVIE_GENRES = [
  "All",
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Drama",
  "Family",
  "Fantasy",
  "History",
  "Horror",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Thriller",
  "War"
];

const SERIES_GENRES = [
  "All",
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Drama",
  "Family",
  "Fantasy",
  "Horror",
  "Mystery",
  "Reality",
  "Sci-Fi",
  "Thriller"
];

const catalogs = [
  // --- MOVIEFOX CATEGORIES + GENRES ---
  {
    type: "movie",
    id: "mf-trending-movies",
    name: "MovieFox Trending Movies",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }, { name: "search" }]
  },
  {
    type: "movie",
    id: "mf-popular-movies",
    name: "MovieFox Popular Movies",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-in-cinema",
    name: "MovieFox In Cinema",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-hindi-movies",
    name: "MovieFox Hindi & Bollywood",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-south-movies",
    name: "MovieFox South Indian",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-hollywood-movies",
    name: "MovieFox Hollywood",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-punjabi-movies",
    name: "MovieFox Punjabi",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-bengali-movies",
    name: "MovieFox Bengali",
    extra: [{ name: "genre", isRequired: false, options: MOVIE_GENRES }, { name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-action-movies",
    name: "MovieFox Action & Thriller",
    extra: [{ name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-horror-movies",
    name: "MovieFox Horror & Mystery",
    extra: [{ name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-comedy-movies",
    name: "MovieFox Comedy",
    extra: [{ name: "skip" }]
  },
  {
    type: "movie",
    id: "mf-romance-movies",
    name: "MovieFox Romance & Drama",
    extra: [{ name: "skip" }]
  },
  {
    type: "series",
    id: "mf-top-series",
    name: "MovieFox Top Series",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }, { name: "search" }]
  },
  {
    type: "series",
    id: "mf-hindi-series",
    name: "MovieFox Hindi & Indian Drama",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }]
  },
  {
    type: "series",
    id: "mf-anime-series",
    name: "MovieFox Top Anime",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }]
  },
  {
    type: "series",
    id: "mf-asian-drama",
    name: "MovieFox K-Drama & Asian",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }]
  },
  {
    type: "series",
    id: "mf-turkish-drama",
    name: "MovieFox Turkish Drama",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }]
  },
  {
    type: "series",
    id: "mf-western-tv",
    name: "MovieFox Western TV",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }]
  },
  {
    type: "series",
    id: "mf-reality-tv",
    name: "MovieFox Reality & Short TV",
    extra: [{ name: "genre", isRequired: false, options: SERIES_GENRES }, { name: "skip" }]
  },
  {
    type: "tv",
    id: "mf-live-sports",
    name: "MovieFox Live Sports",
    extra: []
  },

  // --- SFLIX CATEGORIES ---
  ...(sflix?.SFLIX_CATEGORIES
    ? Object.entries(sflix.SFLIX_CATEGORIES).map(([key, cfg]) => ({
        type: cfg.type,
        id: `sflix-${key}`,
        name: cfg.label,
        extra: [{ name: "skip" }, { name: "search" }]
      }))
    : [])
];

const prefixes = ["nnb:", "p4u:", "sflix:"];

const manifest = {
  id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
  version: "1.9.0",
  name: "MovieFox",
  description: "MovieFox & Sflix categories, genres, metadata, and multi-server streams",
  types: ["movie", "series", "tv"],
  resources: [
    "catalog",
    { name: "meta", types: ["movie", "series", "tv"], idPrefixes: prefixes },
    { name: "stream", types: ["movie", "series", "tv"], idPrefixes: [...prefixes, "tt"] }
  ],
  catalogs
};

const builder = new addonBuilder(manifest);

const cache = new Map();
function cached(k, fn, ms = 180000) {
  const v = cache.get(k);
  if (v && v.exp > Date.now()) return v.p;
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  const p = Promise.resolve()
    .then(fn)
    .catch(() => null);
  cache.set(k, { p, exp: Date.now() + ms });
  return p;
}

async function within(task, ms, fallback) {
  let timer;
  try {
    return await Promise.race([task, new Promise((r) => (timer = setTimeout(r, ms, fallback)))]);
  } finally {
    clearTimeout(timer);
  }
}

async function firstNonEmpty(tasks, timeoutMs = 8500) {
  const wrapped = tasks.map((fn) => within(Promise.resolve().then(fn).catch(() => []), timeoutMs, []));
  const settled = await Promise.allSettled(wrapped);
  for (const r of settled) {
    if (r.status === "fulfilled" && Array.isArray(r.value) && r.value.length > 0) {
      return r.value;
    }
  }
  return [];
}

function genreToPlay4uKey(genre) {
  const g = String(genre || "").toLowerCase();
  if (g === "sci-fi") return "scifi";
  return g;
}

function genreToSflixKey(genre, type) {
  const g = String(genre || "").toLowerCase();
  if (g === "action" || g === "thriller") return "action_thriller";
  if (g === "animation") return "anime";
  return type === "series" ? "top_series" : "popular_movies";
}

async function loadMovieFoxCatalog(id, type, { genre, search, skip }) {
  const sid = String(id || "");
  const ctx = { search, skip };

  if (sid.startsWith("sflix-") && sflix?.fetchCategoryMetas) {
    const key = sid.replace(/^sflix-/, "");
    return within(sflix.fetchCategoryMetas(key, ctx), 8500, []);
  }

  const hasGenre = genre && genre !== "All" && !search;
  if (hasGenre) {
    const p4uKey = genreToPlay4uKey(genre);
    const sfKey = genreToSflixKey(genre, type);
    const genreTasks = [];
    if (play4u?.fetchPlay4uCatalog && play4u.PLAY4U_CATEGORIES?.some((c) => c.key === p4uKey)) {
      genreTasks.push(() => play4u.fetchPlay4uCatalog({ ...ctx, catKey: p4uKey, type }));
    }
    if (sflix?.fetchCategoryMetas) {
      genreTasks.push(() => sflix.fetchCategoryMetas(sfKey, ctx));
    }
    const gRes = await firstNonEmpty(genreTasks, 8500);
    if (gRes.length) return gRes;
  }

  switch (sid) {
    case "mf-trending-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "latest", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("trending", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("trending_movies", ctx)
      ]);

    case "mf-popular-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "movies", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("popular_movies", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("trending_movies", ctx)
      ]);

    case "mf-in-cinema":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("cinema", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("cinema", ctx),
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "latest", type: "movie" })
      ]);

    case "mf-hindi-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "bollywood", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("bollywood", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("hindi_dub_movies", ctx)
      ]);

    case "mf-south-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "tollywood", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("south_indian", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("south_indian", ctx)
      ]);

    case "mf-hollywood-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "hollywood", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("hollywood", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("hollywood", ctx)
      ]);

    case "mf-punjabi-movies":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("punjabi", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("new_punjabi", ctx)
      ]);

    case "mf-bengali-movies":
      return firstNonEmpty([
        () => netnaijabox?.fetchCategoryMetas?.("new_bengali", ctx),
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "movies", type: "movie" })
      ]);

    case "mf-action-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "action", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("action_thriller", ctx)
      ]);

    case "mf-horror-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "horror", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("popular_movies", ctx)
      ]);

    case "mf-comedy-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "comedy", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("popular_movies", ctx)
      ]);

    case "mf-romance-movies":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "romance", type: "movie" }),
        () => sflix?.fetchCategoryMetas?.("popular_movies", ctx)
      ]);

    case "mf-top-series":
      return firstNonEmpty([
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "series", type: "series" }),
        () => sflix?.fetchCategoryMetas?.("top_series", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("top_series", ctx)
      ]);

    case "mf-hindi-series":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("indian_drama", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("hindi_dub_series", ctx),
        () => play4u?.fetchPlay4uCatalog?.({ ...ctx, catKey: "series", type: "series" })
      ]);

    case "mf-anime-series":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("anime", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("anime", ctx)
      ]);

    case "mf-asian-drama":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("kdrama", ctx),
        () => sflix?.fetchCategoryMetas?.("cdrama", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("asian_drama", ctx)
      ]);

    case "mf-turkish-drama":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("turkish_drama", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("turkish_drama", ctx)
      ]);

    case "mf-western-tv":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("western_tv", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("western_tv", ctx)
      ]);

    case "mf-reality-tv":
      return firstNonEmpty([
        () => sflix?.fetchCategoryMetas?.("short_tv", ctx),
        () => netnaijabox?.fetchCategoryMetas?.("reality_tv", ctx)
      ]);

    case "mf-live-sports":
      return netnaijabox?.fetchCategoryMetas ? within(netnaijabox.fetchCategoryMetas("live", ctx), 8500, []) : [];

    default:
      return [];
  }
}

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  const cat = catalogs.find((c) => c.id === id && c.type === type);
  if (!cat) return { metas: [] };
  const genre = String(extra.genre || "").trim();
  const search = String(extra.search || "").trim().slice(0, 140);
  const skip = Math.max(0, Math.floor(Number(extra.skip) || 0));
  if (skip > 5000) return { metas: [] };

  const rows = await cached(
    JSON.stringify([type, id, genre, search, skip]),
    () => loadMovieFoxCatalog(id, type, { genre, search, skip }),
    type === "tv" ? 60000 : 180000
  );
  const metas = (rows || []).filter((m) => m && m.type === type && m.id && m.name);
  return { metas, cacheMaxAge: metas.length ? 180 : 15 };
});

builder.defineMetaHandler(async ({ type, id }) => {
  const sid = String(id || "");
  if (!manifest.types.includes(type)) return { meta: null };

  const m = await cached(
    "meta:" + type + ":" + sid,
    async () => {
      if (sid.startsWith("nnb:") && netnaijabox?.getNetNaijaMeta) return netnaijabox.getNetNaijaMeta(type, sid);
      if (sid.startsWith("p4u:") && play4u?.getPlay4uMeta) return play4u.getPlay4uMeta(type, sid);
      if (sid.startsWith("sflix:") && sflix?.getSflixMeta) return sflix.getSflixMeta(type, sid);
      return null;
    },
    120000
  );

  if (!m) return { meta: null };
  const { _movieStreamId, _livePayload, ...meta } = m;
  return { meta };
});

const norm = (x) =>
  String(x || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

async function resolveProviderForTitle(providerMod, metaFn, streamFn, searchFn, searchKey, type, meta, se, ep) {
  if (!providerMod || typeof streamFn !== "function") return [];
  const hits = typeof searchFn === "function" ? await searchFn(searchKey, { search: meta.name }) : [];
  const hit =
    (Array.isArray(hits) ? hits.find((x) => x && norm(x.name) === norm(meta.name)) : null) ||
    (Array.isArray(hits) ? hits[0] : null);

  if (hit && typeof metaFn === "function") {
    const full = await metaFn(hit.type || type, hit.id);
    const target =
      type === "movie"
        ? full?._movieStreamId || hit.id
        : full?.videos?.find((v) => v.season === se && v.episode === ep)?.id || full?.videos?.[0]?.id;
    if (target) {
      const out = await streamFn(target);
      if (Array.isArray(out) && out.length) return out;
    }
  }

  return [];
}

async function collectAllServers(type, id) {
  const sid = String(id || "");
  const allTasks = [];

  if (sid.startsWith("nnb:")) {
    if (netnaijabox?.resolveNetNaijaStreams) allTasks.push(netnaijabox.resolveNetNaijaStreams(sid));
  } else if (sid.startsWith("p4u:")) {
    if (play4u?.resolvePlay4uStreams) allTasks.push(play4u.resolvePlay4uStreams(sid));
  } else if (sid.startsWith("sflix:")) {
    if (sflix?.resolveFromSflixId) allTasks.push(sflix.resolveFromSflixId(sid));
  }

  let title = "";
  let year = "";
  let imdbId = "";
  let se = 1;
  let ep = 1;

  if (/^tt\d+(:\d+:\d+)?$/.test(sid)) {
    const parts = sid.split(":");
    imdbId = parts[0];
    se = Number(parts[1]) || 1;
    ep = Number(parts[2]) || 1;
    const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${imdbId}.json`, { timeout: 6500 });
    title = data?.meta?.name || "";
    year = data?.meta?.year ? String(data.meta.year).split("–")[0] : "";
  } else if (sid.startsWith("nnb:") || sid.startsWith("p4u:") || sid.startsWith("sflix:")) {
    const m = await (sid.startsWith("nnb:")
      ? netnaijabox?.getNetNaijaMeta?.(type, sid)
      : sid.startsWith("p4u:")
      ? play4u?.getPlay4uMeta?.(type, sid)
      : sflix?.getSflixMeta?.(type, sid));
    title = m?.name || "";
    year = m?.year ? String(m.year) : "";
    se = m?.videos?.[0]?.season || 1;
    ep = m?.videos?.[0]?.episode || 1;
  }

  if (title) {
    const metaCtx = { type, imdbId, title, year, season: se, episode: ep };

    if (!sid.startsWith("nnb:") && netnaijabox?.resolveNetNaijaStreams) {
      allTasks.push(
        resolveProviderForTitle(
          netnaijabox,
          netnaijabox.getNetNaijaMeta,
          netnaijabox.resolveNetNaijaStreams,
          netnaijabox.fetchCategoryMetas,
          "trending_movies",
          type,
          { name: title },
          se,
          ep
        )
      );
    }
    if (!sid.startsWith("p4u:") && play4u?.resolvePlay4uStreams) {
      allTasks.push(
        resolveProviderForTitle(
          play4u,
          play4u.getPlay4uMeta,
          play4u.resolvePlay4uStreams,
          (k, x) => play4u.fetchPlay4uCatalog({ ...x, catKey: k, type }),
          "latest",
          type,
          { name: title },
          se,
          ep
        )
      );
    }
    if (!sid.startsWith("sflix:") && sflix?.resolveFromSflixId) {
      allTasks.push(
        resolveProviderForTitle(
          sflix,
          sflix.getSflixMeta,
          sflix.resolveFromSflixId,
          sflix.fetchCategoryMetas,
          "featured",
          type,
          { name: title },
          se,
          ep
        )
      );
    }

    const extraMods = [uhdMovies, streamPlay, streamHubOne, movieBox, netNaija].filter((m) => typeof m?.getStreams === "function");
    for (const mod of extraMods) {
      allTasks.push(mod.getStreams(metaCtx));
    }
  }

  const found = [];
  await within(
    Promise.allSettled(allTasks).then((settled) => {
      for (const r of settled) {
        if (r.status === "fulfilled" && Array.isArray(r.value)) {
          found.push(...r.value);
        }
      }
    }),
    18000,
    null
  );
  return found;
}

builder.defineStreamHandler(async ({ type, id }) => {
  if (!manifest.types.includes(type)) return { streams: [] };
  const raw = await cached("streams:" + type + ":" + id, () => within(collectAllServers(type, id), 22000, []), 60000);

  const seen = new Set();
  const streams = [];
  for (const item of raw || []) {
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
  res.type("text").send(manifest.name + " is running. Add " + base + "/manifest.json in Stremio.");
});

app.use(getRouter(builder.getInterface()));
app.use((e, req, res, next) => res.status(400).json({ error: "Invalid request" }));

module.exports = app;

