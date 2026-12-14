const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = process.env.NETNAIJA_URL || ""; // Apna active NetNaija domain set karein

async function getStreams({ title }) {
  if (!BASE_URL) return [];
  try {
    const q = encodeURIComponent(title.trim());
    const { data: html } = await axios.get(`${BASE_URL}/?s=${q}`, {
      headers: { "User-Agent": "Mozilla/5.0", Referer: `${BASE_URL}/` },
      timeout: 7000
    });

    const $ = cheerio.load(html);
    const links = [];
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") || "";
      if (href.startsWith("http") && /download|video|mp4|mkv|stream/i.test(href)) {
        if (!links.includes(href)) links.push(href);
      }
    });

    const streams = [];
    for (const link of links.slice(0, 4)) {
      const resolved = await resolveExtractorUrl(link, `${BASE_URL}/`);
      if (resolved?.url) {
        streams.push({
          provider: "NetNaija",
          server: `NetNaija • ${resolved.server}`,
          quality: "HD",
          info: title,
          url: resolved.url,
          headers: resolved.headers
        });
      }
    }

    return streams;
  } catch (err) {
    console.error("[NetNaija]:", err.message);
    return [];
  }
}

module.exports = { getStreams };
