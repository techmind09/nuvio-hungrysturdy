const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const uhdMovies = require("../providers/uhdmovies");
const streamPlay = require("../providers/streamplay");
const streamHubOne = require("../providers/streamhubone");
const netNaija = require("../providers/netnaija");
const movieBox = require("../providers/moviebox");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

const manifest = {
  id: "com.hungrysturdy.moviefox",
  version: "1.2.0",
  name: "MovieFox",
  description: "All-in-one MovieFox Stremio add-on with categories, meta, and multi-server streams",
  resources: ["catalog", "meta", "stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: [
    {
      type: "movie",
      id: "moviefox-movies-popular",
      name: "MovieFox Popular Movies",
      extra: [
        { name: "genre", isRequired: false, options: ["All", "Action", "Comedy", "Drama", "Horror", "Sci-Fi", "Thriller"] },
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "movie",
      id: "moviefox-movies-bollywood",
      name: "MovieFox Bollywood & Hindi",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "moviefox-series-popular",
      name: "MovieFox Popular Series",
      extra: [
        { name: "genre", isRequired: false, options: ["All", "Action", "Crime", "Drama", "Mystery", "Sci-Fi"] },
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "moviefox-series-scifi",
      name: "MovieFox Sci-Fi & Fantasy",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    }
  ]
};

const builder = new addonBuilder(manifest);

function mapMetaItem(m, fallbackType) {
  return {
    id: m.id,
    type: m.type || fallbackType,
    name: m.name,
    poster: m.poster,
    posterShape: m.posterShape || "poster",
    background: m.background,
    logo: m.logo,
    description: m.description,
    releaseInfo: m.releaseInfo,
    imdbRating: m.imdbRating,
    genres: m.genres
  };
}

async function fetchCinemetaCatalog(type, { genre, search, skip } = {}) {
  const skipNum = Number(skip) || 0;
  let path = `/catalog/${type}/top.json`;

  if (search && search.trim()) {
    path = `/catalog/${type}/top/search=${encodeURIComponent(search.trim())}.json`;
  } else if (genre && genre !== "All") {
    path = `/catalog/${type}/top/genre=${encodeURIComponent(genre)}.json`;
  } else if (skipNum > 0) {
    path = `/catalog/${type}/top/skip=${skipNum}.json`;
  }

  const { data } = await axios.get(`${CINEMETA_BASE}${path}`, { timeout: 6500 });
  return Array.isArray(data?.metas) ? data.metas.map((m) => mapMetaItem(m, type)) : [];
}

async function getFullMetaFromCinemeta(type, imdbId) {
  const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${imdbId}.json`, {
    timeout: 6500
  });
  return data?.meta || null;
}

builder.defineCatalogHandler(async ({ type, id, extra }) => {
  try {
    if (id === "moviefox-movies-bollywood") {
      const metas = await fetchCinemetaCatalog("movie", {
        search: extra?.search || "Hindi",
        skip: extra?.skip
      });
      return { metas };
    }

    if (id === "moviefox-series-scifi") {
      const metas = await fetchCinemetaCatalog("series", {
        genre: extra?.search ? undefined : "Sci-Fi",
        search: extra?.search,
        skip: extra?.skip
      });
      return { metas };
    }

    if (id === "moviefox-movies-popular" || id === "moviefox-series-popular") {
      const metas = await fetchCinemetaCatalog(type, extra);
      return { metas };
    }

    return { metas: [] };
  } catch (err) {
    console.error("[Catalog Error]:", err.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ type, id }) => {
  try {
    const meta = await getFullMetaFromCinemeta(type, id);
    if (!meta || !meta.id) {
      return { meta: null };
    }

    return {
      meta: {
        id: meta.id,
        type: meta.type || type,
        name: meta.name,
        poster: meta.poster,
        posterShape: meta.posterShape || "poster",
        background: meta.background,
        logo: meta.logo,
        description: meta.description,
        releaseInfo: meta.releaseInfo,
        year: meta.year,
        imdbRating: meta.imdbRating,
        genres: meta.genres,
        runtime: meta.runtime,
        director: meta.director,
        cast: meta.cast,
        country: meta.country,
        videos: Array.isArray(meta.videos) ? meta.videos : undefined
      }
    };
  } catch (err) {
    console.error("[Meta Error]:", err.message);
    return { meta: null };
  }
});

builder.defineStreamHandler(async ({ type, id }) => {
  try {
    const [imdbId, season, episode] = id.split(":");
    const meta = await getFullMetaFromCinemeta(type, imdbId);

    if (!meta?.name) {
      return { streams: [] };
    }

    const context = {
      type,
      imdbId,
      title: meta.name,
      year: meta.year ? String(meta.year).split("–")[0] : "",
      season: season ? Number(season) : null,
      episode: episode ? Number(episode) : null
    };

    const serverTasks = [
      uhdMovies.getStreams(context),
      streamPlay.getStreams(context),
      streamHubOne.getStreams(context),
      netNaija.getStreams(context),
      movieBox.getStreams(context)
    ];

    const results = await Promise.allSettled(serverTasks);
    const rawStreams = results
      .filter((r) => r.status === "fulfilled" && Array.isArray(r.value))
      .flatMap((r) => r.value);

    const validStreams = rawStreams.filter((item) => item && typeof item.url === "string" && item.url.startsWith("http"));

    const streams = validStreams.map((item) => ({
      name: `${item.server || item.provider || "Server"}\n${item.quality || "HD"}`,
      title: [
        item.title || meta.name,
        item.audio ? `Audio: ${item.audio}` : "",
        item.size ? `Size: ${item.size}` : "",
        item.info || ""
      ]
        .filter(Boolean)
        .join(" • "),
      url: item.url,
      behaviorHints: {
        notWebReady: true,
        proxyHeaders: {
          request: item.headers || {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
          }
        }
      }
    }));

    return { streams };
  } catch (err) {
    console.error("[Stream Error]:", err.message);
    return { streams: [] };
  }
});

const app = express();

app.get("/", (req, res) => {
  const host = req.headers.host || "nuvio-hungrysturdy.vercel.app";
  res.send(`
    <html>
      <body style="font-family:sans-serif;background:#0f0f0f;color:#fff;text-align:center;padding:50px;">
        <h2>MovieFox Stremio Add-on v1.2.0</h2>
        <p>Manifest URL: <code>https://${host}/manifest.json</code></p>
        <a href="stremio://${host}/manifest.json"
           style="display:inline-block;margin-top:16px;padding:12px 24px;background:#7b5bf5;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">
          Install in App
        </a>
      </body>
    </html>
  `);
});

app.use(getRouter(builder.getInterface()));

module.exports = app;

