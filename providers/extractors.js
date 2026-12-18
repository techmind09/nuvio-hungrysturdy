const axios = require("axios");
const cheerio = require("cheerio");
const { normalizeQuality } = require("./titleMatcher");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MOBILE_UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

let urlsCache = { data: null, exp: 0 };

async function getDynamicBaseUrl(key, fallback) {
  try {
    if (!urlsCache.data || Date.now() > urlsCache.exp) {
      const { data } = await axios.get(
        "https://raw.githubusercontent.com/SaurabhKaperwan/Utils/refs/heads/main/urls.json",
        { timeout: 3000 }
      );
      if (data && typeof data === "object") {
        urlsCache = { data, exp: Date.now() + 30 * 60 * 1000 };
      }
    }
    const val = urlsCache.data?.[key];
    return typeof val === "string" && val.startsWith("http") ? val.replace(/\/+$/, "") : fallback;
  } catch {
    return fallback;
  }
}

function detectHost(url = "") {
  const u = String(url).toLowerCase();
  if (u.includes("hubcloud") || u.includes("gamerxyt")) return "HubCloud";
  if (u.includes("gdflix") || u.includes("gdlink")) return "GDFlix";
  if (u.includes("multicloudlinks")) return "MultiCloud";
  if (u.includes("dlinstant") || u.includes("reqinstant")) return "DLInstant";
  if (u.includes("howblogs")) return "HowBlogs";
  if (u.includes("kmcloud") || u.includes("skydrop") || u.includes("magiclinks")) return "KMCloud";
  if (u.includes("mcloud.")) return "mCloud";
  if (u.includes("vegadrive.")) return "VegaDrive";
  if (u.includes("dotflix.")) return "DOTFLIX";
  if (u.includes("drive.olamovies")) return "OMDrive";
  if (u.includes("hbplay.pages.dev")) return "HBPlay";
  if (u.includes("fuckingfast.net")) return "BuzzServer";
  if (u.includes("goflix.sbs")) return "GoFlix";
  if (u.includes("send.now")) return "SendNow";
  if (u.includes("vikingfile.")) return "VikingFile";
  if (u.includes("buzzheavier.") || u.includes("bzzhr.co")) return "Buzzheavier";
  if (u.includes("pixeldrain.") || u.includes("pixelserver")) return "Pixeldrain";
  if (u.includes("xcloud")) return "XCloud";
  if (u.includes("terabox") || u.includes("1024tera") || u.includes("terasharelink") || u.includes("4funbox") || u.includes("mirrobox") || u.includes("nephobox")) return "TeraBox";
  if (u.includes("voe.")) return "Voe";
  if (u.includes("streamtape.") || u.includes("shavetape.") || u.includes("strcloud.") || u.includes("strtape.") || u.includes("stape.fun")) return "StreamTape";
  if (u.includes("gofile.")) return "GoFile";
  if (u.includes("ravok.buzz")) return "RavokBuzz";
  if (u.includes("flixcloud.")) return "FlixCloud";
  if (u.includes("abyssplayer.") || u.includes("abysscdn.") || u.includes("short.icu")) return "AbyssPlayer";
  if (u.includes("fastdl.")) return "FastDL";
  if (u.includes("filebee.")) return "FileBee";
  if (u.includes("filepress.")) return "FilePress";
  if (u.includes("vcloud.")) return "VCloud";
  if (u.includes("hubcdn.")) return "HubCDN";
  if (u.includes("hubdrive.") || u.includes("drivehub")) return "HubDrive";
  if (u.includes("hblinks.")) return "HBLinks";
  if (u.includes("megaplay")) return "MegaPlay";
  if (u.includes("4khdhub.")) return "4KHDHub";
  if (u.includes("10gbps.") || u.includes("20gbps.")) return "10Gbps";
  if (u.includes(".r2.dev") || u.includes("r2.cloudflarestorage.com")) return "Cloudflare R2";
  if (u.includes("googleusercontent.com") || u.includes("drive.google.com") || u.includes("docs.google.com") || u.includes("driveleech")) return "GDrive";
  if (u.includes("workers.dev")) return "Worker";
  return "Direct";
}

function isBlockedAsset(url = "") {
  const u = String(url).toLowerCase();
  return !u.startsWith("http") ||
    /\.(?:webp|jpg|jpeg|png|gif|svg|ico|css|js|woff2?)(?:\?|$)/i.test(u) ||
    u.includes("t.me/") || u.includes("telegram") || u.includes("whatsapp") ||
    u.includes("facebook.com") || u.includes("twitter.com") || u.includes("instagram.com") ||
    u.includes("kmphotos.") || u.includes("download99.php") ||
    u.includes("ardance.org") || u.includes("invoke_layer") || u.includes("machb.org") ||
    u.includes("5gvci.com") || u.includes("llvpn.com") || u.includes("zeusy.wiki") ||
    u.includes("viinyzfu.com") || u.includes("join4ra.com");
}

function isDirectPlayableUrl(url = "") {
  const u = String(url).toLowerCase();
  if (!/^https?:\/\//i.test(u) || isBlockedAsset(u)) return false;
  const path = u.split("?")[0].split("#")[0];
  if (path.endsWith(".php") || path.endsWith(".html")) return false;
  if (/\.(?:mp4|m3u8|mkv|webm|mpd)$/.test(path)) return true;
  if (/pixeldrain\.(?:com|dev|net)\/api\/file\//.test(u)) return true;
  if (/video-downloads\.googleusercontent\.com|r2\.cloudflarestorage\.com|\.r2\.dev\//.test(u)) return true;
  return false;
}

function unescapeUrl(raw = "") {
  return String(raw)
    .replace(/\\u0026/gi, "&")
    .replace(/\\u003d/gi, "=")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .trim();
}

function toAbsolute(href, base) {
  try {
    return new URL(unescapeUrl(href), base).href;
  } catch {
    return "";
  }
}

function getOrigin(url = "") {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

function b64Decode(str) {
  try {
    const norm = String(str).replace(/-/g, "+").replace(/_/g, "/").trim();
    const pad = norm + "=".repeat((4 - (norm.length % 4)) % 4);
    return Buffer.from(pad, "base64").toString("utf8").trim();
  } catch {
    return "";
  }
}

function unpackBase64Chunks(html = "") {
  const chunks = [];
  const re = /["']([A-Za-z0-9+/=]{40,})["']/g;
  let m;
  let count = 0;
  while ((m = re.exec(html)) && count < 12) {
    const decoded = b64Decode(m[1]);
    if (decoded && decoded.includes("http")) {
      chunks.push(decoded);
      count++;
    }
  }
  return chunks.join("\n");
}

function cleanMediaCandidates(html = "", baseUrl = "") {
  const text = html.replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/\\u0026/gi, "&");
  const found = [];
  const seen = new Set();
  const patterns = [
    /(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4|mkv|webm|mpd)(?:\?[^\s"'<>]*)?)/gi,
    /(https?:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>]+)/gi,
    /(https?:\/\/[^\s"'<>]*r2\.cloudflarestorage\.com\/[^\s"'<>]+)/gi,
    /(https?:\/\/[^\s"'<>]+\.r2\.dev\/[^\s"'<>]+)/gi
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) && found.length < 15) {
      const cleaned = toAbsolute(m[1].replace(/[,;)}\]]+$/, ""), baseUrl);
      if (cleaned && !isBlockedAsset(cleaned) && !seen.has(cleaned)) {
        seen.add(cleaned);
        found.push(cleaned);
      }
    }
  }
  return found;
}

// ---------- Safelink (safe.sohojgyan.com) ----------
async function decodeSafelink(url, referer = "") {
  const codeMatch = String(url).match(/[?&]code=([^&#]+)/i);
  if (!codeMatch?.[1]) return null;
  const code = decodeURIComponent(codeMatch[1]).trim();
  if (!code) return null;
  try {
    const { data } = await axios.get(`https://safe.sohojgyan.com/api/decode/${encodeURIComponent(code)}`, {
      timeout: 3500,
      headers: { "User-Agent": MOBILE_UA, Accept: "application/json, text/plain, */*", Referer: referer || url }
    });
    const orig = data?.success ? data?.data?.original_url : "";
    return orig && orig.startsWith("http") ? unescapeUrl(orig) : null;
  } catch {
    return null;
  }
}

// ---------- Pixeldrain ----------
function extractPixeldrain(url) {
  const m = String(url).match(/pixeldrain\.(com|dev|net)\/(?:u|api\/file|l)\/([a-zA-Z0-9_-]+)/i);
  if (!m?.[2]) return null;
  const tld = m[1].toLowerCase();
  return [{
    server: "Pixeldrain",
    url: `https://pixeldrain.${tld}/api/file/${m[2]}?download`,
    quality: "HD",
    headers: { "User-Agent": UA, Referer: `https://pixeldrain.${tld}/` }
  }];
}

// ---------- GoFile ----------
async function extractGoFile(url) {
  const m = String(url).match(/gofile\.io\/d\/([a-zA-Z0-9]+)/i);
  if (!m?.[1]) return [];
  try {
    const acc = await axios.post("https://api.gofile.io/accounts", {}, { timeout: 3000, headers: { "User-Agent": UA } });
    const token = acc?.data?.data?.token;
    if (!token) return [];
    const { data } = await axios.get(`https://api.gofile.io/contents/${m[1]}?wt=4fd6sg89d7s6`, {
      timeout: 3500,
      headers: { "User-Agent": UA, Authorization: `Bearer ${token}`, Origin: "https://gofile.io", Referer: "https://gofile.io/" }
    });
    const children = Object.values(data?.data?.children || {});
    return children
      .filter((c) => c?.link)
      .slice(0, 4)
      .map((c) => ({
        server: "GoFile",
        url: c.link,
        quality: normalizeQuality(c.name || c.link),
        info: c.name || "GoFile",
        headers: { "User-Agent": UA, Cookie: `accountToken=${token}` }
      }));
  } catch {
    return [];
  }
}

// ---------- HBPlay (?u=base64) ----------
function extractHbPlay(url) {
  try {
    const u = new URL(url);
    const enc = u.searchParams.get("u");
    if (!enc) return [];
    const decoded = unescapeUrl(b64Decode(enc));
    if (!decoded.startsWith("http")) return [];
    return [{ server: "HBPlay", url: decoded, quality: normalizeQuality(decoded), headers: { "User-Agent": MOBILE_UA } }];
  } catch {
    return [];
  }
}

// ---------- FuckingFast / BuzzServer ----------
async function extractFuckingFast(url) {
  try {
    const { data } = await axios.get(url, { timeout: 3500, headers: { "User-Agent": UA } });
    const html = String(data || "");
    const m = html.match(/window\.open\(["'](https?:\/\/fuckingfast\.net\/dl\/[^"']+)["']\)/i)
      || html.match(/["'](https?:\/\/fuckingfast\.net\/dl\/[^"']+)["']/i);
    if (!m?.[1]) return [];
    return [{ server: "BuzzServer", url: unescapeUrl(m[1]), quality: "HD", headers: { "User-Agent": UA, Referer: url } }];
  } catch {
    return [];
  }
}

// ---------- GDrive ----------
async function extractGDrive(url) {
  const m = String(url).match(/(?:\/d\/|id=)([a-zA-Z0-9_-]{15,})/);
  if (!m?.[1]) return [];
  const fileId = m[1];
  const headers = { "User-Agent": MOBILE_UA, Referer: "https://drive.google.com/", Accept: "*/*" };
  const cand = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
  try {
    const resp = await axios.get(cand, { timeout: 3200, headers, maxRedirects: 0, validateStatus: () => true });
    const loc = resp.headers?.location;
    if (loc && loc.startsWith("http")) {
      return [{ server: "GDrive", url: unescapeUrl(loc), quality: "HD", headers }];
    }
  } catch {}
  return [{ server: "GDrive", url: cand, quality: "HD", headers }];
}

// ---------- StreamTape (all 7 mirrors) ----------
async function extractStreamTape(url, referer = "") {
  try {
    let normalized = String(url).replace(/streamtape\.to|streamtape\.net|streamtape\.xyz|shavetape\.cash|strcloud\.link|strtape\.tech|stape\.fun/gi, "streamtape.com");
    normalized = normalized.replace(/\/v\//i, "/e/");
    const { data } = await axios.get(normalized, {
      timeout: 3800,
      headers: { "User-Agent": MOBILE_UA, Referer: referer || "https://hindidrama.net/" }
    });
    const html = String(data || "");
    const m = html.match(/document\.getElementById\(['"](?:no)?robotlink['"]\)\.innerHTML\s*=\s*["']([^"']+)["']\s*\+\s*\(?["']([^"']+)["']\)?\.substring\((\d+)\)(?:\.substring\((\d+)\))?/);
    if (!m) return [];
    let part2 = m[2];
    const sub1 = parseInt(m[3], 10) || 0;
    const sub2 = parseInt(m[4], 10) || 0;
    if (sub1 > 0 && part2.length > sub1) part2 = part2.slice(sub1);
    if (sub2 > 0 && part2.length > sub2) part2 = part2.slice(sub2);
    let finalUrl = `${m[1]}${part2}`;
    if (finalUrl.startsWith("//")) finalUrl = `https:${finalUrl}`;
    else if (finalUrl.startsWith("/")) finalUrl = `https:/${finalUrl}`;
    if (!finalUrl.includes("stream=1")) finalUrl += finalUrl.includes("?") ? "&stream=1" : "?stream=1";
    return [{ server: "StreamTape", url: finalUrl, quality: "HD", headers: { "User-Agent": MOBILE_UA, Referer: normalized } }];
  } catch {
    return [];
  }
}

// ---------- Voe (voe.sx / voe.to / voe.co) ----------
async function extractVoe(url, referer = "") {
  try {
    const resp = await axios.get(url, { timeout: 3800, headers: { "User-Agent": MOBILE_UA, Referer: referer || url } });
    let html = String(resp.data || "");
    let activeUrl = url;
    const redir = html.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (redir?.[1]) {
      activeUrl = unescapeUrl(redir[1]);
      const r2 = await axios.get(activeUrl, { timeout: 3800, headers: { "User-Agent": MOBILE_UA, Referer: url } });
      html = String(r2.data || "");
    }
    const headers = { "User-Agent": MOBILE_UA, Referer: activeUrl, Origin: getOrigin(activeUrl) };
    const out = [];
    const hlsB64 = html.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/i)?.[1];
    const mp4B64 = html.match(/['"]mp4['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/i)?.[1];
    if (hlsB64) {
      const dec = b64Decode(hlsB64);
      if (dec.startsWith("http")) out.push({ server: "Voe HLS", url: dec, quality: "1080p", headers });
    }
    if (mp4B64) {
      const dec = b64Decode(mp4B64);
      if (dec.startsWith("http")) out.push({ server: "Voe MP4", url: dec, quality: "1080p", headers });
    }
    if (!out.length) {
      for (const u of cleanMediaCandidates(html, activeUrl).slice(0, 2)) {
        out.push({ server: "Voe", url: u, quality: normalizeQuality(u), headers });
      }
    }
    return out;
  } catch {
    return [];
  }
}

// ---------- HubCloud / GamerXYT / HubCDN ----------
async function extractHubCloud(url, referer = "", qualityHint = "") {
  const out = [];
  const seen = new Set();
  const add = (server, mediaUrl, ref = url, q = "") => {
    const clean = unescapeUrl(mediaUrl);
    if (!clean.startsWith("http") || isBlockedAsset(clean) || seen.has(clean)) return;
    seen.add(clean);
    out.push({
      server,
      url: clean,
      quality: normalizeQuality(`${q} ${qualityHint} ${clean}`),
      headers: { "User-Agent": MOBILE_UA, ...(ref ? { Referer: ref } : {}) }
    });
  };

  try {
    const resp = await axios.get(unescapeUrl(url), {
      timeout: 4200,
      headers: { "User-Agent": UA, Accept: "text/html,*/*", Cookie: "xla=s4t", ...(referer ? { Referer: referer } : {}) }
    });
    let currentUrl = resp.request?.res?.responseUrl || url;
    let html = String(resp.data || "");

    // Check JSON response
    if (html.trim().startsWith("{")) {
      const uMatch = html.match(/"(?:u|url|download_url|link)"\s*:\s*"(https?:\/\/[^"]+)"/i);
      if (uMatch?.[1]) {
        const target = unescapeUrl(uMatch[1]);
        if (target.includes("pixeldrain")) return extractPixeldrain(target) || [];
        add("HubCloud", target, currentUrl);
        return out;
      }
    }

    let $ = cheerio.load(html);
    const titleText = `${$(".card-header").text()} ${$("title").text()} ${qualityHint}`;
    const detectedQ = normalizeQuality(titleText);

    // Follow hubcloud.php / gamerxyt link if present
    const genHref = $("a#download, a[href*='hubcloud.php'], a[href*='gamerxyt']").first().attr("href")
      || html.match(/(?:href|url)\s*=\s*['"](https?:\/\/[^'"]*(?:hubcloud\.php|gamerxyt)[^'"]*)['"]/i)?.[1];
    if (genHref && !currentUrl.includes("hubcloud.php") && !currentUrl.includes("gamerxyt")) {
      try {
        const nextUrl = toAbsolute(genHref, currentUrl);
        const r2 = await axios.get(nextUrl, {
          timeout: 4000,
          headers: { "User-Agent": UA, Cookie: "xla=s4t", Referer: currentUrl }
        });
        currentUrl = r2.request?.res?.responseUrl || nextUrl;
        html = String(r2.data || "");
        $ = cheerio.load(html);
      } catch {}
    }

    // Parse direct FSL, R2, HBPlay, Pixeldrain, 10Gbps, BuzzServer buttons
    const subTasks = [];
    $("a[href]").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", currentUrl);
      const label = $(el).text().replace(/\s+/g, " ").trim();
      if (!href || isBlockedAsset(href)) return;

      if (href.includes("r2.cloudflarestorage.com") || isDirectPlayableUrl(href)) {
        add(`HubCloud [${label || "FSL"}]`, href, "", detectedQ);
      } else if (href.includes("hbplay.pages.dev")) {
        for (const x of extractHbPlay(href)) out.push(x);
      } else if (href.includes("pixeldrain") || /pixelserver/i.test(label)) {
        for (const x of extractPixeldrain(href) || []) out.push(x);
      } else if (href.includes("fuckingfast.net") || /buzz\s*server/i.test(label)) {
        subTasks.push(extractFuckingFast(href));
      } else if (href.includes("gpdl.") || href.includes("pixel.hubcloud") || href.includes("hubcdn.") || /10gbps/i.test(label)) {
        subTasks.push(
          axios.get(href, { timeout: 3500, headers: { "User-Agent": UA, Referer: currentUrl } })
            .then((r) => {
              const body = String(r.data || "");
              const d = cheerio.load(body);
              const gHref = d("a#downloadBtn, a[href*='googleusercontent.com'], a[href*='r2.cloudflarestorage.com']").first().attr("href");
              if (gHref) add("HubCloud [10Gbps]", toAbsolute(gHref, href), "", detectedQ);
              for (const mUrl of cleanMediaCandidates(body, href).slice(0, 2)) {
                add("HubCloud [10Gbps]", mUrl, "", detectedQ);
              }
            })
            .catch(() => {})
        );
      }
    });

    // var pxl = "..."
    const pxlVar = html.match(/var\s+pxl\s*=\s*["']([^"']+)["']/i)?.[1];
    if (pxlVar) {
      const pxlAbs = toAbsolute(pxlVar, currentUrl);
      if (pxlAbs.includes("pixeldrain")) {
        for (const x of extractPixeldrain(pxlAbs) || []) out.push(x);
      }
    }

    // R2 mirrors inside JS L = [...]
    for (const mUrl of cleanMediaCandidates(html, currentUrl).slice(0, 3)) {
      if (mUrl.includes("r2.cloudflarestorage.com") || mUrl.includes("googleusercontent.com")) {
        add("HubCloud [R2]", mUrl, "", detectedQ);
      }
    }

    await Promise.all(subTasks.slice(0, 4));
  } catch {}
  return out;
}

// ---------- GDFlix / GDLink (with dynamic domain sync) ----------
async function extractGDFlix(url, referer = "", qualityHint = "") {
  const out = [];
  const seen = new Set();
  const add = (server, mediaUrl, ref = "", q = "") => {
    const clean = unescapeUrl(mediaUrl);
    if (!clean.startsWith("http") || isBlockedAsset(clean) || seen.has(clean)) return;
    seen.add(clean);
    out.push({
      server,
      url: clean,
      quality: normalizeQuality(`${q} ${qualityHint} ${clean}`),
      headers: { "User-Agent": UA, ...(ref ? { Referer: ref } : {}) }
    });
  };

  try {
    const base = getOrigin(url);
    const latestBase = await getDynamicBaseUrl("gdflix", base);
    const activeUrl = base && latestBase && latestBase !== base ? url.replace(base, latestBase) : url;

    const resp = await axios.get(activeUrl, {
      timeout: 4200,
      headers: { "User-Agent": UA, Cookie: "xla=s4t", ...(referer ? { Referer: referer } : {}) }
    });
    const currentUrl = resp.request?.res?.responseUrl || activeUrl;
    const html = String(resp.data || "");

    if (html.trim().startsWith("{")) {
      const uMatch = html.match(/"(?:u|url|download_url|link)"\s*:\s*"(https?:\/\/[^"]+)"/i);
      if (uMatch?.[1]) {
        const target = unescapeUrl(uMatch[1]);
        if (target.includes("pixeldrain")) return extractPixeldrain(target) || [];
        add("GDFlix [Direct]", target, "");
        return out;
      }
    }

    const $ = cheerio.load(html);
    const fileName = $("ul li.list-group-item").first().text();
    const detectedQ = normalizeQuality(`${fileName} ${$("title").text()} ${qualityHint}`);
    const subTasks = [];

    $("div.text-center a[href], .card-body a[href]").each((_, el) => {
      const text = $(el).text().replace(/\s+/g, " ").trim();
      const href = toAbsolute($(el).attr("href") || "", currentUrl);
      if (!href || isBlockedAsset(href) || href.includes("/login") || href.includes("filesgram.xyz")) return;

      if (/FSL V2|DIRECT DL|DIRECT SERVER|CLOUD DOWNLOAD \[R2\]/i.test(text) || isDirectPlayableUrl(href)) {
        add(`GDFlix [${text || "Direct"}]`, href, "", detectedQ);
      } else if (href.includes("pixeldra")) {
        for (const x of extractPixeldrain(href) || []) out.push({ ...x, quality: detectedQ });
      } else if (/Instant DL/i.test(text)) {
        subTasks.push(
          axios.get(href, { timeout: 3500, maxRedirects: 0, validateStatus: () => true, headers: { "User-Agent": UA, Referer: currentUrl } })
            .then(async (r) => {
              let loc = r.headers?.location || "";
              if (loc.includes("url=")) {
                try { loc = decodeURIComponent(loc.split("url=")[1].split("&")[0]); } catch {}
              }
              if (loc && loc.startsWith("http")) {
                add("GDFlix [Instant DL]", loc, "", detectedQ);
                return;
              }
              const body = String(r.data || "");
              const gMatch = body.match(/https?:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>]+/i);
              if (gMatch?.[0]) add("GDFlix [Instant DL]", gMatch[0], "", detectedQ);
            })
            .catch(() => {})
        );
      } else if (/FAST CLOUD/i.test(text) || href.includes("/cloud/")) {
        subTasks.push(
          axios.get(href, { timeout: 3500, headers: { "User-Agent": UA, Referer: currentUrl } })
            .then((r) => {
              const body = String(r.data || "");
              if (body.trim().startsWith("{")) {
                const um = body.match(/"(?:u|url|download_url|link)"\s*:\s*"(https?:\/\/[^"]+)"/i);
                if (um?.[1]) add("GDFlix [Fast Cloud]", um[1], "", detectedQ);
                return;
              }
              const d = cheerio.load(body);
              const dLink = d("div.card-body a[href], a[href*='workers.dev'], a[href*='googleusercontent.com']").first().attr("href");
              if (dLink) {
                const abs = toAbsolute(dLink, href);
                if (abs.startsWith("http") && !abs.includes("gdflix")) add("GDFlix [Fast Cloud]", abs, "", detectedQ);
              }
            })
            .catch(() => {})
        );
      } else if (/GoFile/i.test(text)) {
        subTasks.push(
          axios.get(href, { timeout: 3500, headers: { "User-Agent": UA, Referer: currentUrl } })
            .then(async (r) => {
              const d = cheerio.load(String(r.data || ""));
              const gHref = d(".row .row a[href*='gofile'], a[href*='gofile.io']").first().attr("href");
              if (gHref) {
                for (const x of await extractGoFile(toAbsolute(gHref, href))) out.push(x);
              }
            })
            .catch(() => {})
        );
      }
    });

    await Promise.all(subTasks.slice(0, 5));
  } catch {}
  return out;
}

// ---------- DLInstant / ReqInstant ----------
async function extractDLInstant(url, referer = "") {
  const out = [];
  try {
    const resp = await axios.get(url, { timeout: 4000, headers: { "User-Agent": UA, Referer: referer || url } });
    const finalUrl = resp.request?.res?.responseUrl || url;
    const html = String(resp.data || "");
    const baseHost = getOrigin(finalUrl);

    const directMatches = cleanMediaCandidates(html, finalUrl);
    for (const u of directMatches) {
      if (u.includes("googleusercontent.com") || u.includes("r2.cloudflarestorage.com")) {
        out.push({ server: "DLInstant", url: u, quality: normalizeQuality(html), headers: { "User-Agent": UA } });
      }
    }

    const token = html.match(/"t"\s*:\s*"([^"]+)"/)?.[1]
      || html.match(/(?:token|id|code|key|hash)\s*[:=]\s*['"]([a-zA-Z0-9_-]{6,})['"]/)?.[1];
    const apiPath = html.match(/"api"\s*:\s*"([^"]+)"/)?.[1] || "/api.php";

    if (token && baseHost) {
      const apiUrl = `${baseHost}${apiPath}?a=prepare&t=${encodeURIComponent(token)}`;
      const { data } = await axios.get(apiUrl, { timeout: 3500, headers: { "User-Agent": UA, Referer: finalUrl } });
      const raw = typeof data === "object" ? JSON.stringify(data) : String(data || "");
      const urlMatch = raw.match(/"(?:url|download_url|link)"\s*:\s*"(https?:[^"]+)"/i);
      const nameMatch = raw.match(/"name"\s*:\s*"([^"]+)"/i);
      if (urlMatch?.[1]) {
        out.push({
          server: "DLInstant [10Gbps]",
          url: unescapeUrl(urlMatch[1]),
          quality: normalizeQuality(nameMatch?.[1] || html),
          headers: { "User-Agent": UA, Referer: finalUrl }
        });
      }
    }
  } catch {}
  return out;
}

// ---------- MultiCloudLinks (/view/ & /watch/) ----------
async function extractMultiCloud(url, referer = "", depth = 0) {
  if (depth > 2) return [];
  const out = [];
  try {
    if (url.includes("/watch/")) {
      const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || url } });
      const html = String(data || "");
      const q = normalizeQuality(html.match(/<title>(.*?)<\/title>/i)?.[1] || "");
      const s1 = html.match(/const\s+streamSrc1\s*=\s*"([^"]+)"/)?.[1];
      const s2 = html.match(/const\s+streamSrc2\s*=\s*"([^"]+)"/)?.[1];
      if (s1) out.push({ server: "MultiCloud [Stream 1]", url: unescapeUrl(s1), quality: q, headers: { "User-Agent": UA, Referer: url } });
      if (s2 && s2 !== s1) out.push({ server: "MultiCloud [Stream 2]", url: unescapeUrl(s2), quality: q, headers: { "User-Agent": UA, Referer: url } });
      return out;
    }
    if (url.includes("reqinstant.") || url.includes("dlinstant.")) {
      return extractDLInstant(url, referer);
    }

    const { data } = await axios.get(url, { timeout: 4000, headers: { "User-Agent": UA, Referer: referer || url } });
    const html = String(data || "");
    const $ = cheerio.load(html);
    const q = normalizeQuality($("div.file-icon-name").text() || $("title").text());
    const subTasks = [];

    $("a.premium-btn[href], a[href]").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", url);
      if (!href || href === url || isBlockedAsset(href)) return;
      if (href.includes("/watch/")) subTasks.push(extractMultiCloud(href, url, depth + 1));
      else if (href.includes("multidownload.")) {
        out.push({ server: "MultiCloud [Turbo R2]", url: href, quality: q, headers: { "User-Agent": UA, Referer: url } });
      } else if (href.includes("reqinstant.") || href.includes("dlinstant.")) {
        subTasks.push(extractDLInstant(href, url));
      } else if (href.includes("gdflix") || href.includes("gdlink")) {
        subTasks.push(extractGDFlix(href, url, q));
      } else if (href.includes("hubcloud") || href.includes("gamerxyt")) {
        subTasks.push(extractHubCloud(href, url, q));
      } else if (href.includes("pixeldrain")) {
        out.push(...(extractPixeldrain(href) || []));
      } else if (href.includes("fuckingfast")) {
        subTasks.push(extractFuckingFast(href));
      } else if (href.includes("googleusercontent.com") || href.includes("r2.cloudflarestorage.com")) {
        out.push({ server: "MultiCloud [Direct]", url: href, quality: q, headers: { "User-Agent": UA } });
      }
    });

    const batches = await Promise.all(subTasks.slice(0, 6).map((p) => Promise.resolve(p).catch(() => [])));
    for (const b of batches) if (Array.isArray(b)) out.push(...b);
  } catch {}
  return out;
}

// ---------- HowBlogs ----------
async function extractHowBlogs(url, referer = "") {
  const out = [];
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || url } });
    const html = String(data || "");
    const $ = cheerio.load(html);
    const targets = new Set();
    $("a[href]").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", url);
      if (href && !href.includes("howblogs.xyz") && !isBlockedAsset(href)) targets.add(href);
    });
    const tasks = [...targets].slice(0, 6).map((t) => resolveExtractorUrls(t, url, 1));
    const batches = await Promise.all(tasks.map((p) => p.catch(() => [])));
    for (const b of batches) out.push(...b);
  } catch {}
  return out;
}

// ---------- KMCloud / SkyDrop / SendNow / VikingFile / Buzzheavier ----------
async function extractSendNow(url, referer = "") {
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || "https://send.now/" } });
    const html = String(data || "");
    const q = normalizeQuality(html);
    return cleanMediaCandidates(html, url).slice(0, 3).map((u) => ({
      server: "SendNow", url: u, quality: q, headers: { "User-Agent": UA, Referer: url }
    }));
  } catch { return []; }
}

async function extractVikingFile(url, referer = "") {
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || "https://vikingfile.com/" } });
    const $ = cheerio.load(String(data || ""));
    const filename = $("h2#filename").text().trim();
    const direct = $("a#download-link[href]").attr("href") || $("video[src]").attr("src");
    if (!direct) return [];
    return [{ server: "VikingFile", url: toAbsolute(direct, url), quality: normalizeQuality(filename), headers: { "User-Agent": UA, Referer: url } }];
  } catch { return []; }
}

async function extractBuzzheavier(url, referer = "") {
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || "https://buzzheavier.com/" } });
    const $ = cheerio.load(String(data || ""));
    const hxPath = $("a.download-btn[hx-get]").attr("hx-get");
    if (!hxPath) return [];
    const hxUrl = toAbsolute(hxPath, url);
    const resp = await axios.get(hxUrl, {
      timeout: 3500,
      maxRedirects: 0,
      validateStatus: () => true,
      headers: { "User-Agent": UA, "HX-Request": "true", "HX-Current-URL": url, Referer: url }
    });
    const finalUrl = resp.headers?.["hx-redirect"] || resp.headers?.location;
    if (!finalUrl) return [];
    return [{ server: "Buzzheavier", url: toAbsolute(finalUrl, url), quality: normalizeQuality($("title").text()), headers: { "User-Agent": UA, Referer: url } }];
  } catch { return []; }
}

async function extractKMCloud(url, referer = "", depth = 0) {
  if (depth > 2) return [];
  const out = [];
  try {
    const resp = await axios.get(url, { timeout: 4000, headers: { "User-Agent": UA, Referer: referer || url } });
    const finalUrl = resp.request?.res?.responseUrl || url;
    const html = String(resp.data || "");
    const $ = cheerio.load(html);
    const q = normalizeQuality($("h1.download-title").text() || $("title").text());

    for (const u of cleanMediaCandidates(html, finalUrl).slice(0, 3)) {
      out.push({ server: u.includes("r2.dev") ? "KMCloud [R2]" : "KMCloud", url: u, quality: q, headers: { "User-Agent": UA, Referer: finalUrl } });
    }

    const candidates = new Set();
    const startHref = $("a#start-download[href]").attr("href");
    if (startHref) candidates.add(toAbsolute(startHref, finalUrl));
    $("a[href], iframe[src]").each((_, el) => {
      const h = toAbsolute($(el).attr("href") || $(el).attr("src") || "", finalUrl);
      if (h && h !== finalUrl && !isBlockedAsset(h) && /\/go\/|\/d\/|skydrop|kmcloud|send\.now|vikingfile|gofile|buzzheavier|bzzhr|pixeldrain|hubcloud|gdflix/i.test(h)) {
        candidates.add(h);
      }
    });

    const batches = await Promise.all([...candidates].slice(0, 5).map((h) => {
      if (h.includes("send.now")) return extractSendNow(h, finalUrl);
      if (h.includes("vikingfile")) return extractVikingFile(h, finalUrl);
      if (h.includes("gofile.io")) return extractGoFile(h);
      if (h.includes("buzzheavier") || h.includes("bzzhr.co")) return extractBuzzheavier(h, finalUrl);
      if (h.includes("pixeldrain")) return Promise.resolve(extractPixeldrain(h) || []);
      if (h.includes("hubcloud") || h.includes("gamerxyt")) return extractHubCloud(h, finalUrl, q);
      if (h.includes("gdflix") || h.includes("gdlink")) return extractGDFlix(h, finalUrl, q);
      if ((h.includes("kmcloud") || h.includes("skydrop")) && depth < 2) return extractKMCloud(h, finalUrl, depth + 1);
      return Promise.resolve([]);
    }));
    for (const b of batches) out.push(...b);
  } catch {}
  return out;
}

// ---------- mCloud (data-minute-base-url + '1' + MM) ----------
async function extractMCloud(url, referer = "") {
  const out = [];
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || url } });
    const $ = cheerio.load(String(data || ""));
    const base = $("#fsl[data-minute-base-url], [data-minute-base-url]").first().attr("data-minute-base-url");
    if (base) {
      const mm = String(new Date().getMinutes()).padStart(2, "0");
      const fslUrl = unescapeUrl(`${base}1${mm}`);
      if (fslUrl.startsWith("http")) out.push({ server: "mCloud [FSL]", url: fslUrl, quality: "1080p", headers: { "User-Agent": UA } });
    }
    $("a[href]").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", url);
      if (href.includes("pixeldrain")) out.push(...(extractPixeldrain(href) || []));
      else if (isDirectPlayableUrl(href)) out.push({ server: "mCloud", url: href, quality: "1080p", headers: { "User-Agent": UA, Referer: url } });
    });
  } catch {}
  return out;
}

// ---------- VegaDrive ----------
async function extractVegaDrive(url, referer = "") {
  const out = [];
  try {
    const resp = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || url } });
    const finalUrl = resp.request?.res?.responseUrl || url;
    const origin = getOrigin(finalUrl);
    const html = String(resp.data || "");
    const fileId = html.match(/\/api\/file\/([A-Za-z0-9_-]+)/)?.[1];
    if (fileId && origin) {
      try {
        const { data } = await axios.get(`${origin}/api/file/${fileId}`, { timeout: 3000, headers: { "User-Agent": UA, Referer: finalUrl } });
        const dUrl = data?.downloadUrl || data?.url || data?.link;
        if (dUrl) out.push({ server: "VegaDrive [API]", url: toAbsolute(dUrl, origin), quality: "1080p", headers: { "User-Agent": UA, Referer: finalUrl } });
      } catch {}
    }
    const $ = cheerio.load(html);
    const tasks = [];
    $("a[href]").each((_, el) => {
      const href = toAbsolute($(el).attr("href") || "", finalUrl);
      if (href.includes("gofile.io")) tasks.push(extractGoFile(href));
      else if (href.includes("vikingfile")) tasks.push(extractVikingFile(href, finalUrl));
      else if (href.includes("buzzheavier") || href.includes("bzzhr.co")) tasks.push(extractBuzzheavier(href, finalUrl));
      else if (href.includes("skydrop") || isDirectPlayableUrl(href)) out.push({ server: "VegaDrive", url: href, quality: "1080p", headers: { "User-Agent": UA, Referer: finalUrl } });
    });
    const batches = await Promise.all(tasks.slice(0, 4).map((p) => p.catch(() => [])));
    for (const b of batches) out.push(...b);
  } catch {}
  return out;
}

// ---------- DOTFLIX ----------
async function extractDotflix(url, referer = "") {
  const out = [];
  try {
    const resp = await axios.get(url, { timeout: 3800, headers: { "User-Agent": UA, Referer: referer || url } });
    const finalUrl = resp.request?.res?.responseUrl || url;
    const origin = getOrigin(finalUrl);
    const html = String(resp.data || "");
    const sharingCode = html.match(/sharingCode\s*[:=]\s*["']([a-fA-F0-9]+)["']/)?.[1] || "";
    const proof = finalUrl.match(/[?&]proof=([A-Za-z0-9_%-]+)/)?.[1] || html.match(/proof\s*[:=]\s*["']([A-Za-z0-9_%-]+)["']/)?.[1];
    if (sharingCode && origin) {
      const ep = proof ? `${origin}/api/extract-download?proof=${proof}` : `${origin}/api/extract-download`;
      const { data } = await axios.post(ep, { sharingCode }, { timeout: 3500, headers: { "User-Agent": UA, Origin: origin, Referer: finalUrl, "Content-Type": "application/json" } });
      const dUrl = data?.downloadUrl || data?.url || data?.link;
      if (dUrl) out.push({ server: "DOTFLIX", url: toAbsolute(dUrl, origin), quality: "1080p", headers: { "User-Agent": UA, Referer: finalUrl } });
      for (const m of data?.mirrors || data?.servers || []) {
        if (m?.url) out.push({ server: `DOTFLIX [${m.name || "Mirror"}]`, url: toAbsolute(m.url, origin), quality: "1080p", headers: { "User-Agent": UA, Referer: finalUrl } });
      }
    }
  } catch {}
  return out;
}

// ---------- OlaMovies Drive ----------
async function extractOMDrive(url, referer = "") {
  const out = [];
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers: { "User-Agent": MOBILE_UA, Referer: referer || "https://v6.olamovies.mov/" } });
    const html = String(data || "");
    const origin = getOrigin(url) || "https://drive.olamovies.download";
    const fileId = url.split("/file/")[1]?.split(/[?#]/)[0]?.trim();
    const fileName = html.match(/"fileName"\s*:\s*"([^"]+)"/)?.[1] || "";
    const fileSize = parseFloat(html.match(/"fileSize"\s*:\s*([0-9.]+)/)?.[1] || "0") || 0;
    if (fileId) {
      try {
        const pRes = await axios.post(`${origin}/api/file/cloud/progress`, { fileId, fileSize, fileName }, {
          timeout: 3500,
          headers: { "User-Agent": MOBILE_UA, Referer: url, Origin: origin, "Content-Type": "application/json" }
        });
        const raw = typeof pRes.data === "object" ? JSON.stringify(pRes.data) : String(pRes.data || "");
        for (const u of cleanMediaCandidates(raw, url).slice(0, 2)) {
          out.push({ server: "OMDrive [Fast Cloud]", url: u, quality: normalizeQuality(fileName || u), headers: { "User-Agent": MOBILE_UA, Referer: url } });
        }
      } catch {}
    }
    for (const u of cleanMediaCandidates(html, url).slice(0, 2)) {
      out.push({ server: "OMDrive", url: u, quality: normalizeQuality(fileName || u), headers: { "User-Agent": MOBILE_UA, Referer: url } });
    }
  } catch {}
  return out;
}

// ---------- XCloud ----------
async function extractXCloud(url, referer = "") {
  const out = [];
  const seen = new Set();
  const add = (server, u, ref) => {
    const clean = unescapeUrl(u);
    if (!clean.startsWith("http") || isBlockedAsset(clean) || seen.has(clean)) return;
    seen.add(clean);
    out.push({
      server,
      url: clean,
      quality: normalizeQuality(clean),
      headers: { "User-Agent": MOBILE_UA, Accept: "*/*", Referer: ref || "https://stream.xcloud1.lol/", Origin: getOrigin(ref || "https://stream.xcloud1.lol/") }
    });
  };

  try {
    if (/\.workers\.dev\/(?:hls|m3u8)\/|\.m3u8(?:\?|$)/i.test(url)) {
      add("XCloud HLS", url, referer || "https://stream.xcloud1.lol/");
      return out;
    }

    const cleanPath = url.split("?")[0].split("#")[0].replace(/\/+$/, "");
    const mediaId = cleanPath.split("/").pop().replace(/^stream_/, "");
    const pages = new Set();
    if (mediaId && mediaId.length >= 6) {
      pages.add(`https://stream.xcloud1.lol/${mediaId}`);
      pages.add(`https://xcloud.tattoo/stream_${mediaId}`);
    }
    pages.add(url);

    await Promise.all([...pages].slice(0, 3).map(async (pageUrl) => {
      try {
        const resp = await axios.get(pageUrl, { timeout: 3800, headers: { "User-Agent": MOBILE_UA, Referer: "https://xcloud.tattoo/" } });
        const html = unescapeUrl(String(resp.data || ""));
        const finalUrl = resp.request?.res?.responseUrl || pageUrl;
        const workerDomains = [...new Set((html.match(/https?:\/\/[a-zA-Z0-9.-]+\.workers\.dev/gi) || []).map((d) => d.replace(/\/+$/, "")))];

        for (const key of ["hlsUrl", "photosHlsUrl", "HLS_URL", "PHOTOS_HLS_URL"]) {
          const val = html.match(new RegExp(`["']?${key}["']?\\s*[:=]\\s*["']([^"']+)["']`, "i"))?.[1];
          if (!val || val === "null") continue;
          if (val.startsWith("http")) add("XCloud HLS", val, finalUrl);
          else if (val.startsWith("/hls/") || val.startsWith("/m3u8/")) {
            for (const wd of workerDomains) add("XCloud HLS", `${wd}${val}`, finalUrl);
          }
        }
        const hlsHits = html.match(/https?:\/\/[a-zA-Z0-9.-]+\.workers\.dev\/(?:hls|m3u8)\/[^\s"'<>]+/gi) || [];
        for (const h of hlsHits.slice(0, 3)) add("XCloud HLS", h, finalUrl);
        for (const u of cleanMediaCandidates(html, finalUrl).slice(0, 3)) add("XCloud", u, finalUrl);
        for (const [k, label] of [["primaryUrl", "XCloud S1"], ["wasabiUrl", "XCloud S2"]]) {
          const val = html.match(new RegExp(`["']?${k}["']?\\s*[:=]\\s*["'](https?:\\/\\/[^"']+)["']`, "i"))?.[1];
          if (val) add(label, val, finalUrl);
        }
      } catch {}
    }));
  } catch {}
  return out;
}

// ---------- TeraBox ----------
async function extractTeraBox(url, referer = "") {
  const out = [];
  const seen = new Set();
  try {
    const surl = url.match(/[?&]surl=([^&#]+)/i)?.[1];
    const headers = { "User-Agent": MOBILE_UA, Accept: "application/json, text/plain, */*", Referer: url };
    if (surl) {
      for (const api of [
        `https://www.1024tera.com/api/shorturlinfo?surl=${encodeURIComponent(surl)}&root=1`,
        `https://www.1024tera.com/share/list?shorturl=${encodeURIComponent(surl)}&root=1&page=1&num=20`
      ]) {
        try {
          const { data } = await axios.get(api, { timeout: 3500, headers });
          const raw = typeof data === "object" ? JSON.stringify(data) : String(data || "");
          const re = /"(?:dlink|fast_dlink|stream_url|url)"\s*:\s*"(https?:[^"]+)"/gi;
          let m;
          while ((m = re.exec(raw)) && out.length < 3) {
            const u = unescapeUrl(m[1]);
            if (u.startsWith("http") && !seen.has(u)) {
              seen.add(u);
              out.push({ server: "TeraBox Direct", url: u, quality: "HD", headers });
            }
          }
          if (out.length) return out;
        } catch {}
      }
    }
    const { data } = await axios.get(url, { timeout: 3500, headers: { "User-Agent": MOBILE_UA, Referer: referer || url } });
    for (const u of cleanMediaCandidates(String(data || ""), url).slice(0, 2)) {
      if (!seen.has(u)) {
        seen.add(u);
        out.push({ server: "TeraBox", url: u, quality: "HD", headers });
      }
    }
  } catch {}
  return out;
}

// ---------- RavokBuzz / FlixCloud / AbyssPlayer (ToonPlay & AnimeRulz) ----------
async function extractRavokBuzz(url, referer = "") {
  const out = [];
  const ref = referer || "https://toonplay.in/";
  const headers = { "User-Agent": MOBILE_UA, Referer: ref };
  try {
    const { data } = await axios.get(url, { timeout: 3800, headers });
    const html = unescapeUrl(String(data || ""));
    for (const u of cleanMediaCandidates(html, url).slice(0, 3)) {
      out.push({ server: "RavokBuzz", url: u, quality: normalizeQuality(u), headers: { "User-Agent": MOBILE_UA, Referer: "https://ravok.buzz/", Origin: "https://ravok.buzz" } });
    }
    if (!out.length) {
      const hash = url.split("/video/")[1]?.split(/[?#]/)[0]?.replace(/\/+$/, "");
      if (hash) {
        const origin = getOrigin(url) || "https://ravok.buzz";
        const body = new URLSearchParams({ hash, r: ref }).toString();
        const postRes = await axios.post(`${origin}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`, body, {
          timeout: 3800,
          headers: {
            "User-Agent": MOBILE_UA,
            Referer: url,
            Origin: origin,
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded"
          }
        });
        const pData = postRes.data;
        if (pData && typeof pData === "object") {
          for (const k of ["videoSource", "securedLink", "file", "url", "hls"]) {
            const v = pData[k];
            if (typeof v === "string" && v.startsWith("http")) {
              out.push({ server: "RavokBuzz", url: unescapeUrl(v), quality: "HD", headers: { "User-Agent": MOBILE_UA, Referer: `${origin}/`, Origin: origin } });
            }
          }
        }
        for (const u of cleanMediaCandidates(typeof pData === "string" ? pData : JSON.stringify(pData || {}), url).slice(0, 2)) {
          out.push({ server: "RavokBuzz", url: u, quality: "HD", headers: { "User-Agent": MOBILE_UA, Referer: `${origin}/`, Origin: origin } });
        }
      }
    }
  } catch {}
  return out;
}

async function extractGenericEmbed(url, referer = "", hostName = "Embed", depth = 0) {
  if (depth > 2) return [];
  const out = [];
  const origin = getOrigin(url);
  try {
    const resp = await axios.get(url, {
      timeout: 3800,
      maxRedirects: 4,
      headers: { "User-Agent": MOBILE_UA, Referer: referer || `${origin}/` }
    });
    const finalUrl = resp.request?.res?.responseUrl || url;
    const ct = String(resp.headers?.["content-type"] || "").toLowerCase();
    if (ct.startsWith("video/") || ct.includes("mpegurl") || ct.includes("dash+xml") || isDirectPlayableUrl(finalUrl)) {
      return [{ server: hostName, url: finalUrl, quality: normalizeQuality(finalUrl), headers: { "User-Agent": MOBILE_UA, Referer: referer || url } }];
    }
    const html = String(resp.data || "");
    const combined = html + "\n" + unpackBase64Chunks(html);
    const media = cleanMediaCandidates(combined, finalUrl);
    if (media.length) {
      for (const u of media.slice(0, 3)) {
        out.push({ server: hostName, url: u, quality: normalizeQuality(u), headers: { "User-Agent": MOBILE_UA, Referer: `${getOrigin(finalUrl)}/`, Origin: getOrigin(finalUrl) } });
      }
      return out;
    }

    // JS / Meta redirects
    const jsRedir = html.match(/(?:window\.location(?:\.href|\.replace)?|location\.href)\s*(?:=|\()\s*['"]([^'"]+)['"]/i)?.[1];
    if (jsRedir) {
      const next = toAbsolute(jsRedir, finalUrl);
      if (next && next !== finalUrl && !isBlockedAsset(next)) {
        return resolveExtractorUrls(next, finalUrl, depth + 1);
      }
    }

    const $ = cheerio.load(html);
    const videoSrc = $("video source[src], video[src]").first().attr("src");
    if (videoSrc) {
      const abs = toAbsolute(videoSrc, finalUrl);
      if (abs && !isBlockedAsset(abs)) {
        return [{ server: hostName, url: abs, quality: normalizeQuality(abs), headers: { "User-Agent": MOBILE_UA, Referer: finalUrl } }];
      }
    }

    if (depth < 2) {
      const buttonLinks = [];
      $("a[href]").each((_, el) => {
        const href = toAbsolute($(el).attr("href") || "", finalUrl);
        if (!href || href === finalUrl || href === url || isBlockedAsset(href)) return;
        if (/hubcloud|gamerxyt|gdflix|gdlink|multicloud|dlinstant|reqinstant|pixeldrain|gofile|hbplay|fuckingfast|goflix|send\.now|vikingfile|buzzheavier|bzzhr|xcloud|terabox|1024tera|googleusercontent|r2\.dev|r2\.cloudflarestorage|workers\.dev|streamtape|voe\./i.test(href)) {
          buttonLinks.push(href);
        }
      });
      if (buttonLinks.length) {
        const subBatches = await Promise.all([...new Set(buttonLinks)].slice(0, 4).map((b) => resolveExtractorUrls(b, finalUrl, depth + 1)));
        const flat = subBatches.flat().filter((x) => x?.url);
        if (flat.length) return flat;
      }

      const iframeSrc = $("iframe[src], iframe[data-src]")
        .map((_, el) => toAbsolute($(el).attr("src") || $(el).attr("data-src") || "", finalUrl))
        .get()
        .find((u) => u && !isBlockedAsset(u) && !/google|facebook|disqus|recaptcha|ads/i.test(u));
      if (iframeSrc) return resolveExtractorUrls(iframeSrc, finalUrl, depth + 1);
    }
  } catch {}
  return out;
}

// ---------- Master Router (returns array of resolved stream objects) ----------
async function resolveExtractorUrls(hostUrl, referer = "", depth = 0, qualityHint = "") {
  if (!hostUrl || depth > 3 || isBlockedAsset(hostUrl)) return [];
  const url = unescapeUrl(hostUrl);

  if (isDirectPlayableUrl(url)) {
    return [{
      server: detectHost(url),
      url,
      quality: normalizeQuality(`${qualityHint} ${url}`),
      headers: { "User-Agent": MOBILE_UA, ...(referer ? { Referer: referer } : {}) }
    }];
  }

  // Safelink unwrap first
  if (url.includes("sohojgyan.com") || /[?&]code=/.test(url)) {
    const unwrapped = await decodeSafelink(url, referer);
    if (unwrapped && unwrapped !== url) return resolveExtractorUrls(unwrapped, url, depth + 1, qualityHint);
  }

  const host = detectHost(url);
  switch (host) {
    case "Pixeldrain": return extractPixeldrain(url) || [];
    case "GoFile": return extractGoFile(url);
    case "HBPlay": return extractHbPlay(url);
    case "BuzzServer": return extractFuckingFast(url);
    case "GoFlix": return extractGenericEmbed(url, referer, "GoFlix", depth);
    case "GDrive": return extractGDrive(url);
    case "StreamTape": return extractStreamTape(url, referer);
    case "Voe": return extractVoe(url, referer);
    case "HubCloud": return extractHubCloud(url, referer, qualityHint);
    case "GDFlix": return extractGDFlix(url, referer, qualityHint);
    case "MultiCloud": return extractMultiCloud(url, referer, depth);
    case "DLInstant": return extractDLInstant(url, referer);
    case "HowBlogs": return extractHowBlogs(url, referer);
    case "KMCloud": return extractKMCloud(url, referer, depth);
    case "SendNow": return extractSendNow(url, referer);
    case "VikingFile": return extractVikingFile(url, referer);
    case "Buzzheavier": return extractBuzzheavier(url, referer);
    case "mCloud": return extractMCloud(url, referer);
    case "VegaDrive": return extractVegaDrive(url, referer);
    case "DOTFLIX": return extractDotflix(url, referer);
    case "OMDrive": return extractOMDrive(url, referer);
    case "XCloud": return extractXCloud(url, referer);
    case "TeraBox": return extractTeraBox(url, referer);
    case "RavokBuzz": return extractRavokBuzz(url, referer);
    case "FlixCloud": return extractGenericEmbed(url, referer, "FlixCloud", depth);
    case "AbyssPlayer": return extractGenericEmbed(url, referer, "AbyssPlayer", depth);
    default: return extractGenericEmbed(url, referer, host, depth);
  }
}

async function resolveExtractorUrl(hostUrl, referer = "", depth = 0) {
  const arr = await resolveExtractorUrls(hostUrl, referer, depth);
  return arr[0] || null;
}

module.exports = {
  UA,
  MOBILE_UA,
  detectHost,
  isBlockedAsset,
  isDirectPlayableUrl,
  unescapeUrl,
  toAbsolute,
  getOrigin,
  decodeSafelink,
  extractPixeldrain,
  extractGoFile,
  extractHubCloud,
  extractGDFlix,
  extractMultiCloud,
  extractDLInstant,
  extractHowBlogs,
  extractKMCloud,
  extractXCloud,
  extractTeraBox,
  extractGDrive,
  extractOMDrive,
  extractRavokBuzz,
  extractStreamTape,
  extractVoe,
  resolveExtractorUrls,
  resolveExtractorUrl
};

