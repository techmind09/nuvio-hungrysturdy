const axios = require("axios");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = (process.env.ANIVORTEX_URL || "https://api.anivortex.in").replace(/\/+$/, "");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const ANIVORTEX_SERVERS = [
  ["AniVortex", BASE_URL, "api"]
];

function norm(s = "") {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

async function getStreams({ type, title, season = 1, episode = 1 }) {
  if (!title) return [];
  const headers = { "User-Agent": UA, Accept: "application/json", Referer: `${BASE_URL}/` };
  const q = encodeURIComponent(title.trim());

  const searchPaths = [
    `/api/search?q=${q}`,
    `/search?q=${q}`,
    `/api/anime/search?q=${q}`
  ];

  let items = [];
  for (const p of searchPaths) {
    try {
      const { data } = await axios.get(`${BASE_URL}${p}`, { headers, timeout: 4000 });
      const list = data?.results || data?.data || data?.animes || (Array.isArray(data) ? data : []);
      if (Array.isArray(list) && list.length) {
        items = list;
        break;
      }
    } catch {}
  }

  if (!items.length) return [];

  const wanted = norm(title);
  const match =
    items.find((x) => {
      const n = norm(x.title || x.name || x.jname || "");
      return n === wanted || n.includes(wanted) || wanted.includes(n);
    }) || items[0];

  const id = match?.id || match?.slug || match?._id;
  if (!id) return [];

  const streamPaths = [
    `/api/stream/${encodeURIComponent(id)}?season=${season}&episode=${episode}`,
    `/api/episode/${encodeURIComponent(id)}/${episode}`,
    `/api/watch/${encodeURIComponent(id)}?ep=${episode}`,
    `/stream/${encodeURIComponent(id)}`
  ];

  const streams = [];
  const seen = new Set();

  for (const sp of streamPaths) {
    try {
      const { data } = await axios.get(`${BASE_URL}${sp}`, { headers, timeout: 4500 });
      const rawSources = data?.sources || data?.streams || data?.links || data?.data?.sources || [];
      if (!Array.isArray(rawSources) || !rawSources.length) continue;

      for (const src of rawSources.slice(0, 6)) {
        const rawUrl = typeof src === "string" ? src : src?.url || src?.file || src?.src || src?.link;
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
        const resolved = (await resolveExtractorUrl(rawUrl, `${BASE_URL}/`)) || {
          server: src?.server || "AniVortex",
          url: rawUrl,
          headers: { "User-Agent": UA, Referer: `${BASE_URL}/` }
        };
        if (!resolved?.url || seen.has(resolved.url)) continue;
        seen.add(resolved.url);
        streams.push({
          provider: "AniVortex",
          server: `AniVortex • ${src?.server || src?.label || resolved.server}`,
          quality: src?.quality || (/1080/i.test(rawUrl) ? "1080p" : /720/i.test(rawUrl) ? "720p" : "HD"),
          info: `${match.title || title}${type === "series" ? ` S${season}E${episode}` : ""}`,
          url: resolved.url,
          headers: { ...resolved.headers, ...(src?.headers || {}) }
        });
      }
      if (streams.length) break;
    } catch {}
  }

  return streams;
}

module.exports = { ANIVORTEX_SERVERS, getStreams };
