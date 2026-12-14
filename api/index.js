const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const uhdMovies = require("../providers/uhdmovies");
const streamPlay = require("../providers/streamplay");
const streamHubOne = require("../providers/streamhubone");
const netNaija = require("../providers/netnaija");
const movieBox = require("../providers/moviebox");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

const MOVIE_GENRES = [
  "All",
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Documentary",
  "Drama",
  "Family",
  "Fantasy",
  "History",
  "Horror",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Thriller"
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
  "Sci-Fi",
  "Thriller"
];

const manifest = {
  id: "com.hungrysturdy.moviefox",
  version: "1.3.0",
  name: "MovieFox",
  description: "Complete MovieFox categories, metadata, and multi-server stream fetcher",
  resources: ["catalog", "meta", "stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: [
    // --- MOVIE CATEGORIES ---
    {
      type: "movie",
      id: "moviefox-movies-popular",
      name: "MovieFox Popular Movies",
      extra: [
        { name: "genre", isRequired: false, options: MOVIE_GENRES },
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "movie",
      id: "moviefox-movies-hindi",
      name: "MovieFox Hindi & Bollywood",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "movie",
      id: "moviefox-movies-south",
      name: "MovieFox South & Regional",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "movie",
      id: "moviefox-movies-action",
      name: "MovieFox Action & Thriller",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "movie",
      id: "moviefox-movies-horror",
      name: "MovieFox Horror & Mystery",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "movie",
      id: "moviefox-movies-anime",
      name: "MovieFox Anime & Animation",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },

    // --- SERIES CATEGORIES ---
    {
      type: "series",
      id: "moviefox-series-popular",
      name: "MovieFox Popular Series",
      extra: [
        { name: "genre", isRequired: false, options: SERIES_GENRES },
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "moviefox-series-hindi",
      name: "MovieFox Hindi Web Series",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "moviefox-series-scifi",
      name: "MovieFox Sci-Fi & Fantasy Series",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "moviefox-series-crime",
      name: "MovieFox Crime & Drama Series",
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "moviefox-series-anime",
      name: "MovieFox Anime Series",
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

async function fetchCinemeta(type, { genre, search, skip } = {}) {
  const skipNum = Number(skip) || 0;
  let path = `/catalog/${type}/top.json`;

  if (search && search.trim()) {
    path = `/catalog/${type}/top/search=${encodeURIComponent(search.trim())}.json`;
  } else if (genre && genre !== "All") {
    path = `/catalog/${type}/top/genre=${encodeURIComponent(genre)}.json`;
  } else if (skipNum > 0) {
    path = `/catalog/${type}/top/skip=${skipNum}.json`;
  }

  const { data } = await axios.get(`${CINEMETA_BASE}${path}`, { timeout: 7000 });
  return Array.isArray(data?.metas) ? data.metas.map((m) => mapMetaItem(m, type)) : [];
}

async function getFullMetaFromCinemeta(type, imdbId) {
  const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${imdbId}.json`, {
    timeout: 7000
  });
  return data?.meta || null;
}

// CATALOG HANDLER: Har category ke liye items load karega
builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  try {
    switch (id) {
      case "moviefox-movies-hindi":
        return {
          metas: await fetchCinemeta("movie", {
            search: extra.search || "Hindi",
            skip: extra.skip
          })
        };

      case "moviefox-movies-south":
        return {
          metas: await fetchCinemeta("movie", {
            search: extra.search || "Tamil",
            skip: extra.skip
          })
        };

      case "moviefox-movies-action":
        return {
          metas: await fetchCinemeta("movie", {
            genre: extra.search ? undefined : "Action",
            search: extra.search,
            skip: extra.skip
          })
        };

      case "moviefox-movies-horror":
        return {
          metas: await fetchCinemeta("movie", {
            genre: extra.search ? undefined : "Horror",
            search: extra.search,
            skip: extra.skip
          })
        };

      case "moviefox-movies-anime":
        return {
          metas: await fetchCinemeta("movie", {
            genre: extra.search ? undefined : "Animation",
            search: extra.search,
            skip: extra.skip
          })
        };

      case "moviefox-series-hindi":
        return {
          metas: await fetchCinemeta("series", {
            search: extra.search || "Hindi",
            skip: extra.skip
          })
        };

      case "moviefox-series-scifi":
        return {
          metas: await fetchCinemeta("series", {
            genre: extra.search ? undefined : "Sci-Fi",
            search: extra.search,
            skip: extra.skip
          })
        };

      case "moviefox-series-crime":
        return {
          metas: await fetchCinemeta("series", {
            genre: extra.search ? undefined : "Crime",
            search: extra.search,
            skip: extra.skip
          })
        };

      case "moviefox-series-anime":
        return {
          metas: await fetchCinemeta("series", {
            genre: extra.search ? undefined : "Animation",
            search: extra.search,
            skip: extra.skip
          })
        };

      case "moviefox-movies-popular":
      case "moviefox-series-popular":
      default:
        return {
          metas: await fetchCinemeta(type, extra)
        };
    }
  } catch (err) {
    console.error("[Catalog Error]:", err.message);
    return { metas: [] };
  }
});

// META HANDLER: Details + Series episodes return karega
builder.defineMetaHandler(async ({ type, id }) => {
  try {
    const meta = await getFullMetaFromCinemeta(type, id);
    if (!meta || !meta.id) return { meta: null };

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

// STREAM HANDLER: Saare servers se parallel streams fetch karega
builder.defineStreamHandler(async ({ type, id }) => {
  try {
    const [imdbId, season, episode] = id.split(":");
    const meta = await getFullMetaFromCinemeta(type, imdbId);
    if (!meta?.name) return { streams: [] };

    const context = {
      type,
      imdbId,
      title: meta.name,
      year: meta.year ? String(meta.year).split("–")[0] : "",
      season: season ? Number(season) : null,
      episode: episode ? Number(episode) : null
    };

    const servers = [
      { name: "UHDMovies", fn: uhdMovies.getStreams },
      { name: "StreamPlay", fn: streamPlay.getStreams },
      { name: "StreamHubOne", fn: streamHubOne.getStreams },
      { name: "NetNaija", fn: netNaija.getStreams },
      { name: "MovieBox", fn: movieBox.getStreams }
    ];

    const results = await Promise.allSettled(
      servers.map((srv) =>
        Promise.race([
          srv.fn(context),
          new Promise((_, reject) => setTimeout(() => reject(new Error(`${srv.name} timeout`)), 7500))
        ])
      )
    );

    const collected = [];
    results.forEach((res, idx) => {
      const fallbackServer = servers[idx].name;
      if (res.status === "fulfilled" && Array.isArray(res.value)) {
        for (const item of res.value) {
          if (item && typeof item.url === "string" && item.url.startsWith("http")) {
            collected.push({
              ...item,
              provider: item.provider || fallbackServer,
              server: item.server || item.provider || fallbackServer
            });
          }
        }
      }
    });

    // Duplicate URLs remove karein
    const seenUrls = new Set();
    const uniqueStreams = collected.filter((item) => {
      if (seenUrls.has(item.url)) return false;
      seenUrls.add(item.url);
      return true;
    });

    const streams = uniqueStreams.map((item) => ({
      name: `${item.server}\n${item.quality || "HD"}`,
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
        <h2>MovieFox Stremio Add-on v1.3.0</h2>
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

