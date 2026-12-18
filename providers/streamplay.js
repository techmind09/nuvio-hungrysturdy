const axios = require("axios");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = (process.env.STREAMPLAY_URL || "").replace(/\/+$/, "");

async function getStreams({ type, imdbId, title, year, season, episode }) {
  if (!BASE_URL || !imdbId) return [];
  try {
    const endpoint =
      type === "series" && season && episode
        ? `${BASE_URL}/api/stream/${imdbId}/${season}/${episode}`
        : `${BASE_URL}/api/stream/${imdbId}`;

    const { data } = await axios.get(endpoint, {
      params: { title, year },
      headers: { "User-Agent": "Mozilla/5.0", Referer: `${BASE_URL}/` },
      timeout: 4500
    });

    const items = Array.isArray(data?.streams) ? data.streams : [];
    const results = await Promise.all(
      items.slice(0, 6).map(async (item) => {
        if (!item?.url) return null;
        const resolved = await resolveExtractorUrl(item.url, `${BASE_URL}/`);
        if (!resolved?.url) return null;
        return {
          provider: "StreamPlay",
          server: `StreamPlay • ${item.server || resolved.server}`,
          quality: item.quality || "HD",
          info: item.title || title,
          url: resolved.url,
          headers: resolved.headers
        };
      })
    );
    return results.filter(Boolean);
  } catch (err) {
    console.warn("[StreamPlay]:", err.message);
    return [];
  }
}

module.exports = { getStreams };
