const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrl } = require("./extractors");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LINK_RE = /hubcloud|hubdrive|hubcdn|hblinks|greenmotors|gdflix|megaplay|streamtape|voe\.|pixeldrain|pixelserver|xcloud|gofile|driveleech|vegadrive|fastdl|filebee|filepress|vcloud|gpdl|10gbps|20gbps|gdshine|gamerxyt|workers\.dev|googleusercontent|\.r2\.dev|download|watch|stream|\.mp4(?:\?|$)|\.m3u8(?:\?|$)|\.mkv(?:\?|$)/i;

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matches(candidate, wanted) {
  const a = normalize(candidate);
  const b = normalize(wanted);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const tokens = b.split(" ").filter((t) => t.length > 1);
  if (tokens.length > 0 && tokens.every((x) => a.includes(x))) return true;
  const baseWanted = normalize(String(wanted).split(":")[0]);
  if (baseWanted && baseWanted.length >= 4 && a.includes(baseWanted)) return true;
  return false;
}

function toAbsolute(href, base) {
  try {
    return new URL(href, base).href;
  } catch {
    return "";
  }
}

async function searchPosts({ base, mode = "html", title, year, type }) {
  const cleanTitle = String(title || "").replace(/[:|–—-]+/g, " ").replace(/\s+/g, " ").trim();
  const queryText = `${cleanTitle} ${year || ""}`.trim();
  const q = encodeURIComponent(queryText);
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
        if (url && text) rawPosts.push({ url, title: text });
      });
    }

    const seen = new Set();
    const out = [];
    for (const p of rawPosts) {
      if (!/^https?:\/\//i.test(p.url) || seen.has(p.url)) continue;
      if (!matches(p.title, title)) continue;
      if (type === "movie" && /season\s*\d|s\d{2}e\d{2}|\/series\//i.test(p.title + " " + p.url)) continue;
      if (type === "series" && /-movie-|\/movies\//i.test(p.url) && !/season|episode|s\d{2}/i.test(p.title)) continue;
      seen.add(p.url);
      out.push(p);
      if (out.length >= 2) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function getStreamsForSite({ name, baseUrl, mode = "html", title, year, type, season, episode }) {
  if (!baseUrl || !title) return [];
  const base = baseUrl.replace(/\/+$/, "");

  let posts = await searchPosts({ base, mode, title, year, type });
  if (!posts.length && (year || title.includes(":"))) {
    const shortTitle = title.split(":")[0].trim();
    posts = await searchPosts({ base, mode, title: shortTitle || title, year: "", type });
  }
  if (!posts.length) return [];

  const epRegex =
    type === "series" && season && episode
      ? new RegExp(`s0?${season}[\\s._-]*e0?${episode}|episode[\\s._-]*0?${episode}\\b|ep[\\s._-]*0?${episode}\\b`, "i")
      : null;

  const batches = await Promise.all(
    posts.map(async (post) => {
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
          if (!/^https?:\/\//i.test(href) || seenHref.has(href)) return;
          if (/facebook|twitter|telegram|whatsapp|instagram|youtube\.com\/watch|t\.me\//i.test(href)) return;
          if (!LINK_RE.test(href + " " + label)) return;
          seenHref.add(href);
          links.push({ href, label });
        });

        const epMatches = epRegex ? links.filter((l) => epRegex.test(l.label + " " + l.href)) : [];
        const selected = epMatches.length ? epMatches : links;

        const resolved = await Promise.all(
          selected.slice(0, 4).map(async (item) => {
            const res = await resolveExtractorUrl(item.href, post.url);
            if (!res?.url) return null;
            const qText = `${item.label} ${item.href} ${post.title}`;
            return {
              provider: name,
              server: `${name} • ${res.server}`,
              quality: /2160|4k/i.test(qText)
                ? "4K"
                : /1440|2k/i.test(qText)
                ? "1440p"
                : /1080/i.test(qText)
                ? "1080p"
                : /720/i.test(qText)
                ? "720p"
                : /480/i.test(qText)
                ? "480p"
                : "HD",
              info: item.label || post.title || title,
              url: res.url,
              headers: res.headers
            };
          })
        );
        return resolved.filter(Boolean);
      } catch {
        return [];
      }
    })
  );

  return batches.flat();
}

module.exports = { getStreamsForSite, normalize, matches };

