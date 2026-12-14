const axios = require("axios");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = process.env.STREAMPLAY_URL || ""; // Apna active StreamPlay base/API URL set karein

async function getStreams({ type, imdbId, title, year, season, episode }) {
  if (!BASE_URL) return [];
  try {
    const endpoint =
      type === "series" && season && episode
        ? `${BASE_URL}/api/stream/${imdbId}/${season}/${episode}`
        : `${BASE_URL}/api/stream/${imdbId}`;

    const { data } = await axios.get(endpoint, {
      params: { title, year },
      headers: { "User-Agent": "Mozilla/5.0", Referer: `${BASE_URL}/` },
      timeout: 7000
    });

    const items = Array.isArray(data?.streams) ? data.streams : [];
    const out = [];

    for (const item of items.slice(0, 6)) {
      if (!item?.url) continue;
      const resolved = await resolveExtractorUrl(item.url, `${BASE_URL}/`);
      if (resolved?.url) {
        out.push({
          provider: "StreamPlay",
          server: `StreamPlay • ${item.server || resolved.server}`,
          quality: item.quality || "HD",
          audio: item.audio || "",
          size: item.size || "",
          info: item.title || title,
          url: resolved.url,
          headers: resolved.headers
        });
      }
    }

    return out;
  } catch (err) {
    console.error("[StreamPlay]:", err.message);
    return [];
  }
}

module.exports = { getStreams };
