const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");
const sflix = require("../providers/sflix");
const netnaijabox = require("../providers/netnaijabox");
const play4u = require("../providers/play4u");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

const manifest = {
  id: "com.hungrysturdy.moviefox",
  version: "1.6.0",
  name: "MovieFox",
  description: "Sflix, NetNaija-box, and Play4u categories, metadata, and multi-server streams",
  resources: ["catalog", "meta", "stream"],
  types: ["movie", "series", "tv"],
  idPrefixes: ["sflix:", "nnb:", "p4u:", "tt"],
  catalogs: [
    // NetNaija-box + Live Sports categories
    ...netnaijabox.NETNAIJA_CATEGORIES.map((c) => ({
      type: c.type,
      id: `nnb-${c.key}`,
      name: c.label,
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    })),

    // Play4u categories
    ...play4u.PLAY4U_CATEGORIES.map((c) => ({
      type: c.type,
      id: `p4u-${c.key}`,
      name: c.label,
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    })),

    // Sflix categories
    ...Object.entries(sflix.SFLIX_CATEGORIES).map(([key, cfg]) => ({
      type: cfg.type,
      id: `sflix-${key}`,
      name: cfg.label,
      extra: [
        { name: "search", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    }))
  ]
};

const builder = new addonBuilder(manifest);

builder.defineCatalogHandler(async ({ id, extra = {} }) => {
  try {
    const sid = String(id || "");

    if (sid.startsWith("nnb-")) {
      const catKey = sid.replace(/^nnb-/, "");
      return { metas: await netnaijabox.fetchCategoryMetas(catKey, extra) };
    }

    if (sid.startsWith("p4u-")) {
      const catKey = sid.replace(/^p4u-/, "");
      return { metas: await play4u.fetchPlay4uCatalog({ ...extra, catKey }) };
    }

    if (sid.startsWith("sflix-")) {
      const catKey = sid.replace(/^sflix-/, "");
      return { metas: await sflix.fetchCategoryMetas(catKey, extra) };
    }

    return { metas: [] };
  } catch (err) {
    console.error("[Catalog Error]:", err.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ type, id }) => {
  try {
    const sid = String(id || "");

    if (sid.startsWith("nnb:")) {
      const m = await netnaijabox.getNetNaijaMeta(type, sid);
      return { meta: m || null };
    }

    if (sid.startsWith("p4u:")) {
      const m = await play4u.getPlay4uMeta(type, sid);
      return { meta: m || null };
    }

    if (sid.startsWith("sflix:")) {
      const m = await sflix.getSflixMeta(type, sid);
      return { meta: m || null };
    }

    const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${sid}.json`, {
      timeout: 6500
    });
    return { meta: data?.meta || null };
  } catch (err) {
    console.error("[Meta Error]:", err.message);
    return { meta: null };
  }
});

builder.defineStreamHandler(async ({ type, id }) => {
  try {
    const sid = String(id || "");
    let rawStreams = [];

    if (sid.startsWith("nnb:")) {
      rawStreams = await netnaijabox.resolveNetNaijaStreams(sid);
    } else if (sid.startsWith("p4u:")) {
      rawStreams = await play4u.resolvePlay4uStreams(sid);
    } else if (sid.startsWith("sflix:")) {
      rawStreams = await sflix.resolveFromSflixId(sid);
    } else if (sid.startsWith("tt")) {
      const [imdbId] = sid.split(":");
      const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${imdbId}.json`, {
        timeout: 6000
      });
      const title = data?.meta?.name;

      if (title) {
        const [nnbHits, p4uHits, sflixHits] = await Promise.allSettled([
          netnaijabox.fetchCategoryMetas("trending_movies", { search: title }),
          play4u.fetchPlay4uCatalog({ search: title }),
          sflix.fetchCategoryMetas("featured", { search: title })
        ]);

        const tasks = [];

        const nnbFirst = nnbHits.status === "fulfilled" ? nnbHits.value?.[0] : null;
        if (nnbFirst) {
          tasks.push(
            netnaijabox.getNetNaijaMeta(nnbFirst.type, nnbFirst.id).then((m) => {
              const target = m?._movieStreamId || m?.videos?.[0]?.id;
              return target ? netnaijabox.resolveNetNaijaStreams(target) : [];
            })
          );
        }

        const p4uFirst = p4uHits.status === "fulfilled" ? p4uHits.value?.[0] : null;
        if (p4uFirst) {
          tasks.push(
            play4u.getPlay4uMeta(p4uFirst.type, p4uFirst.id).then((m) => {
              const target = m?._movieStreamId || m?.videos?.[0]?.id;
              return target ? play4u.resolvePlay4uStreams(target) : [];
            })
          );
        }

        const sflixFirst = sflixHits.status === "fulfilled" ? sflixHits.value?.[0] : null;
        if (sflixFirst) {
          tasks.push(
            sflix.getSflixMeta(sflixFirst.type, sflixFirst.id).then((m) => {
              const target = m?._movieStreamId || m?.videos?.[0]?.id;
              return target ? sflix.resolveFromSflixId(target) : [];
            })
          );
        }

        const resolvedGroups = await Promise.allSettled(tasks);
        rawStreams = resolvedGroups
          .filter((r) => r.status === "fulfilled" && Array.isArray(r.value))
          .flatMap((r) => r.value);
      }
    }

    const seenUrls = new Set();
    const streams = [];

    for (const item of rawStreams) {
      if (!item?.url || typeof item.url !== "string" || !item.url.startsWith("http")) continue;
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);

      streams.push({
        name: `${item.server || item.provider || "Server"}\n${item.quality || "HD"}`,
        title: item.info || item.provider || "MovieFox Stream",
        url: item.url,
        behaviorHints: {
          notWebReady: true,
          proxyHeaders: {
            request: item.headers || {
              "User-Agent": "Mozilla/5.0"
            }
          }
        }
      });
    }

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
        <h2>MovieFox Stremio Add-on v1.6.0</h2>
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

