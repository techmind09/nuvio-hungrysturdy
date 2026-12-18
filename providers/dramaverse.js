const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, decodeSafelink, toAbsolute, isBlockedAsset, MOBILE_UA } = require("./extractors");
const { pickBestMatch, matchesEpisode, normalizeQuality } = require("./titleMatcher");

const BASE_URL = (process.env.DRAMAVERSE_URL || "https://mydverse.com").replace(/\/+$/, "");
const HEADERS = { "User-Agent": MOBILE_UA, Accept: "text/html,*/*", "Accept-Language": "en-US,en;q=0.9,hi;q=0.8", Referer: `${BASE_URL}/` };
const HOST_RE = /xcloud|terabox|1024tera|pixeldrain|drive\.google|docs\.google|googleusercontent|gdflix|gdtot|filepress|hubcloud|hubdrive|workers\.dev|r2\.dev/i;

async function followIntermediate(url) {
  if (/blogspot\.com|mydverse0|terabox|1024tera|\.m3u8/i.test(url)) return url;
  if (url.includes("sohojgyan.com") || /[?&]code=/.test(url)) {
    const dec = await decodeSafelink(url, url);
    if (dec) return dec;
  }
  let cur = url;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await axios.get(cur, { timeout: 3500, headers: HEADERS, maxRedirects: 0, validateStatus: () => true });
      const loc = r.headers?.location;
      if (loc) {
        const next = toAbsolute(loc, cur);
        if (next.includes("sohojgyan.com") || /[?&]code=/.test(next)) {
          const dec = await decodeSafelink(next, next);
          if (dec) return dec;
        }
        cur = next;
        if (/blogspot\.com|mydverse0|xcloud|terabox|1024tera/i.test(cur)) return cur;
        continue;
      }
      const html = String(r.data || "");
      const code = html.match(/[?&]code=([A-Za-z0-9_-]+)/)?.[1] || html.match(/safelink_code["']?\s*[,:]\s*["']([A-Za-z0-9_-]+)["']/)?.[1];
      if (code) {
        const dec = await decodeSafelink(`https://safe.sohojgyan.com/?code=${code}`, cur);
        if (dec) return dec;
      }
      const blog = html.match(/https?:\/\/[a-zA-Z0-9.-]*blogspot\.com\/p\/[^\s"'<>]+/i)?.[0];
      if (blog) return blog;
      break;
    } catch { break; }
  }
  return cur;
}

function parseEpLinks(doc, baseUrl) {
  const out = [];
  const epItems = doc("div.EpItem");
  if (epItems.length) {
    epItems.each((i, el) => {
      const epText = doc(el).find(".EpName").text().trim();
      const epNum = parseInt(epText.match(/(?:episode|ep|e)\s*0*(\d+)/i)?.[1] || epText.match(/\b0*(\d+)\b/)?.[1] || "", 10) || (i + 1);
      doc(el).find("a[href]").each((_, a) => {
        const href = toAbsolute(doc(a).attr("href") || "", baseUrl);
        if (href && !isBlockedAsset(href) && !href.includes("blogspot.com")) out.push({ epNum, url: href });
      });
    });
    return out;
  }
  let idx = 1;
  doc("#postBody a[href], .entry-content a[href], .post-body a[href]").each((_, a) => {
    const href = toAbsolute(doc(a).attr("href") || "", baseUrl);
    if (href && !isBlockedAsset(href) && !href.includes("blogspot.com") && HOST_RE.test(href)) {
      const ctx = doc(a).parent().find(".EpName").text() || doc(a).text();
      const epNum = parseInt(ctx.match(/(?:episode|ep|e)\s*0*(\d+)/i)?.[1] || "", 10) || idx++;
      out.push({ epNum, url: href });
    }
  });
  return out;
}

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  try {
    const { data } = await axios.get(`${BASE_URL}/?s=${encodeURIComponent(title)}`, { timeout: 3800, headers: HEADERS });
    const $ = cheerio.load(String(data || ""));
    const posts = [];
    $("li.post-item, article.item-list, div.post-element").each((_, el) => {
      const a = $(el).find("h2.post-title a, h3.post-title a, a.post-thumb").first();
      const href = toAbsolute(a.attr("href") || "", BASE_URL);
      const text = a.text().trim() || a.attr("aria-label")?.split("|")[0]?.trim() || "";
      if (href && text) posts.push({ url: href, title: text });
    });

    const picked = pickBestMatch(posts, title, (p) => p.title, { year, type, season, altTitles }, 48);
    if (!picked) return [];

    const postRes = await axios.get(picked.item.url, { timeout: 3800, headers: HEADERS });
    const $p = cheerio.load(String(postRes.data || ""));

    let epLinks = parseEpLinks($p, picked.item.url);
    if (!epLinks.length) {
      const cands = new Set();
      $p(".btn-container a.btn-slide[href], a.btn-slide[href], .entry-content a[href], .post-body a[href], a.button[href]").each((_, el) => {
        const href = toAbsolute($p(el).attr("href") || "", picked.item.url);
        if (!href || href === picked.item.url || isBlockedAsset(href)) return;
        if (/blogspot|sohojgyan|xcloud|terabox|1024tera|pixeldrain|drive\.google|hubcloud|gdflix/i.test(href) || !href.startsWith(BASE_URL)) {
          cands.add(href);
        }
      });

      const rawLinks = String(postRes.data || "").replace(/\\\//g, "/").match(/https?:\/\/[a-zA-Z0-9.-]*(?:blogspot\.com|sohojgyan\.[a-z]+|xcloud[0-9]*\.[a-z]+|1024tera\.[a-z]+|terabox\.[a-z]+|pixeldrain\.[a-z]+|drive\.google\.com)\/[^\s"'<>\\]+/gi) || [];
      for (const rl of rawLinks) {
        if (!isBlockedAsset(rl) && !/\/feeds\/|favicon|blogger\.com/i.test(rl)) cands.add(rl.replace(/&amp;/g, "&"));
      }
      const resolvedCands = await Promise.all([...cands].slice(0, 6).map((u) => followIntermediate(u)));
      for (const rc of resolvedCands) {
        if (/blogspot\.com|mydverse0/i.test(rc)) {
          try {
            const bRes = await axios.get(rc, { timeout: 3500, headers: HEADERS });
            epLinks.push(...parseEpLinks(cheerio.load(String(bRes.data || "")), rc));
          } catch {}
        } else if (HOST_RE.test(rc)) {
          epLinks.push({ epNum: Number(episode) || 1, url: rc });
        }
      }
    }

    if (!epLinks.length) return [];
    const targetEp = Number(episode) || 1;
    const filtered = type === "series" ? epLinks.filter((e) => e.epNum === targetEp || matchesEpisode(e.url, season, targetEp)) : epLinks;
    const selected = (filtered.length ? filtered : epLinks).slice(0, 5);

    const results = [];
    const seen = new Set();
    const batches = await Promise.all(selected.map((e) => resolveExtractorUrls(e.url, picked.item.url)));
    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "DramaVerse",
        server: `💫 DramaVerse • ${r.server}`,
        quality: normalizeQuality(r.quality || "HD"),
        lang: "HI",
        info: `DramaVerse • ${r.server}`,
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
