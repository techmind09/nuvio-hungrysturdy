const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = process.env.STREAMHUBONE_URL || ""; // Apna active StreamHubOne domain set karein

async function getStreams({ title, year }) {
  if (!BASE_URL) return [];
  try {
    const q = encodeURIComponent(`${title} ${year || ""}`.trim());
    const { data: html } = await axios.get(`${BASE_URL}/?s=${q}`, {
      headers: { "User-Agent": "Mozilla/5.0", Referer: `${BASE_URL}/` },
      timeout: 7000
    });

    const $ = cheerio.load(html);
    const links = [];
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") || "";
      if (/m3u8|mp4|embed|player|stream|voe|streamtape/i.test(href) && href.startsWith("http")) {
        if (!links.includes(href)) links.push(href);
      }
    });

    const streams = [];
    for (const link of links.slice(0, 5)) {
      const resolved = await resolveExtractorUrl(link, `${BASE_URL}/`);
      if (resolved?.url) {
        streams.push({
          provider: "StreamHubOne",
          server: `StreamHub • ${resolved.server}`,
          quality: "HD",
          info: title,
          url: resolved.url,
          headers: resolved.headers
        });
      }
    }

    return streams;
  } catch (err) {
    console.error("[StreamHubOne]:", err.message);
    return [];
  }
}

module.exports = { getStreams };
