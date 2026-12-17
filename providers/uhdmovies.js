const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrl } = require("./extractors");

const BASE_URL = process.env.UHDMOVIES_URL || ""; // Apna active UHDMovies domain set karein
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

async function getStreams({ title, year }) {
  if (!BASE_URL) return [];
  try {
    const q = encodeURIComponent(`${title} ${year || ""}`.trim());
    const { data: html } = await axios.get(`${BASE_URL}/?s=${q}`, {
      headers: { "User-Agent": UA, Referer: `${BASE_URL}/` },
      timeout: 7000
    });

    const $ = cheerio.load(html);
    const postLinks = [];
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href");
      const text = $(el).text().toLowerCase();
      if (href && href.startsWith(BASE_URL) && text.includes(title.toLowerCase().split(" ")[0])) {
        if (!postLinks.includes(href)) postLinks.push(href);
      }
    });

    const streams = [];
    for (const postUrl of postLinks.slice(0, 2)) {
      const { data: postHtml } = await axios.get(postUrl, {
        headers: { "User-Agent": UA, Referer: `${BASE_URL}/` },
        timeout: 7000
      });
      const $$ = cheerio.load(postHtml);
      const candidates = [];

      $$("a[href]").each((_, a) => {
        const href = $$(a).attr("href") || "";
        if (/hubcloud|gdflix|megaplay|pixeldrain|driveleech|gofile|streamtape|voe|vegadrive|fastdl|filebee|filepress|vcloud|gpdl|10gbps|gdshine|r2\.dev|cloudflarestorage/i.test(href)) {
          candidates.push({ href, label: $$(a).text().trim() });
        }
      });

      for (const c of candidates.slice(0, 4)) {
        const resolved = await resolveExtractorUrl(c.href, postUrl);
        if (resolved?.url) {
          streams.push({
            provider: "UHDMovies",
            server: `UHDMovies • ${resolved.server}`,
            quality: /2160|4k/i.test(c.label) ? "4K" : /1080/i.test(c.label) ? "1080p" : /720/i.test(c.label) ? "720p" : "HD",
            info: c.label || title,
            url: resolved.url,
            headers: resolved.headers
          });
        }
      }
    }

    return streams;
  } catch (err) {
    console.error("[UHDMovies]:", err.message);
    return [];
  }
}

module.exports = { getStreams };
