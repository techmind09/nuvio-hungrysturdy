const axios = require("axios");
const { resolveExtractorUrls, UA } = require("./extractors");
const { pickBestMatch, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.ANIVORTEX_URL || "https://api.anivortex.in").replace(/\/+$/, "");
const ANIVORTEX_SERVERS = [["AniVortex", BASE_URL, "api"]];

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  const headers = { "User-Agent": UA, Accept: "application/json", Referer: `${BASE_URL}/` };
  const q = encodeURIComponent(title.trim());

  let items = [];
  for (const p of [`/api/search?q=${q}`, `/search?q=${q}`, `/api/anime/search?q=${q}`]) {
    try {
      const { data } = await axios.get(`${BASE_URL}${p}`, { headers, timeout: 3500 });
      const list = data?.results || data?.data || data?.animes || (Array.isArray(data) ? data : []);
      if (Array.isArray(list) && list.length) {
        items = list;
        break;
      }
    } catch {}
  }

  if (!items.length) return [];
  const picked = pickBestMatch(items, title, (x) => x.title || x.name || x.jname || "", { year, type, season, altTitles }, 52);
  if (!picked) return [];

  const id = picked.item?.id || picked.item?.slug || picked.item?._id;
  if (!id) return [];

  const streams = [];
  const seen = new Set();

  for (const sp of [
    `/api/stream/${encodeURIComponent(id)}?season=${season}&episode=${episode}`,
    `/api/episode/${encodeURIComponent(id)}/${episode}`,
    `/api/watch/${encodeURIComponent(id)}?ep=${episode}`,
    `/stream/${encodeURIComponent(id)}`
  ]) {
    try {
      const { data } = await axios.get(`${BASE_URL}${sp}`, { headers, timeout: 3800 });
      const rawSources = data?.sources || data?.streams || data?.links || data?.data?.sources || [];
      if (!Array.isArray(rawSources) || !rawSources.length) continue;

      for (const src of rawSources.slice(0, 6)) {
        const rawUrl = typeof src === "string" ? src : src?.url || src?.file || src?.src || src?.link;
        if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
        const resolved = await resolveExtractorUrls(rawUrl, `${BASE_URL}/`);
        const entries = resolved.length ? resolved : [{ server: src?.server || "AniVortex", url: rawUrl, headers: { "User-Agent": UA, Referer: `${BASE_URL}/` } }];
        for (const r of entries) {
          if (!r?.url || seen.has(r.url)) continue;
          seen.add(r.url);
          streams.push({
            provider: "AniVortex",
            server: `🌀 AniVortex • ${src?.server || src?.label || r.server}`,
            quality: normalizeQuality(src?.quality || rawUrl),
            lang: "JA/EN",
            info: `${picked.matchedTitle}${type === "series" ? ` S${season}E${episode}` : ""}`,
            url: r.url,
            headers: { ...r.headers, ...(src?.headers || {}) },
            matchScore: picked.score,
            matchedTitle: picked.matchedTitle
          });
        }
      }
      if (streams.length) break;
    } catch {}
  }

  return streams;
}

module.exports = { ANIVORTEX_SERVERS, getStreams };

