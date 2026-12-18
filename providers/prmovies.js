const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrls, toAbsolute, getOrigin } = require("./extractors");
const { pickBestMatch } = require("./titleMatcher");

const MIRRORS = [
  "https://prmovies.style",
  "https://prmovies.com.cv",
  "https://prmovies.kids",
  "https://prmovies.coupons",
  "https://prmovies.com"
];
const UA = "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.82 Mobile Safari/537.36";
const HEADERS = { "User-Agent": UA, Accept: "text/html,*/*", Cookie: "domain-alert=1" };

async function resolveSpeedostream(embedUrl) {
  try {
    const clean = embedUrl.startsWith("//") ? `https:${embedUrl}` : embedUrl;
    const host = getOrigin(clean);
    const { data } = await axios.get(clean, { timeout: 3500, headers: { ...HEADERS, Referer: `${host}/` } });
    const html = String(data || "");
    if (/embeds disabled/i.test(html)) return null;
    const m3u8 = html.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i)?.[1]
      || html.match(/sources\s*:\s*\[\s*\{?\s*file\s*:\s*["']([^"']+)["']/i)?.[1];
    if (!m3u8) return null;
    return { server: "Speedostream", url: m3u8, quality: "720p", headers: { "User-Agent": UA, Referer: `${host}/` } };
  } catch { return null; }
}

async function resolveVidsrc(embedUrl, referer) {
  try {
    const clean = embedUrl.startsWith("//") ? `https:${embedUrl}` : embedUrl;
    const r1 = await axios.get(clean, { timeout: 3500, headers: { ...HEADERS, Referer: referer } });
    const iframe = cheerio.load(String(r1.data || ""))("iframe[src]").first().attr("src");
    if (!iframe) return null;
    const pUrl = toAbsolute(iframe, clean);
    const r2 = await axios.get(pUrl, { timeout: 3500, headers: { ...HEADERS, Referer: clean } });
    const html = String(r2.data || "");
    const m3u8 = html.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i)?.[1]
      || html.match(/https:[^"' ]+\.m3u8[^"' ]*/i)?.[0];
    if (!m3u8) return null;
    return { server: "VidSrc", url: m3u8, quality: "720p", headers: { "User-Agent": UA, Referer: pUrl } };
  } catch { return null; }
}

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  let html = "";
  let base = MIRRORS[0];

  try {
    const win = await Promise.any(
      MIRRORS.map(async (m) => {
        const r = await axios.get(`${m}/?s=${encodeURIComponent(title.trim())}`, { timeout: 3500, headers: { ...HEADERS, Referer: `${m}/` } });
        const body = String(r.data || "");
        if (r.status === 200 && body.includes("ml-item")) return { html: body, base: m };
        throw new Error("No results");
      })
    );
    html = win.html;
    base = win.base;
  } catch {
    return [];
  }

  try {
    const $ = cheerio.load(html);
    const cands = [];
    $(".ml-item").each((_, el) => {
      const a = $(el).find("a.ml-mask").first();
      const href = toAbsolute(a.attr("href") || "", base);
      const name = a.attr("oldtitle") || a.attr("title") || $(el).find(".mli-info h2").text().trim() || "";
      if (href && name) cands.push({ url: href, title: name, type: href.includes("/series/") ? "series" : "movie" });
    });

    const picked = pickBestMatch(cands, title, (c) => c.title, { year, type, season, altTitles }, 48);
    if (!picked) return [];

    const iRes = await axios.get(picked.item.url, { timeout: 3500, headers: { ...HEADERS, Referer: `${base}/` } });
    let pageUrl = picked.item.url;
    let pHtml = String(iRes.data || "");

    if (type === "series" && picked.item.url.includes("/series/")) {
      const $i = cheerio.load(pHtml);
      let epHref = "";
      $i("#seasons .tvseason").each((_, sEl) => {
        const st = $i(sEl).find(".les-title strong").text();
        const sNum = parseInt(st.match(/season\s*(\d+)/i)?.[1] || "1", 10);
        if (sNum !== Number(season)) return;
        $i(sEl).find(".les-content a[href]").each((_, a) => {
          const epNum = parseInt($i(a).text().match(/episode\s*[-:]?\s*(\d+)/i)?.[1] || "0", 10);
          if (epNum === Number(episode)) epHref = toAbsolute($i(a).attr("href") || "", picked.item.url);
        });
      });
      if (!epHref) return [];
      pageUrl = epHref;
      const eRes = await axios.get(pageUrl, { timeout: 3500, headers: { ...HEADERS, Referer: picked.item.url } });
      pHtml = String(eRes.data || "");
    }

    const $p = cheerio.load(pHtml);
    const embeds = [];
    $p("#player2 iframe[src], #content-embed iframe[src], div.movieplay iframe[src], #list-downloads a[href*='speedostream']").each((_, el) => {
      const u = $p(el).attr("src") || $p(el).attr("href") || "";
      if (u) embeds.push(toAbsolute(u, pageUrl));
    });

    const results = [];
    const seen = new Set();
    const batches = await Promise.all(
      [...new Set(embeds)].slice(0, 5).map(async (u) => {
        if (u.includes("speedostream")) {
          const s = await resolveSpeedostream(u);
          return s ? [s] : [];
        }
        if (u.includes("vidsrc")) {
          const s = await resolveVidsrc(u, pageUrl);
          return s ? [s] : [];
        }
        return resolveExtractorUrls(u, pageUrl);
      })
    );

    for (const r of batches.flat()) {
      if (!r?.url || seen.has(r.url)) continue;
      seen.add(r.url);
      results.push({
        provider: "Prmovies",
        server: `🎬 Prmovies • ${r.server}`,
        quality: r.quality || "720p",
        lang: "HI",
        info: `Prmovies • ${r.server}`,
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
