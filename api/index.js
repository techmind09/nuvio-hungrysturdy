const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const sflix = require("../providers/sflix");
const { resolveMetadata } = require("../providers/metadata");
const app = express();
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  next();
});
const catalogs = Object.entries(sflix.SFLIX_CATEGORIES).map(([key, c]) => ({
  id: "sflix-" + key, type: c.type, name: c.label.replace(/^Sflix /, ""),
  extra: [{ name: "skip" }, { name: "search" }]
}));
const prefixes = ["sflix:", "tt", "tmdb:"];
const manifest = {
  id: "com.hungrysturdy.moviefox", version: "3.0.0", name: "MovieFox",
  description: "MovieFox — Sflix categories and streams",
  logo: "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg",
  types: ["movie", "series"], idPrefixes: prefixes,
  resources: ["catalog", { name: "meta", types: ["movie", "series"], idPrefixes: prefixes },
    { name: "stream", types: ["movie", "series"], idPrefixes: prefixes }],
  catalogs
};
const builder = new addonBuilder(manifest);
const normalize = s => String(s || "").normalize("NFKC").toLowerCase()
  .replace(/\[(?:hindi|english|tamil|telugu|dual audio|multi audio|dubbed)[^\]]*\]/gi, " ")
  .replace(/\bs\d+(?:\s*[-–]\s*s?\d+)?\s*$/i, " ")
  .replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
const cache = new Map();
function memo(key, fn, ttl = 120000) {
  const entry = cache.get(key);
  if (entry && entry.expires > Date.now()) return entry.promise;
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  const promise = Promise.resolve().then(fn).catch(() => null);
  cache.set(key, { promise, expires: Date.now() + ttl });
  return promise;
}
function parseId(raw) {
  const id = String(raw || "");
  let m = id.match(/^(tt\d+)(?::(\d+):(\d+))?$/);
  if (m) return { id: m[1], season: +m[2] || 1, episode: +m[3] || 1 };
  m = id.match(/^tmdb:(?:(?:movie|series|tv):)?(\d+)(?::(\d+):(\d+))?$/);
  return m ? { id: m[1], season: +m[2] || 1, episode: +m[3] || 1 } : null;
}
async function findMeta(type, id) {
  const info = await memo("info:" + type + ":" + id, () => resolveMetadata(type, id));
  if (!info || !info.title) return null;
  let hits = await sflix.fetchCategoryMetas(type === "series" ? "top_series" : "featured", { search: info.title });
  const matches = (hits || []).filter(x => x.type === type && normalize(x.name) === normalize(info.title));
  for (const hit of matches.slice(0, 4)) {
    const m = await memo("meta:" + hit.id, () => sflix.getSflixMeta(type, hit.id));
    if (!m || m.type !== type || normalize(m.name) !== normalize(info.title)) continue;
    if (info.year && m.year && Math.abs(Number(info.year) - Number(m.year)) > 1) continue;
    return m;
  }
  return null;
}
async function streamsFor(type, raw) {
  let meta, sid;
  if (raw.startsWith("sflix:")) {
    if (/^sflix:(movie|series):\d+:[^:]+:\d+:\d+:[A-Za-z0-9%+/=_-]+$/.test(raw)) sid = raw;
    else {
      meta = await memo("meta:" + raw, () => sflix.getSflixMeta(type, raw));
      sid = meta && meta._movieStreamId;
    }
  } else {
    const parsed = parseId(raw);
    if (!parsed) return [];
    meta = await memo("match:" + type + ":" + parsed.id, () => findMeta(type, parsed.id));
    if (meta) sid = type === "movie" ? meta._movieStreamId :
      (meta.videos || []).find(v => v.season === parsed.season && v.episode === parsed.episode)?.id;
  }
  return sid ? (await sflix.resolveFromSflixId(sid)) || [] : [];
}
function stremioStream(s) {
  return { name: "MovieFox · " + s.server, title: s.info, url: s.url,
    behaviorHints: { proxyHeaders: { request: s.headers || {} }, notWebReady: true } };
}
builder.defineCatalogHandler(async ({ type, id, extra = {} }) => {
  const key = id.replace(/^sflix-/, "");
  if (!sflix.SFLIX_CATEGORIES[key] || sflix.SFLIX_CATEGORIES[key].type !== type) return { metas: [] };
  const metas = await memo("cat:" + JSON.stringify([key, extra]), () => sflix.fetchCategoryMetas(key, extra));
  return { metas: (metas || []).filter(m => m.type === type), cacheMaxAge: 120 };
});
builder.defineMetaHandler(async ({ type, id }) => {
  const parsed = parseId(id);
  const meta = id.startsWith("sflix:") ? await memo("meta:" + id, () => sflix.getSflixMeta(type, id))
    : parsed ? await memo("info:" + type + ":" + parsed.id, () => resolveMetadata(type, parsed.id)) : null;
  if (!meta) return { meta: null };
  if (meta.meta) return { meta: { ...meta.meta, id } };
  if (meta.title) return { meta: { id, type, name: meta.title, releaseInfo: meta.year } };
  const { _movieStreamId, ...publicMeta } = meta;
  return { meta: publicMeta };
});
builder.defineStreamHandler(async ({ type, id }) => {
  try { return { streams: (await streamsFor(type, id)).map(stremioStream) }; }
  catch { return { streams: [] }; }
});
app.get("/health", (req, res) => res.json({ ok: true, name: "MovieFox", version: "3.0.0", source: "Sflix", catalogs: catalogs.length }));
app.get("/servers", (req, res) => res.json([{ name: "Sflix", url: "https://sflix.film/" }]));
app.get("/resolve", async (req, res) => {
  const type = req.query.type === "series" || req.query.type === "tv" ? "series" : "movie";
  const id = String(req.query.id || "");
  const season = Math.max(1, Math.floor(Number(req.query.season) || 1));
  const episode = Math.max(1, Math.floor(Number(req.query.episode) || 1));
  if (!/^(?:\d+|tt\d+)$/.test(id)) return res.status(400).json({ streams: [] });
  try {
    const base = /^tt/.test(id) ? id : "tmdb:" + type + ":" + id;
    const streams = await streamsFor(type, base + (type === "series" ? ":" + season + ":" + episode : ""));
    res.json({ streams: streams.map(s => ({ name: "MovieFox · " + s.server, title: s.info,
      url: s.url, quality: s.quality, headers: s.headers })) });
  } catch { res.json({ streams: [] }); }
});
app.use(getRouter(builder.getInterface()));
app.use((err, req, res, next) => res.status(400).json({ error: "Invalid request" }));
module.exports = app;
