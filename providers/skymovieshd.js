const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, isBlockedAsset, UA } = require("./extractors");
const { pickBestMatch, matchesEpisode, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.SKYMOVIESHD_URL || "https://new6.skymovieshd.clinic").replace(/\/+$/, "");
const HEADERS = { "User-Agent": UA, Referer: `${BASE_URL}/` };
const HOST_RE = /howblogs|multicloud|dlinstant|gdflix|gdlink|drivehub|hubdrive|hubcloud|gamerxyt|pixeldrain|fuckingfast/i;

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  try {
    const { data } = await axios.get(`${BASE_URL}/search.php?search=${encodeURIComponent(title.trim())}&cat=All`, { timeout: 3800, headers: HEADERS });
    const $ = cheerio.load(String(data || ""));
    const posts = [];
    $("div.L a[href*='/movie/'], div.Fmvideo a[href*='/movie/'], div.Let a[href*='/movie/']").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", BASE_URL);
      const name = $(el).text().trim();
      if (href && name && !/bookmark|skybap|category/i.test(href + " " + name)) {
        const isSeries = /season|episode|web\s*series|tv\s*series|\bs\d{1,2}\b/i.test(name);
        posts.push({ url: href, title: name, type: isSeries ? "series" : "movie" });
      }
    });

    const picked = pickBestMatch(posts, title, (p) => p.title, { year, type, season, altTitles }, 45);
    if (!picked) return [];

    const postRes = await axios.get(picked.item.url, { timeout: 3800, headers: HEADERS });
    const $p = cheerio.load(String(postRes.data || ""));
    const links = [];
    $p("a[href]").each((_, el) => {
      const href = toAbsolute($p(el).attr("href") || "", picked.item.url);
      const label = $p(el).text().replace(/\s+/g, " ").trim();
      if (href && HOST_RE.test(href) && !isBlockedAsset(href)) links.push({ href, label });
    });

    const epFiltered = type === "series" ? links.filter((l) => matchesEpisode(l.label + " " + l.href, season, episode)) : [];
    const selected = (epFiltered.length ? epFiltered : links).slice(0, 4);

    const results = [];
    const seen = new Set();
    const batches = await Promise.all(selected.map((l) => resolveExtractorUrls(l.href, picked.item.url, 0, l.label)));
    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "SkymoviesHD",
        server: `☁️ SkymoviesHD • ${r.server}`,
        quality: normalizeQuality(r.quality || "HD"),
        lang: "HI",
        info: `SkymoviesHD • ${r.server}`,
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
