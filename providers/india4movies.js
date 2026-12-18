const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, isBlockedAsset, UA } = require("./extractors");
const { pickBestMatch, matchesEpisode, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.INDIA4MOVIES_URL || "https://go4.india4movies.click").replace(/\/+$/, "");
const HEADERS = { "User-Agent": UA, Referer: `${BASE_URL}/` };

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  try {
    const pathEnc = encodeURIComponent(title.trim()).replace(/\+/g, "%20");
    let html = "";
    try {
      const r1 = await axios.get(`${BASE_URL}/search/${pathEnc}/`, { timeout: 3800, headers: HEADERS });
      html = String(r1.data || "");
    } catch {}
    let $ = cheerio.load(html);
    let articles = $("div.posts-wrapper article, article.post");
    if (!articles.length) {
      const r2 = await axios.get(`${BASE_URL}/?s=${encodeURIComponent(title.trim())}`, { timeout: 3800, headers: HEADERS });
      $ = cheerio.load(String(r2.data || ""));
      articles = $("div.posts-wrapper article, article.post");
    }

    const posts = [];
    articles.each((_, el) => {
      const a = $(el).find("h2.blog-entry-title a, div.nv-post-thumbnail-wrap a").first();
      const href = toAbsolute(a.attr("href") || "", BASE_URL);
      const name = a.text().trim() || a.attr("aria-label")?.trim() || "";
      const cls = $(el).attr("class") || "";
      const isSeries = /category-web-series|category-tv-show|season/i.test(cls + " " + name);
      if (href && name) posts.push({ url: href, title: name, type: isSeries ? "series" : "movie" });
    });

    const picked = pickBestMatch(posts, title, (p) => p.title, { year, type, season, altTitles }, 45);
    if (!picked) return [];

    const postRes = await axios.get(picked.item.url, { timeout: 3800, headers: HEADERS });
    const $p = cheerio.load(String(postRes.data || ""));
    const buttons = [];
    $p("div.mp-section a.mp-btn[href]").each((_, el) => {
      const href = toAbsolute($p(el).attr("href") || "", picked.item.url);
      const label = $p(el).text().replace(/\s+/g, " ").trim();
      if (href && !/encoding process/i.test(label) && !isBlockedAsset(href)) buttons.push({ href, label });
    });
    if (!buttons.length) return [];

    let targetLinks = [];
    if (type === "series") {
      const views = buttons.filter((b) => b.href.includes("multicloudlinks.com/view/"));
      const viewBatches = await Promise.all(
        views.slice(0, 3).map(async (v) => {
          try {
            const vr = await axios.get(v.href, { timeout: 3500, headers: { ...HEADERS, Referer: picked.item.url } });
            const $v = cheerio.load(String(vr.data || ""));
            const found = [];
            $v("div.directory-list a.dir-item[href], a.premium-btn[href]").each((i, el) => {
              const h = toAbsolute($v(el).attr("href") || "", v.href);
              const t = $v(el).text().replace(/\s+/g, " ").trim();
              if (h && matchesEpisode(t, season, episode)) found.push({ href: h, label: `${v.label} ${t}` });
            });
            return found;
          } catch { return []; }
        })
      );
      targetLinks = viewBatches.flat();
      if (!targetLinks.length) targetLinks = buttons.filter((b) => matchesEpisode(b.label, season, episode));
    } else {
      targetLinks = buttons;
    }

    const results = [];
    const seen = new Set();
    const batches = await Promise.all(
      targetLinks.slice(0, 4).map((t) => resolveExtractorUrls(t.href, picked.item.url, 0, t.label))
    );
    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "India4Movies",
        server: `🇮🇳 India4Movies • ${r.server}`,
        quality: normalizeQuality(r.quality || "HD"),
        lang: "HI",
        info: `India4Movies • ${r.server}`,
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
