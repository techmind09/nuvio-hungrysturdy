const axios = require("axios");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = process.env.MOVIEBOX_URL || ""; // Apna active MovieBox API/base URL set karein

async function getStreams({ type, title, year, season, episode }) {
  if (!BASE_URL) return [];
  try {
    const { data } = await axios.get(`${BASE_URL}/search`, {
      params: { q: title, year, type, season, episode },
      headers: { "User-Agent": "Mozilla/5.0", Referer: `${BASE_URL}/` },
      timeout: 7000
    });

    const items = Array.isArray(data?.items) ? data.items : [];
    const streams = [];

    for (const item of items.slice(0, 5)) {
      if (!item?.url) continue;
      const resolved = await resolveExtractorUrl(item.url, `${BASE_URL}/`);
      if (resolved?.url) {
        streams.push({
          provider: "MovieBox",
          server: `MovieBox • ${item.server || resolved.server}`,
          quality: item.quality || "HD",
          audio: item.audio || "",
          size: item.size || "",
          info: item.title || title,
          url: resolved.url,
          headers: resolved.headers
        });
      }
    }

    return streams;
  } catch (err) {
    console.error("[MovieBox]:", err.message);
    return [];
  }
}

module.exports = { getStreams };
