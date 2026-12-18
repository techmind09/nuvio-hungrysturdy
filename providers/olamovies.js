const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, isBlockedAsset, MOBILE_UA } = require("./extractors");
const { pickBestMatch, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.OLAMOVIES_URL || "https://v6.olamovies.mov").replace(/\/+$/, "");
const HEADERS = { "User-Agent": MOBILE_UA, Accept: "text/html,*/*", Referer: `${BASE_URL}/` };

async function getStreams({ type, title, altTitles = [], year, season = 1 }) {
  if (!title) return [];
  try {
    const { data } = await axios.get(`${BASE_URL}/search?q=${encodeURIComponent(title.trim())}`, { timeout: 3800, headers: HEADERS });
    const $ = cheerio.load(String(data || ""));
    $("header, nav, aside, footer").remove();
    const posts = [];
    $("main a[href*='/movies/'], main a[href*='/tv-series/'], main a[href*='/tv-shows/']").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", BASE_URL);
      const name = $(el).text().replace(/\s+/g, " ").trim();
      if (href && name) posts.push({ url: href, title: name, type: /tv-series|tv-shows/i.test(href) ? "series" : "movie" });
    });

    const picked = pickBestMatch(posts, title, (p) => p.title, { year, type, season, altTitles }, 48);
    if (!picked) return [];

    const postRes = await axios.get(picked.item.url, { timeout: 3800, headers: HEADERS });
    const $p = cheerio.load(String(postRes.data || ""));
    $p("header, nav, aside, footer").remove();
    const sectionHtml = $p("#downloads").html() || $p("main").html() || "";
    const urlMatches = sectionHtml.replace(/\\\//g, "/").match(/https?:\/\/[^\s"'<>]+/gi) || [];

    const targets = [];
    const seenT = new Set();
    for (const raw of urlMatches) {
      const u = raw.replace(/[.,;)]+$/, "");
      if (seenT.has(u) || u.startsWith(BASE_URL) || isBlockedAsset(u) || /sso-login|youtube\.com|olam18plus|rarbgdump|graph\.org|imdb\.com/i.test(u)) continue;
      if (/drive\.olamovies|googleusercontent|vikingfile|pixeldrain|gdflix|buzzheavier|gofile|hubcloud|gdlink|workers\.dev|\.mkv|\.mp4|\.m3u8/i.test(u)) {
        seenT.add(u);
        targets.push(u);
      }
    }

    const results = [];
    const seen = new Set();
    const batches = await Promise.all(targets.slice(0, 5).map((u) => resolveExtractorUrls(u, picked.item.url)));
    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "OlaMovies",
        server: `🎥 OlaMovies • ${r.server}`,
        quality: normalizeQuality(r.quality || "1080p"),
        lang: "MULTI",
        info: `OlaMovies • ${r.server}`,
        url: r.url,
        headers: r.headers,
        matchScore: picked.score,
        matchedTitle: picked.matchedTitle
      });
    }
    return results;
  } catch {
    return [];
  }
}

module.exports = { getStreams };
