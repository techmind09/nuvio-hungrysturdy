const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");
const uhdMovies = require("../providers/uhdmovies");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

const manifest = {
  id: "com.hungrysturdy.moviefox",
  version: "1.0.1",
  name: "MovieFox",
  description: "Multi-provider add-on with catalogs and streams for Movies & Series",
  resources: ["catalog", "stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: [
    {
      type: "movie",
      id: "moviefox-popular-movies",
      name: "MovieFox Popular Movies",
      extra: [{ name: "skip", isRequired: false }]
    },
    {
      type: "series",
      id: "moviefox-popular-series",
      name: "MovieFox Popular Series",
      extra: [{ name: "skip", isRequired: false }]
    }
  ]
};

const builder = new addonBuilder(manifest);

async function getMetaFromCinemeta(type, imdbId) {
  try {
    const url = `${CINEMETA_BASE}/meta/${type}/${imdbId}.json`;
    const { data } = await axios.get(url, { timeout: 5000 });
    return {
      title: data?.meta?.name || "",
      year: data?.meta?.year ? String(data.meta.year).split("–")[0] : ""
    };
  } catch {
    return { title: "", year: "" };
  }
}

builder.defineCatalogHandler(async ({ type, id, extra }) => {
  try {
    if (id !== "moviefox-popular-movies" && id !== "moviefox-popular-series") {
      return { metas: [] };
    }

    const skip = Number(extra?.skip) || 0;
    const url =
      skip > 0
        ? `${CINEMETA_BASE}/catalog/${type}/top/skip=${skip}.json`
        : `${CINEMETA_BASE}/catalog/${type}/top.json`;

    const { data } = await axios.get(url, { timeout: 6000 });
    const metas = Array.isArray(data?.metas)
      ? data.metas.map((m) => ({
          id: m.id,
          type: m.type || type,
          name: m.name,
          poster: m.poster,
          posterShape: m.posterShape || "poster",
          background: m.background,
          logo: m.logo,
          description: m.description,
          releaseInfo: m.releaseInfo,
          imdbRating: m.imdbRating,
          genres: m.genres
        }))
      : [];

    return { metas };
  } catch (err) {
    console.error("[Catalog Error]:", err.message);
    return { metas: [] };
  }
});

builder.defineStreamHandler(async ({ type, id }) => {
  const [imdbId, season, episode] = id.split(":");
  const meta = await getMetaFromCinemeta(type, imdbId);

  if (!meta.title) {
    return { streams: [] };
  }

  const context = {
    type,
    imdbId,
    title: meta.title,
    year: meta.year,
    season: season ? Number(season) : null,
    episode: episode ? Number(episode) : null
  };

  const results = await Promise.allSettled([
    uhdMovies.getStreams(context)
  ]);

  const rawStreams = results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value);

  const streams = rawStreams.map((item) => ({
    name: `MovieFox\n${item.quality || "HD"}`,
    title: `${item.provider}${item.info ? ` • ${item.info}` : ""}`,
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
});

const app = express();

app.get("/", (req, res) => {
  const host = req.headers.host || "nuvio-hungrysturdy.vercel.app";
  res.send(`
    <html>
      <body style="font-family:sans-serif;background:#0f0f0f;color:#fff;text-align:center;padding:50px;">
        <h2>MovieFox Add-on Active Hai</h2>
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

