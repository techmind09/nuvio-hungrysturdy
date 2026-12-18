const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, isBlockedAsset, UA } = require("./extractors");
const {
  rankMatches,
  matchesEpisode,
  normalizeQuality,
  buildSearchQueries
} = require("./titleMatcher");

const LINK_RE =
  /hubcloud|hubdrive|hubcdn|hblinks|greenmotors|gdflix|gdlink|megaplay|streamtape|voe\.|pixeldrain|pixelserver|xcloud|gofile|driveleech|drivehub|vegadrive|fastdl|filebee|filepress|vcloud|gpdl|10gbps|20gbps|gdshine|gamerxyt|multicloud|dlinstant|reqinstant|howblogs|kmcloud|skydrop|magiclinks|send\.now|vikingfile|buzzheavier|bzzhr|mcloud|dotflix|terabox|1024tera|hbplay|fuckingfast|goflix|workers\.dev|googleusercontent|\.r2\.dev|download|watch|stream|\.mp4(?:\?|$)|\.m3u8(?:\?|$)|\.mkv(?:\?|$)/i;

async function searchPosts({ base, mode = "html", title, altTitles = [], year, type, season }) {
  const queries = buildSearchQueries(title, altTitles);

  for (const qText of queries.slice(0, 2)) {
    const queryWithYear = `${qText} ${year || ""}`.trim();
    const q = encodeURIComponent(queryWithYear);
    const searchUrl = mode === "json" ? `${base}/search.php?q=${q}` : `${base}/?s=${q}`;

    try {
      const { data } = await axios.get(searchUrl, {
        timeout: 3800,
        headers: { "User-Agent": UA, Referer: `${base}/` }
      });

      let rawPosts = [];
      if (mode === "json" && data && typeof data === "object") {
        const hits = data.hits || data.results || data.data || [];
        rawPosts = hits
          .map((x) => x.document || x)
          .map((x) => ({
            title: x.post_title || x.title || x.name || "",
            url: toAbsolute(x.permalink || x.url || x.link || "", `${base}/`)
          }));
      } else {
        const $ = cheerio.load(String(data));
        $("article a[href], h2 a[href], h3 a[href], .post a[href], a[href]").each((_, el) => {
          const url = toAbsolute($(el).attr("href") || "", `${base}/`);
          const text = (
            $(el).attr("title") ||
            $(el).attr("aria-label") ||
            $(el).find("img[alt]").first().attr("alt") ||
            $(el).text() ||
            ""
          ).replace(/\s+/g, " ").trim();
          if (url && text && text.length >= 2) {
            const isSeriesUrl = /season\s*\d|s\d{2}e\d{2}|\/series\//i.test(text + " " + url);
            rawPosts.push({ url, title: text, type: isSeriesUrl ? "series" : "movie" });
          }
        });
      }

      const seen = new Set();
      const deduped = rawPosts.filter((p) => {
        if (!/^https?:\/\//i.test(p.url) || seen.has(p.url) || isBlockedAsset(p.url)) return false;
        if (type === "movie" && /season\s*\d|s\d{2}e\d{2}|\/series\//i.test(p.title + " " + p.url)) return false;
        seen.add(p.url);
        return true;
      });

      const ranked = rankMatches(deduped, title, (p) => p.title, { year, type, season, altTitles }, 48, 2);
      if (ranked.length) return ranked;
    } catch {}
  }

  return [];
}

async function getStreamsForSite({ name, baseUrl, mode = "html", title, altTitles = [], year, type, season, episode }) {
  if (!baseUrl || !title) return [];
  const base = baseUrl.replace(/\/+$/, "");

  const rankedPosts = await searchPosts({ base, mode, title, altTitles, year, type, season });
  if (!rankedPosts.length) return [];

  const batches = await Promise.all(
    rankedPosts.map(async ({ item: post, score, matchedTitle }) => {
      try {
        const { data: html } = await axios.get(post.url, {
          timeout: 3800,
          headers: { "User-Agent": UA, Referer: `${base}/` }
        });
        const $ = cheerio.load(String(html));
        const links = [];
        const seenHref = new Set();

        $("a[href], video source[src], video[src], iframe[src]").each((_, el) => {
          const href = toAbsolute($(el).attr("href") || $(el).attr("src") || "", post.url);
          const label = ($(el).attr("aria-label") || $(el).attr("title") || $(el).text() || "").replace(/\s+/g, " ").trim();
          if (!/^https?:\/\//i.test(href) || seenHref.has(href) || isBlockedAsset(href)) return;
          if (!LINK_RE.test(href + " " + label)) return;
          seenHref.add(href);
          links.push({ href, label });
        });

        const epFiltered =
          type === "series" && episode
            ? links.filter((l) => matchesEpisode(l.label + " " + l.href, season, episode))
            : [];
        const selected = epFiltered.length ? epFiltered : links;

        const resolvedBatches = await Promise.all(
          selected.slice(0, 5).map(async (item) => {
            const list = await resolveExtractorUrls(item.href, post.url, 0, `${item.label} ${post.title}`);
            return list.map((res) => ({
              provider: name,
              server: `${name} • ${res.server}`,
              quality: normalizeQuality(`${item.label} ${res.quality} ${post.title}`),
              info: item.label || post.title || title,
              url: res.url,
              headers: res.headers,
              matchScore: score,
              matchedTitle
            }));
          })
        );
        return resolvedBatches.flat().filter((x) => x?.url);
      } catch {
        return [];
      }
    })
  );

  return batches.flat();
}

module.exports = { getStreamsForSite };
