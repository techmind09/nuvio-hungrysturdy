const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

function safeRequire(relPath) {
  try {
    return require(relPath);
  } catch (err) {
    console.error(`[SafeRequire Failed: ${relPath}]`, err.message);
    return null;
  }
}

const sflix = safeRequire("../providers/sflix");
const netnaijabox = safeRequire("../providers/netnaijabox");
const play4u = safeRequire("../providers/play4u");

const catalogs = [];

if (netnaijabox?.NETNAIJA_CATEGORIES) {
  for (const c of netnaijabox.NETNAIJA_CATEGORIES) {
    catalogs.push({
      type: c.type,
      id: `nnb-${c.key}`,
      name: c.label,
      extra: [{ name: "search", isRequired: false }, { name: "skip", isRequired: false }]
    });
  }
}

if (play4u?.PLAY4U_CATEGORIES) {
  for (const c of play4u.PLAY4U_CATEGORIES) {
    catalogs.push({
      type: c.type,
      id: `p4u-${c.key}`,
      name: c.label,
      extra: [{ name: "search", isRequired: false }, { name: "skip", isRequired: false }]
    });
  }
}

if (sflix?.SFLIX_CATEGORIES) {
  for (const [key, cfg] of Object.entries(sflix.SFLIX_CATEGORIES)) {
    catalogs.push({
      type: cfg.type,
      id: `sflix-${key}`,
      name: cfg.label,
      extra: [{ name: "search", isRequired: false }, { name: "skip", isRequired: false }]
    });
  }
}

if (catalogs.length === 0) {
  catalogs.push(
    { type: "movie", id: "mf-movies", name: "MovieFox Movies", extra: [{ name: "search", isRequired: false }, { name: "skip", isRequired: false }] },
    { type: "series", id: "mf-series", name: "MovieFox Series", extra: [{ name: "search", isRequired: false }, { name: "skip", isRequired: false }] }
  );
}

const manifest = {
  id: "com.hungrysturdy.moviefox",
  version: "1.6.1",
  name: "MovieFox",
  description: "Multi-server Stremio add-on for Movies, Series, and Live Sports",
  resources: ["catalog", "meta", "stream"],
  types: ["movie", "series", "tv"],
  idPrefixes: ["sflix:", "nnb:", "p4u:", "tt"],
  catalogs
};

const builder = new addonBuilder(manifest);

builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  try {
    const sid = String(id || "");

    if (sid.startsWith("nnb-") && netnaijabox?.fetchCategoryMetas) {
      return { metas: await netnaijabox.fetchCategoryMetas(sid.replace(/^nnb-/, ""), extra) };
    }
    if (sid.startsWith("p4u-") && play4u?.fetchPlay4uCatalog) {
      return { metas: await play4u.fetchPlay4uCatalog({ ...extra, catKey: sid.replace(/^p4u-/, "") }) };
    }
    if (sid.startsWith("sflix-") && sflix?.fetchCategoryMetas) {
      return { metas: await sflix.fetchCategoryMetas(sid.replace(/^sflix-/, ""), extra) };
    }

    const path = extra?.search && extra.search.trim()
      ? `/catalog/${type}/top/search=${encodeURIComponent(extra.search.trim())}.json`
      : `/catalog/${type}/top.json`;
    const { data } = await axios.get(`${CINEMETA_BASE}${path}`, { timeout: 6500 });
    return { metas: Array.isArray(data?.metas) ? data.metas : [] };
  } catch (err) {
    console.error("[Catalog Error]:", err.message);
    return { metas: [] };
  }
});

builder.defineMetaHandler(async ({ type, id }) => {
  try {
    const sid = String(id || "");

    if (sid.startsWith("nnb:") && netnaijabox?.getNetNaijaMeta) {
      return { meta: (await netnaijabox.getNetNaijaMeta(type, sid)) || null };
    }
    if (sid.startsWith("p4u:") && play4u?.getPlay4uMeta) {
      return { meta: (await play4u.getPlay4uMeta(type, sid)) || null };
    }
    if (sid.startsWith("sflix:") && sflix?.getSflixMeta) {
      return { meta: (await sflix.getSflixMeta(type, sid)) || null };
    }

    const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${sid}.json`, { timeout: 6500 });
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

    if (sid.startsWith("nnb:") && netnaijabox?.resolveNetNaijaStreams) {
      rawStreams = await netnaijabox.resolveNetNaijaStreams(sid);
    } else if (sid.startsWith("p4u:") && play4u?.resolvePlay4uStreams) {
      rawStreams = await play4u.resolvePlay4uStreams(sid);
    } else if (sid.startsWith("sflix:") && sflix?.resolveFromSflixId) {
      rawStreams = await sflix.resolveFromSflixId(sid);
    } else if (sid.startsWith("tt")) {
      const [imdbId] = sid.split(":");
      const { data } = await axios.get(`${CINEMETA_BASE}/meta/${type}/${imdbId}.json`, { timeout: 6000 });
      const title = data?.meta?.name;
      if (title) {
        const tasks = [];
        if (netnaijabox?.fetchCategoryMetas && netnaijabox?.getNetNaijaMeta && netnaijabox?.resolveNetNaijaStreams) {
          tasks.push(
            netnaijabox.fetchCategoryMetas("trending_movies", { search: title }).then(async (hits) => {
              const first = hits?.[0];
              if (!first) return [];
              const m = await netnaijabox.getNetNaijaMeta(first.type, first.id);
              const target = m?._movieStreamId || m?.videos?.[0]?.id;
              return target ? netnaijabox.resolveNetNaijaStreams(target) : [];
            })
          );
        }
        if (play4u?.fetchPlay4uCatalog && play4u?.getPlay4uMeta && play4u?.resolvePlay4uStreams) {
          tasks.push(
            play4u.fetchPlay4uCatalog({ search: title }).then(async (hits) => {
              const first = hits?.[0];
              if (!first) return [];
              const m = await play4u.getPlay4uMeta(first.type, first.id);
              const target = m?._movieStreamId || m?.videos?.[0]?.id;
              return target ? play4u.resolvePlay4uStreams(target) : [];
            })
          );
        }
        if (sflix?.fetchCategoryMetas && sflix?.getSflixMeta && sflix?.resolveFromSflixId) {
          tasks.push(
            sflix.fetchCategoryMetas("featured", { search: title }).then(async (hits) => {
              const first = hits?.[0];
              if (!first) return [];
              const m = await sflix.getSflixMeta(first.type, first.id);
              const target = m?._movieStreamId || m?.videos?.[0]?.id;
              return target ? sflix.resolveFromSflixId(target) : [];
            })
          );
        }

        const settled = await Promise.allSettled(tasks);
        rawStreams = settled
          .filter((r) => r.status === "fulfilled" && Array.isArray(r.value))
          .flatMap((r) => r.value);
      }
    }

    const seen = new Set();
    const streams = [];
    for (const item of rawStreams) {
      if (!item?.url || typeof item.url !== "string" || !item.url.startsWith("http")) continue;
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      streams.push({
        name: `${item.server || item.provider || "Server"}\n${item.quality || "HD"}`,
        title: item.info || item.provider || "MovieFox Stream",
        url: item.url,
        behaviorHints: {
          notWebReady: true,
          proxyHeaders: {
            request: item.headers || { "User-Agent": "Mozilla/5.0" }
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
        <h2>MovieFox Stremio Add-on v1.6.1</h2>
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

app.use((err, req, res, next) => {
  console.error("[Express Error]:", err);
  res.status(500).json({ error: "Internal Server Error", message: err.message });
});

module.exports = app;

