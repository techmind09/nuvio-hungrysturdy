const axios = require("axios");
const cheerio = require("cheerio");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function detectHost(url = "") {
  const u = String(url).toLowerCase();
  if (u.includes("hubcloud")) return "HubCloud";
  if (u.includes("gdflix")) return "GDFlix";
  if (u.includes("megaplay")) return "MegaPlay";
  if (u.includes("pixeldrain.")) return "Pixeldrain";
  if (u.includes("voe.")) return "Voe";
  if (u.includes("streamtape.")) return "StreamTape";
  if (u.includes("gofile.")) return "GoFile";
  if (u.includes("vegadrive.")) return "VegaDrive";
  if (u.includes("fastdl.")) return "FastDL";
  if (u.includes("filebee.")) return "FileBee";
  if (u.includes("filepress.")) return "FilePress";
  if (u.includes("vcloud.")) return "VCloud";
  if (u.includes("gdshine.")) return "GDShine";
  if (u.includes("greenmotors.")) return "GreenMotors";
  if (u.includes("hubcdn.")) return "HubCDN";
  if (u.includes("hubdrive.")) return "HubDrive";
  if (u.includes("hblinks.")) return "HBLinks";
  if (u.includes("4khdhub.")) return "4KHDHub";
  if (u.includes("10gbps.") || u.includes("gamerxyt.")) return "10Gbps";
  if (u.includes(".r2.dev") || u.includes("r2.cloudflarestorage.com")) return "Cloudflare R2";
  if (u.includes("googleusercontent.com") || u.includes("drive.google.com") || u.includes("driveleech")) return "GDrive";
  if (u.includes("workers.dev")) return "Worker";
  return "Direct / Embed";
}

function isDirectPlayableUrl(url = "") {
  const u = String(url).toLowerCase();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/\.(?:mp4|m3u8|mkv|webm|mpd)(?:\?|$)/i.test(u)) return true;
  if (/pixeldrain\.(?:com|dev|net)\/api\/file\//i.test(u)) return true;
  if (/video-downloads\.googleusercontent\.com|r2\.cloudflarestorage\.com|\.r2\.dev\//i.test(u)) return true;
  return false;
}

function unescapeUrl(raw = "") {
  return String(raw)
    .replace(/\\u0026/gi, "&")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .trim();
}

function toAbsolute(href, base) {
  try {
    return new URL(href, base).href;
  } catch {
    return "";
  }
}

async function resolveGoFile(hostUrl) {
  const match = hostUrl.match(/gofile\.io\/d\/([a-zA-Z0-9]+)/i);
  if (!match?.[1]) return null;
  try {
    const acc = await axios.post("https://api.gofile.io/accounts", {}, { timeout: 3500, headers: { "User-Agent": UA } });
    const token = acc?.data?.data?.token;
    if (!token) return null;
    const { data } = await axios.get(`https://api.gofile.io/contents/${match[1]}?wt=4fd6sg89d7s6`, {
      timeout: 4000,
      headers: { "User-Agent": UA, Authorization: `Bearer ${token}` }
    });
    const children = Object.values(data?.data?.children || {});
    const video = children.find((c) => c?.link && /\.(?:mp4|mkv|m3u8|webm)$/i.test(c?.name || c?.link));
    const picked = video || children.find((c) => c?.link);
    if (!picked?.link) return null;
    return {
      server: "GoFile",
      url: picked.link,
      headers: { "User-Agent": UA, Cookie: `accountToken=${token}` }
    };
  } catch {
    return null;
  }
}

async function resolveExtractorUrl(hostUrl, referer = "", depth = 0) {
  if (!hostUrl || !/^https?:\/\//i.test(hostUrl) || depth > 3) return null;

  const host = detectHost(hostUrl);
  const headers = {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    ...(referer ? { Referer: referer } : {})
  };

  try {
    // 1. Direct media fast-path
    if (isDirectPlayableUrl(hostUrl)) {
      return { server: host, url: hostUrl, headers };
    }

    // 2. Pixeldrain (.com / .dev / .net) direct API download stream
    if (host === "Pixeldrain") {
      const match = hostUrl.match(/pixeldrain\.(com|dev|net)\/(?:u|l)\/([a-zA-Z0-9]+)/i);
      if (match?.[2]) {
        const tld = match[1].toLowerCase();
        return {
          server: "Pixeldrain",
          url: `https://pixeldrain.${tld}/api/file/${match[2]}?download`,
          headers: { "User-Agent": UA, Referer: `https://pixeldrain.${tld}/` }
        };
      }
    }

    // 3. GoFile API
    if (host === "GoFile") {
      const gf = await resolveGoFile(hostUrl);
      if (gf?.url) return gf;
    }

    // 4. Fetch HTML / intermediate page
    const resp = await axios.get(hostUrl, {
      headers,
      timeout: 4500,
      maxRedirects: 4,
      validateStatus: (s) => s >= 200 && s < 400
    });

    const contentType = String(resp.headers?.["content-type"] || "").toLowerCase();
    const finalUrl = resp.request?.res?.responseUrl || hostUrl;
    if (contentType.startsWith("video/") || contentType.includes("mpegurl") || contentType.includes("dash+xml") || isDirectPlayableUrl(finalUrl)) {
      return {
        server: detectHost(finalUrl),
        url: finalUrl,
        headers: { "User-Agent": UA, Referer: hostUrl }
      };
    }

    const html = typeof resp.data === "string" ? resp.data : "";
    if (!html) return null;

    // 5. JS / Meta redirects (HubCloud, VCloud, HubCDN, Gamerxyt)
    if (depth < 3) {
      const jsRedir = html.match(/(?:window\.location(?:\.href|\.replace)?|location\.href)\s*(?:=|\()\s*['"]([^'"]+)['"]/i);
      if (jsRedir?.[1]) {
        const nextUrl = toAbsolute(unescapeUrl(jsRedir[1]), finalUrl);
        if (nextUrl && nextUrl !== finalUrl && nextUrl !== hostUrl) {
          const hop = await resolveExtractorUrl(nextUrl, finalUrl, depth + 1);
          if (hop?.url) return hop;
        }
      }

      const varUrl = html.match(/var\s+url\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
      if (varUrl?.[1]) {
        const nextUrl = unescapeUrl(varUrl[1]);
        if (nextUrl !== finalUrl) {
          const hop = await resolveExtractorUrl(nextUrl, finalUrl, depth + 1);
          if (hop?.url) return hop;
        }
      }

      const metaRedir = html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^;]+;\s*url=([^"']+)/i);
      if (metaRedir?.[1]) {
        const nextUrl = toAbsolute(metaRedir[1].trim(), finalUrl);
        if (nextUrl && nextUrl !== finalUrl) {
          const hop = await resolveExtractorUrl(nextUrl, finalUrl, depth + 1);
          if (hop?.url) return hop;
        }
      }
    }

    // 6. Direct media URLs in raw or escaped scripts (JWPlayer, Plyr, JSON)
    const cleanHtml = html.replace(/\\\//g, "/");
    const mediaPatterns = [
      /(https?:\/\/[^\s"'<>\\]+\.(?:m3u8|mp4|mkv|mpd)(?:\?[^\s"'<>\\]*)?)/i,
      /(https?:\/\/[^\s"'<>\\]*pixeldrain\.(?:com|dev|net)\/(?:u|api\/file)\/[a-zA-Z0-9]+[^\s"'<>\\]*)/i,
      /(https?:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>\\]+)/i,
      /(https?:\/\/[^\s"'<>\\]+\.r2\.dev\/[^\s"'<>\\]+)/i,
      /(https?:\/\/[^\s"'<>\\]+r2\.cloudflarestorage\.com\/[^\s"'<>\\]+)/i
    ];

    for (const re of mediaPatterns) {
      const m = cleanHtml.match(re);
      if (m?.[1]) {
        const found = unescapeUrl(m[1]);
        if (/pixeldrain\.(?:com|dev|net)\/u\//i.test(found)) {
          return resolveExtractorUrl(found, finalUrl, depth + 1);
        }
        return {
          server: detectHost(found) !== "Direct / Embed" ? detectHost(found) : host,
          url: found,
          headers: { "User-Agent": UA, Referer: finalUrl }
        };
      }
    }

    // 7. DOM parsing: <video>, download/mirror buttons (HubCloud / GDFlix / VCloud / 10Gbps), iframes
    const $ = cheerio.load(html);
    const sourceSrc = $("video source[src], video[src]").first().attr("src");
    if (sourceSrc) {
      const absSrc = toAbsolute(sourceSrc, finalUrl);
      if (absSrc) {
        return { server: host, url: absSrc, headers: { "User-Agent": UA, Referer: finalUrl } };
      }
    }

    if (depth < 3) {
      const buttonCandidates = [];
      $("a[href]").each((_, el) => {
        const href = toAbsolute($(el).attr("href") || "", finalUrl);
        const text = $(el).text().replace(/\s+/g, " ").trim();
        if (!href || href === finalUrl || href === hostUrl) return;
        if (isDirectPlayableUrl(href)) {
          buttonCandidates.unshift({ href, priority: 1 });
        } else if (/pixeldrain|fsl|10gbps|hubcdn|hubcloud|vcloud|gdflix|fastdl|driveleech|workers\.dev|googleusercontent|gamerxyt|r2\.dev|download/i.test(href + " " + text)) {
          buttonCandidates.push({ href, priority: 2 });
        }
      });

      for (const cand of buttonCandidates.slice(0, 3)) {
        const hop = await resolveExtractorUrl(cand.href, finalUrl, depth + 1);
        if (hop?.url) return hop;
      }

      const iframeSrc = $("iframe[src]")
        .map((_, el) => toAbsolute($(el).attr("src") || "", finalUrl))
        .get()
        .find((u) => /^https?:\/\//i.test(u) && !/google|facebook|disqus|recaptcha|ads/i.test(u));

      if (iframeSrc) {
        return resolveExtractorUrl(iframeSrc, finalUrl, depth + 1);
      }
    }

    return null;
  } catch {
    return null;
  }
}

module.exports = { detectHost, isDirectPlayableUrl, resolveExtractorUrl };
