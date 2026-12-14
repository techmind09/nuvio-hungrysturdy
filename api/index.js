const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");
const uhdMovies = require("../providers/uhdmovies");

const manifest = {
  id: "com.hungrysturdy.moviefox",
  version: "1.0.0",
  name: "MovieFox",
  description: "Multi-provider Stremio add-on for Movies & Series",
  resources: ["stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: []
};

const builder = new addonBuilder(manifest);

async function getMetaFromCinemeta(type, imdbId) {
  try {
    const url = `https://v3-cinemeta.strem.io/meta/${type}/${imdbId}.json`;
    const { data } = await axios.get(url, { timeout: 5000 });
    return {
      title: data?.meta?.name || "",
      year: data?.meta?.year ? String(data.meta.year).split("–")[0] : ""
    };
  } catch {
    return { title: "", year: "" };
  }
}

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
    // Baaki providers (streamPlay, movieBox, netNaija) yahan add karein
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
        <h2>MovieFox Stremio Add-on Active Hai</h2>
        <p>Manifest URL: <code>https://${host}/manifest.json</code></p>
        <a href="stremio://${host}/manifest.json" 
           style="display:inline-block;margin-top:16px;padding:12px 24px;background:#7b5bf5;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">
          Stremio Me Install Karein
        </a>
      </body>
    </html>
  `);
});

app.use(getRouter(builder.getInterface()));

module.exports = app;
