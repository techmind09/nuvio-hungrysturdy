const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, isBlockedAsset, MOBILE_UA } = require("./extractors");
const { pickBestMatch, matchesEpisode, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.HINDIDRAMA_URL || "https://hindidrama.net").replace(/\/+$/, "");
const HEADERS = { "User-Agent": MOBILE_UA, Referer: `${BASE_URL}/` };

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  try {
    const { data } = await axios.get(`${BASE_URL}/search.php?q=${encodeURIComponent(title)}`, { timeout: 3800, headers: HEADERS });
    const $ = cheerio.load(String(data || ""));
    const posts = [];
    $(".grid .card, .ac a.it").each((_, el) => {
      const a = el.tagName === "a" ? $(el) : $(el).find("a").first();
      const href = toAbsolute(a.attr("href") || "", BASE_URL);
      const name = a.find("h3, .t").first().text().trim() || a.attr("title")?.trim() || "";
      if (href && name) posts.push({ url: href, title: name });
    });

    const picked = pickBestMatch(posts, title, (p) => p.title, { year, type, season, altTitles }, 48);
    if (!picked) return [];

    const postRes = await axios.get(picked.item.url, { timeout: 3800, headers: HEADERS });
    const $p = cheerio.load(String(postRes.data || ""));

    let targetUrl = picked.item.url;
    if (type === "series") {
      const epLinks = [];
      $p(".eplist ul li a, a[href*='/hindi-dubbed/watch-']").each((_, el) => {
        const href = toAbsolute($p(el).attr("href") || "", picked.item.url);
        const text = $p(el).text().trim();
        if (href && !href.includes("/hindi-dubbed-online/")) epLinks.push({ url: href, text });
      });
      const epHit = epLinks.find((e) => matchesEpisode(e.text + " " + e.url, season, episode) || new RegExp(`-e0*${episode}\\b`, "i").test(e.url));
      if (!epHit && epLinks.length) return [];
      if (epHit) targetUrl = epHit.url;
    }

    const epRes = targetUrl === picked.item.url ? postRes : await axios.get(targetUrl, { timeout: 3800, headers: HEADERS });
    const epHtml = String(epRes.data || "");
    const $e = cheerio.load(epHtml);

    const embedSrc = $e("#player iframe, iframe[src*='/embed/']").first().attr("src")
      || epHtml.match(/["']((?:https?:\\?\/\\?\/[^"'\s<>]+)?\\?\/embed\\?\/[^"'\s<>]+)["']/)?.[1]?.replace(/\\\//g, "/");
    const playerUrl = embedSrc ? toAbsolute(embedSrc, targetUrl) : targetUrl;
    const pHtml = embedSrc
      ? String((await axios.get(playerUrl, { timeout: 3800, headers: { ...HEADERS, Referer: targetUrl } })).data || "")
      : epHtml;
    const $pl = cheerio.load(pHtml);

    const servers = new Set();
    $pl(".srv, [data-src], [data-url], [data-embed], [data-link], [data-video]").each((_, el) => {
      for (const attr of ["data-src", "data-url", "data-embed", "data-link", "data-video"]) {
        const v = $pl(el).attr(attr);
        if (v) {
          const abs = toAbsolute(v, playerUrl);
          if (abs && !isBlockedAsset(abs) && !abs.includes("hindidrama.net/hindi-dubbed")) servers.add(abs);
        }
      }
    });
    $pl("iframe[src], iframe[data-src]").each((_, el) => {
      const v = $pl(el).attr("data-src") || $pl(el).attr("src");
      if (v && !v.startsWith("about:")) {
        const abs = toAbsolute(v, playerUrl);
        if (abs && !isBlockedAsset(abs)) servers.add(abs);
      }
    });

    const rawMatches = pHtml.replace(/\\\//g, "/").match(/https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\/[^"'\s<>\\]+/g) || [];
    for (const raw of rawMatches) {
      if (!isBlockedAsset(raw) && /streamtape|shavetape|strcloud|strtape|stape|voe\.|xcloud|terabox|1024tera|pixeldrain|hubcloud|gdflix|drive\.google|m3u8|mp4/i.test(raw)) {
        servers.add(raw.replace(/&amp;/g, "&"));
      }
    }

    const results = [];
    const seen = new Set();
    const batches = await Promise.all([...servers].slice(0, 6).map((s) => resolveExtractorUrls(s, playerUrl)));
    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "HindiDrama",
        server: `🇮🇳 HindiDrama • ${r.server}`,
        quality: normalizeQuality(r.quality || "HD"),
        lang: "HI",
        info: `HindiDrama • ${r.server}`,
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
