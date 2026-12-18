const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, isBlockedAsset, UA } = require("./extractors");
const { pickBestMatch, matchesEpisode, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.KMMOVIES_URL || "https://kmmovies.casa").replace(/\/+$/, "");
const HEADERS = { "User-Agent": UA, Referer: `${BASE_URL}/` };

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  try {
    const { data } = await axios.get(`${BASE_URL}/?s=${encodeURIComponent(title.trim())}`, { timeout: 3800, headers: HEADERS });
    const $ = cheerio.load(String(data || ""));
    const posts = [];
    $("article.movie-card").each((_, el) => {
      const a = $(el).find("a[href]").first();
      const href = toAbsolute(a.attr("href") || "", BASE_URL);
      const name = $(el).find("h3.movie-title").text().trim() || $(el).attr("aria-label") || "";
      const isSeries = /series/i.test($(el).find("div.meta-row span").text()) || $(el).find("div.badge-episodes").length > 0;
      if (href && name) posts.push({ url: href, title: name, type: isSeries ? "series" : "movie" });
    });

    const picked = pickBestMatch(posts, title, (p) => p.title, { year, type, season, altTitles }, 45);
    if (!picked) return [];

    const postRes = await axios.get(picked.item.url, { timeout: 3800, headers: HEADERS });
    const $p = cheerio.load(String(postRes.data || ""));

    let links = [];
    if (type === "series") {
      const blocks = $p("div.downloads-section div.season-block");
      blocks.each((_, blk) => {
        const st = $p(blk).find("span.season-block-title").text();
        const sNum = parseInt(st.match(/season\s*(\d+)/i)?.[1] || "1", 10);
        if (sNum !== Number(season)) return;
        $p(blk).find("div.type-content[data-type^=episodes-] a.dl-btn[href], a.dl-btn[href]").each((_, btn) => {
          const href = toAbsolute($p(btn).attr("href") || "", picked.item.url);
          const label = $p(btn).text().replace(/\s+/g, " ").trim();
          if (href && !isBlockedAsset(href)) links.push({ href, label });
        });
      });

      // Expand episodes.magiclinks.lol if present
      const magic = links.filter((l) => l.href.includes("magiclinks"));
      if (magic.length) {
        const epBatches = await Promise.all(
          magic.slice(0, 2).map(async (m) => {
            try {
              const mr = await axios.get(m.href, { timeout: 3500, headers: HEADERS });
              const $m = cheerio.load(String(mr.data || ""));
              const found = [];
              $m("div.ep-row").each((_, row) => {
                const epName = $m(row).find("span.ep-name").text().trim();
                if (!matchesEpisode(epName, season, episode)) return;
                $m(row).find("a.dl-btn[href], a[href]").each((_, a) => {
                  const h = toAbsolute($m(a).attr("href") || "", m.href);
                  if (h && !isBlockedAsset(h)) found.push({ href: h, label: `${m.label} ${epName}` });
                });
              });
              return found;
            } catch { return []; }
          })
        );
        const epHits = epBatches.flat();
        if (epHits.length) links = epHits;
      }
    } else {
      $p("div.downloads-section a.dl-btn[href], a.dl-btn[href]").each((_, btn) => {
        const href = toAbsolute($p(btn).attr("href") || "", picked.item.url);
        const label = $p(btn).text().replace(/\s+/g, " ").trim();
        if (href && !isBlockedAsset(href)) links.push({ href, label });
      });
    }

    const results = [];
    const seen = new Set();
    const batches = await Promise.all(
      links.slice(0, 4).map((l) => resolveExtractorUrls(l.href, picked.item.url, 0, l.label))
    );
    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "KMMovies",
        server: `🍿 KMMovies • ${r.server}`,
        quality: normalizeQuality(r.quality || "HD"),
        lang: "HI",
        info: `KMMovies • ${r.server}`,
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
