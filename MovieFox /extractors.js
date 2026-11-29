const axios = require("axios");
const cheerio = require("cheerio");
const crypto = require("crypto");

const CF_BYPASS_UA =
  "Mozilla/5.0 (Linux; Android 15; Infinix X6851) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36";
const CS_EXT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const CS_MULTI_DECRYPT_API = "https://enc-dec.app/api";

const KAT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Cookie: "xla=s4t",
};

const http = axios.create({
  timeout: 7000,
  headers: { "User-Agent": CF_BYPASS_UA, Accept: "*/*" },
  validateStatus: (s) => s >= 200 && s < 400,
});

function getOrigin(targetUrl, fallback = "") {
  try {
    const u = new URL(targetUrl);
    return `${u.protocol}//${u.host}`;
  } catch {
    return fallback;
  }
}

function cleanUrl(raw = "") {
  let cleaned = String(raw).replace(/&amp;/g, "&").replace(/\\\//g, "/").trim();
  if (cleaned.includes("fastdl-one.pages.dev") && cleaned.includes("url=")) {
    cleaned = cleaned.split("url=")[1].split("&")[0];
    try {
      cleaned = decodeURIComponent(cleaned);
    } catch {}
  }
  return cleaned;
}

function getQualityTag(str = "") {
  const m = String(str).match(/(\d{3,4})[pP]/);
  if (m) return `${m[1]}p`;
  const low = String(str).toLowerCase();
  if (low.includes("8k")) return "4320p";
  if (low.includes("4k")) return "2160p";
  if (low.includes("2k")) return "1440p";
  return "";
}

function isIgnoredUrl(url = "") {
  const low = url.toLowerCase();
  return ["preview", "thumb", "backhoemoya", "/cx/", "tiktokcdn.com"].some((x) =>
    low.includes(x)
  );
}

function unpackJs(source = "") {
  try {
    const match = source.match(
      /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split\('\|'\)/
    );
    if (!match) return source;
    let [, p, a, c, k] = match;
    a = parseInt(a, 10);
    c = parseInt(c, 10);
    const words = k.split("|");
    const encodeBase = (n) =>
      (n < a ? "" : encodeBase(parseInt(n / a, 10))) +
      ((n = n % a) > 35 ? String.fromCharCode(n + 29) : n.toString(36));
    while (c--) {
      if (words[c]) {
        p = p.replace(new RegExp(`\\b${encodeBase(c)}\\b`, "g"), words[c]);
      }
    }
    return p;
  } catch {
    return source;
  }
}

function mkLink(source, label, url, headers = {}, subtitles = []) {
  return { source, label: label || source, url, headers, subtitles };
}

let cachedDynamicUrls = null;
let lastUrlsFetch = 0;
async function getLatestBaseUrl(fallbackBase, key) {
  try {
    if (!cachedDynamicUrls || Date.now() - lastUrlsFetch > 600000) {
      const res = await http.get(
        "https://raw.githubusercontent.com/SaurabhKaperwan/Utils/refs/heads/main/urls.json",
        { timeout: 4000 }
      );
      if (res.data && typeof res.data === "object") {
        cachedDynamicUrls = res.data;
        lastUrlsFetch = Date.now();
      }
    }
    const mapped = cachedDynamicUrls?.[key];
    return typeof mapped === "string" && mapped.startsWith("http")
      ? mapped.replace(/\/+$/, "")
      : fallbackBase;
  } catch {
    return fallbackBase;
  }
}

// 1. BaseJWP
async function extractBaseJWP(url, referer, name = "Embed") {
  const pageReferer = referer || `${getOrigin(url)}/`;
  const origin = getOrigin(url);
  const out = [];
  const subs = [];
  const seen = new Set();

  try {
    const res = await http.get(url, {
      headers: { "User-Agent": CF_BYPASS_UA, Referer: pageReferer, Origin: origin },
    });
    const text = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");
    const ct = String(res.headers["content-type"] || "");
    const streamHeaders = { "User-Agent": CF_BYPASS_UA, Referer: url, Origin: origin };

    if (ct.toLowerCase().includes("mpegurl") || text.trimStart().startsWith("#EXTM3U")) {
      return [mkLink(name, `${name} HLS`, url, streamHeaders)];
    }

    const unpacked = unpackJs(text);
    let combined = `${text}\n${unpacked}`;

    const b64Matches = text.match(/["']([A-Za-z0-9+/=]{40,})["']/g) || [];
    for (const raw of b64Matches.slice(0, 20)) {
      try {
        const dec = Buffer.from(raw.slice(1, -1), "base64").toString("utf8");
        if (dec.includes("http")) combined += `\n${dec}`;
      } catch {}
    }

    const subMatches =
      combined.match(/["'](https?:\/\/[^"'\s<>]+\.(?:vtt|srt)(?:\?[^"'\s<>]*)?)["']/gi) || [];
    const seenSubs = new Set();
    subMatches.forEach((m, idx) => {
      const u = m.slice(1, -1).replace(/\\\//g, "/").trim();
      if (!seenSubs.has(u)) {
        seenSubs.add(u);
        subs.push({ id: `jwp_sub_${idx}`, url: u, lang: "Hindi / English" });
      }
    });

    const streamRegex =
      /["']((?:https?:\/\/|\/stream_proxy\.php\?)[^"'\s<>]+?(?:\.(?:m3u8|mp4|mkv)|workers\.dev\/[^"'\s<>]+|itsnitrox\.tech\/[^"'\s<>]+|vibuxer\.com[^"'\s<>]*|type=hls)[^"'\s<>]*)["']/gi;
    let m;
    while ((m = streamRegex.exec(combined)) !== null) {
      let sUrl = m[1].replace(/\\\//g, "/").trim();
      if (sUrl.startsWith("/")) sUrl = `${origin}${sUrl}`;
      if (isIgnoredUrl(sUrl) || seen.has(sUrl)) continue;
      seen.add(sUrl);
      const isHls = /(\.m3u8|type=hls|workers\.dev|itsnitrox\.tech|vibuxer\.com|stream_proxy\.php)/i.test(
        sUrl
      );
      out.push(mkLink(name, isHls ? `${name} HLS` : name, sUrl, streamHeaders, subs));
    }
  } catch {}
  return out;
}

// 2. XCloud (DramaVerse)
async function extractXCloud(url) {
  const low = url.toLowerCase().split("#")[0].split("?")[0];
  if (low.includes(".workers.dev/hls/") || low.includes(".workers.dev/m3u8/") || low.endsWith(".m3u8")) {
    return [
      mkLink("XCloud", "XCloud Direct HLS", url, {
        "User-Agent": CF_BYPASS_UA,
        Referer: "https://stream.xcloud1.lol/",
        Origin: "https://stream.xcloud1.lol",
      }),
    ];
  }
  const cleanPath = url.split("?")[0].split("#")[0].replace(/\/+$/, "");
  const mediaId = cleanPath.split("/").pop().replace(/^stream_/, "").trim();
  const pages = [];
  if (mediaId.length >= 6) pages.push(`https://stream.xcloud1.lol/${mediaId}`);
  pages.push(url);

  const out = [];
  const seen = new Set();
  for (const pageUrl of pages) {
    try {
      const rawHtml = String(
        (await http.get(pageUrl, { headers: { "User-Agent": CF_BYPASS_UA, Referer: "https://xcloud.tattoo/" } }))
          .data || ""
      );
      const html = rawHtml
        .replace(/\\\//g, "/")
        .replace(/&amp;/g, "&")
        .replace(/\\u0026/g, "&")
        .replace(/\\u003d/g, "=");

      const subs = [];
      for (const m of html.matchAll(/"lang"\s*:\s*"([^"]+)"[^}]*?"tgid"\s*:\s*(\d+)/gi)) {
        subs.push({ id: `xc_${m[2]}`, url: `https://sub.xcloud.icu/${m[2]}`, lang: m[1] });
      }
      for (const m of html.matchAll(/https?:\/\/[a-zA-Z0-9.-]+\.workers\.dev\/(?:hls|m3u8)\/[^\s"'<>\\]+/gi)) {
        const hlsUrl = m[0].replace(/[,;)\]}]+$/, "");
        if (!seen.has(hlsUrl)) {
          seen.add(hlsUrl);
          out.push(
            mkLink("XCloud", "XCloud HLS 1080p", hlsUrl, { "User-Agent": CF_BYPASS_UA, Referer: pageUrl }, subs)
          );
        }
      }
      if (out.length) break;
    } catch {}
  }
  return out;
}

// 3. Google Drive
async function extractGDrive(url) {
  const m = url.match(/(?:id=|\/d\/|\/file\/d\/)([a-zA-Z0-9_-]{15,})/);
  if (!m) return [];
  return [
    mkLink(
      "GDrive",
      "GDrive Direct 1080p",
      `https://drive.usercontent.google.com/download?id=${m[1]}&export=download&confirm=t`,
      { Referer: "https://drive.google.com/" }
    ),
  ];
}

// 4. StreamTape
async function extractStreamTape(url, referer) {
  try {
    const normUrl = url
      .replace(/https?:\/\/[^/]+/i, "https://streamtape.com")
      .replace(/\/v\//i, "/e/");
    const pageRef = referer || "https://hindidrama.net/";
    const res = await http.get(normUrl, {
      headers: { "User-Agent": CF_BYPASS_UA, Referer: pageRef },
    });
    const html = String(res.data || "");
    const m = html.match(
      /document\.getElementById\(['"](?:no)?robotlink['"]\)\.innerHTML\s*=\s*["']([^"']+)["']\s*\+\s*\(?["']([^"']+)["']\)?\.substring\((\d+)\)(?:\.substring\((\d+)\))?/
    );
    if (!m) return [];
    let part2 = m[2];
    const sub1 = parseInt(m[3] || "0", 10);
    const sub2 = parseInt(m[4] || "0", 10);
    if (sub1 > 0 && part2.length > sub1) part2 = part2.slice(sub1);
    if (sub2 > 0 && part2.length > sub2) part2 = part2.slice(sub2);

    let finalUrl = `${m[1]}${part2}`;
    if (finalUrl.startsWith("//")) finalUrl = `https:${finalUrl}`;
    else if (finalUrl.startsWith("/")) finalUrl = `https:/${finalUrl}`;
    if (!finalUrl.includes("stream=1")) {
      finalUrl += finalUrl.includes("?") ? "&stream=1" : "?stream=1";
    }
    return [
      mkLink("StreamTape", "StreamTape MP4", finalUrl, {
        "User-Agent": CF_BYPASS_UA,
        Referer: normUrl,
      }),
    ];
  } catch {
    return [];
  }
}

// 5. Voe
async function extractVoe(url, referer) {
  try {
    const pageRef = referer || `${getOrigin(url)}/`;
    let html = String(
      (await http.get(url, { headers: { "User-Agent": CF_BYPASS_UA, Referer: pageRef } })).data || ""
    );
    const redir = html.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/)?.[1];
    const activeUrl = redir || url;
    if (redir) {
      html = String(
        (await http.get(redir, { headers: { "User-Agent": CF_BYPASS_UA, Referer: url } })).data || ""
      );
    }
    const hdrs = { "User-Agent": CF_BYPASS_UA, Referer: activeUrl, Origin: getOrigin(activeUrl) };
    const out = [];
    const hlsB64 = html.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/)?.[1];
    const mp4B64 = html.match(/['"]mp4['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/)?.[1];

    if (hlsB64) {
      const dec = Buffer.from(hlsB64, "base64").toString("utf8").trim();
      if (dec.startsWith("http")) out.push(mkLink("Voe", "Voe HLS", dec, hdrs));
    }
    if (mp4B64) {
      const dec = Buffer.from(mp4B64, "base64").toString("utf8").trim();
      if (dec.startsWith("http")) out.push(mkLink("Voe", "Voe MP4", dec, hdrs));
    }
    return out.length ? out : extractBaseJWP(activeUrl, pageRef, "Voe");
  } catch {
    return [];
  }
}

// 6. Pixeldrain
async function extractPixeldrain(url, qualTag = "") {
  const cleaned = cleanUrl(url);
  const m = cleaned.match(/pixeldrain\.[a-z]+\/(?:u|api\/file|l)\/([a-zA-Z0-9_-]+)/i);
  if (!m) return [];
  const host = cleaned.includes("pixeldrain.dev")
    ? "https://pixeldrain.dev"
    : "https://pixeldrain.com";
  return [
    mkLink(
      "Pixeldrain",
      `Pixeldrain Direct ${qualTag}`.trim(),
      `${host}/api/file/${m[1]}?download`,
      { Referer: `${host}/` }
    ),
  ];
}

// 7. HBPlay / FuckingFast
async function extractHbPlay(url, qualTag = "") {
  const cleaned = cleanUrl(url);
  const uParam = cleaned.split("u=")[1]?.split("&")[0]?.trim();
  if (!uParam) return [];
  try {
    const dec = cleanUrl(Buffer.from(uParam, "base64").toString("utf8"));
    if (dec.startsWith("http")) {
      return [mkLink("HBPlay", `HubCloud [HBPlay] ${qualTag || getQualityTag(dec)}`.trim(), dec)];
    }
  } catch {}
  return [];
}

async function extractFuckingFast(url, qualTag = "") {
  try {
    const cleaned = cleanUrl(url);
    const html = String((await http.get(cleaned, { headers: KAT_HEADERS })).data || "");
    const direct =
      html.match(/window\.open\(["'](https?:\/\/fuckingfast\.net\/dl\/[^"']+)["']\)/)?.[1] ||
      html.match(/["'](https?:\/\/fuckingfast\.net\/dl\/[^"']+)["']/)?.[1];
    if (direct) {
      return [
        mkLink("BuzzServer", `HubCloud [Buzz Server] ${qualTag}`.trim(), cleanUrl(direct), {
          Referer: cleaned,
        }),
      ];
    }
  } catch {}
  return [];
}

// 8. V-Cloud & HubCloud
async function extractVCloud(url) {
  const out = [];
  try {
    let base = getOrigin(url);
    const latest = await getLatestBaseUrl(
      base,
      url.toLowerCase().includes("hubcloud") ? "hubcloud" : "vcloud"
    );
    let newUrl = url;
    if (base !== latest && latest.startsWith("http")) {
      newUrl = url.replace(base, latest);
      base = latest;
    }

    const html = String((await http.get(newUrl, { headers: KAT_HEADERS })).data || "");
    const $ = cheerio.load(html);
    let nextLink = "";

    if (newUrl.toLowerCase().includes("/video/")) {
      nextLink = $("div.vd > center > a").attr("href") || "";
    } else if (newUrl.toLowerCase().includes("vcloud")) {
      const b64 = html.match(/var\s+url\s*=\s*atob\s*\(\s*atob\s*\(\s*['"]([^'"]+)['"]\s*\)\s*\)/)?.[1];
      if (b64) {
        const first = Buffer.from(b64, "base64").toString("utf8");
        nextLink = Buffer.from(first, "base64").toString("utf8");
      }
    } else {
      nextLink = html.match(/var\s+url\s*=\s*['"]([^'"]*)['"]/)?.[1] || "";
    }

    if (!nextLink) return [];
    if (!nextLink.startsWith("http")) {
      nextLink = `${base.replace(/\/+$/, "")}/${nextLink.replace(/^\/+/, "")}`;
    }

    const finalHtml = String(
      (await http.get(nextLink, { headers: { ...KAT_HEADERS, Referer: newUrl } })).data || ""
    );
    const $f = cheerio.load(finalHtml);
    const header = $f("div.card-header").text().trim();
    const size = $f("i#size").text().trim();
    const suffix = header || size ? ` ${header} [${size}]`.trimEnd() : "";
    const pxlVar = finalHtml.match(/var\s+pxl\s*=\s*["']([^"']+)["']/)?.[1];
    const seen = new Set();

    $f("h2 a.btn, div.card-body a.btn, a.btn").each((_, el) => {
      const href = ($f(el).attr("href") || "").trim();
      const text = $f(el).text().trim();
      if (!href) return;
      if (/FSL Server/i.test(text) && href.startsWith("http") && !seen.has(href)) {
        seen.add(href);
        out.push(mkLink("V-Cloud", `V-Cloud [FSL Server]${suffix}`, href));
      } else if (/FSLv2/i.test(text) && href.startsWith("http") && !seen.has(href)) {
        seen.add(href);
        out.push(mkLink("V-Cloud", `V-Cloud [FSLv2]${suffix}`, href));
      } else if (/pixeldra|PixelServer|Pixeldrain/i.test(`${href} ${text}`)) {
        const pRaw = pxlVar && pxlVar.startsWith("http") ? pxlVar : href;
        if (pRaw.startsWith("http")) {
          const pBase = getOrigin(pRaw);
          const pId = pRaw.split("?")[0].split("/").pop();
          const finalUrl = /download|\/api\/file\//i.test(pRaw)
            ? pRaw
            : `${pBase}/api/file/${pId}?download`;
          if (!seen.has(finalUrl)) {
            seen.add(finalUrl);
            out.push(
              mkLink("V-Cloud", `V-Cloud [Pixeldrain]${suffix}`, finalUrl, { Referer: `${pBase}/` })
            );
          }
        }
      }
    });
  } catch {}
  return out;
}

async function extractHubCloud(url, referer) {
  const out = [];
  try {
    const cleaned = cleanUrl(url);
    const res = await http.get(cleaned, {
      headers: { ...KAT_HEADERS, ...(referer ? { Referer: referer } : {}) },
    });
    const html = String(res.data || "");
    const $ = cheerio.load(html);
    const curUrl = res.request?.res?.responseUrl || cleaned;
    const qTag = getQualityTag(`${$("title").text()} ${$("div.card-header, h5, h6").first().text()}`);

    const gamerRaw = curUrl.includes("hubcloud.php")
      ? curUrl
      : $("a#download, a[href*='hubcloud.php']").attr("href") ||
        html.match(/(?:href|url)\s*=\s*['"](https?:\/\/[^'"]*hubcloud\.php[^'"]*)['"]/)?.[1];

    let $g = $;
    const gamerRef = cleanUrl(gamerRaw || curUrl);
    if (gamerRaw && gamerRaw !== curUrl) {
      const gRes = await http.get(cleanUrl(gamerRaw), {
        headers: { ...KAT_HEADERS, Referer: curUrl },
      });
      $g = cheerio.load(String(gRes.data || ""));
    }

    const tasks = [];
    $g("a#fsl, a:contains('FSL Server'), a[href*='r2.cloudflarestorage.com']").each((_, el) => {
      const u = cleanUrl($g(el).attr("href"));
      if (u.startsWith("http")) out.push(mkLink("HubCloud", `HubCloud [FSL] ${qTag}`.trim(), u));
    });
    $g("a[href*='pixel.hubcloud'], a:contains('10Gbps')").each((_, el) => {
      const u = cleanUrl($g(el).attr("href"));
      if (u.startsWith("http")) {
        out.push(mkLink("HubCloud", `HubCloud [10Gbps] ${qTag}`.trim(), u, { Referer: gamerRef }));
      }
    });
    $g("a[href*='hbplay.pages.dev']").each((_, el) => {
      tasks.push(extractHbPlay(cleanUrl($g(el).attr("href")), qTag));
    });
    $g("a#pxl-1, a[href*='pixeldrain']").each((_, el) => {
      tasks.push(extractPixeldrain(cleanUrl($g(el).attr("href")), qTag));
    });
    $g("a#fuckingfast, a[href*='fuckingfast.net'], a:contains('Buzz Server')").each((_, el) => {
      tasks.push(extractFuckingFast(cleanUrl($g(el).attr("href")), qTag));
    });

    const settled = await Promise.allSettled(tasks);
    settled.forEach((r) => {
      if (r.status === "fulfilled") out.push(...r.value);
    });
  } catch {}
  return out;
}

// 9. GDFlix & GDLink
async function extractGdFlix(url, referer, depth = 0) {
  const out = [];
  try {
    let base = getOrigin(cleanUrl(url));
    const latest = await getLatestBaseUrl(base, "gdflix");
    let newUrl = cleanUrl(url);
    if (base !== latest && latest.startsWith("http")) {
      newUrl = newUrl.replace(base, latest);
      base = latest;
    }

    const res = await http.get(newUrl, {
      headers: { ...KAT_HEADERS, ...(referer ? { Referer: referer } : {}) },
    });
    const html = String(res.data || "");
    const $ = cheerio.load(html);
    const activeOrigin = getOrigin(res.request?.res?.responseUrl || newUrl, base);

    const fileName = $("ul > li.list-group-item:contains('Name')").text().split("Name : ")[1]?.trim() || "";
    const fileSize = $("ul > li.list-group-item:contains('Size')").text().split("Size : ")[1]?.trim() || "";
    const suffix = fileName || fileSize ? ` ${fileName}[${fileSize}]` : "";

    const anchors = [];
    $("div.text-center a").each((_, el) => {
      const text = $(el).text().trim();
      const raw = cleanUrl($(el).attr("href"));
      if (!raw) return;
      const resolved = raw.startsWith("http")
        ? raw
        : `${activeOrigin}${raw.startsWith("/") ? "" : "/"}${raw}`;
      anchors.push({ text, resolved });
    });

    for (const { text, resolved } of anchors) {
      if (/FSL V2/i.test(text)) {
        out.push(mkLink("GDFlix", `GDFlix [FSL V2]${suffix}`, resolved));
      } else if (/DIRECT DL|DIRECT SERVER/i.test(text)) {
        out.push(mkLink("GDFlix", `GDFlix [Direct]${suffix}`, resolved));
      } else if (/CLOUD DOWNLOAD \[R2\]/i.test(text)) {
        out.push(mkLink("GDFlix", `GDFlix [Cloud R2]${suffix}`, resolved));
      } else if (/pixeldra/i.test(resolved)) {
        out.push(...(await extractPixeldrain(resolved, suffix)));
      } else if (/Instant DL/i.test(text)) {
        try {
          const r = await axios.get(resolved, {
            headers: KAT_HEADERS,
            maxRedirects: 0,
            validateStatus: (s) => s >= 200 && s < 400,
            timeout: 5000,
          });
          const loc = r.headers.location || "";
          if (loc) {
            const direct = loc.includes("url=")
              ? decodeURIComponent(loc.split("url=")[1].split("&")[0])
              : loc;
            if (direct.startsWith("http")) {
              out.push(mkLink("GDFlix", `GDFlix [Instant DL]${suffix}`, direct));
            }
          }
        } catch {}
      } else if (/FAST CLOUD/i.test(text)) {
        try {
          const cHtml = String(
            (await http.get(resolved, { headers: { ...KAT_HEADERS, Referer: newUrl } })).data || ""
          );
          const $c = cheerio.load(cHtml);
          const dlink = cleanUrl($c("div.card-body a").attr("href"));
          if (dlink.startsWith("http")) {
            out.push(mkLink("GDFlix", `GDFlix [Fast Cloud]${suffix}`, dlink));
          }
        } catch {}
      } else if (/GoFile/i.test(text) && depth < 2) {
        try {
          const gHtml = String((await http.get(resolved, { headers: KAT_HEADERS })).data || "");
          const $g = cheerio.load(gHtml);
          const gHref = cleanUrl($g(".row .row a[href*='gofile']").first().attr("href"));
          if (gHref.startsWith("http")) out.push(...(await extractGofile(gHref)));
        } catch {}
      }
    }
  } catch {}
  return out;
}

// 10. Gofile
async function extractGofile(url) {
  try {
    const id = url.match(/\/(?:\?c=|d\/)([\da-zA-Z-]+)/)?.[1];
    if (!id) return [];
    const baseHdrs = { "User-Agent": CS_EXT_UA, Referer: "https://gofile.io/", Origin: "https://gofile.io" };
    const acc = await http.post("https://api.gofile.io/accounts", {}, { headers: baseHdrs });
    const token = acc.data?.data?.token;
    if (!token) return [];

    const slot = Math.floor(Date.now() / 1000 / 14400);
    const webToken = crypto
      .createHash("sha256")
      .update(`${CS_EXT_UA}::en-GB::${token}::${slot}::12af056dacea0b`)
      .digest("hex");

    const cont = await http.get(
      `https://api.gofile.io/contents/${id}?page=1&pageSize=50&sortField=name&sortDirection=1`,
      {
        headers: {
          ...baseHdrs,
          Authorization: `Bearer ${token}`,
          "X-BL": "en-GB",
          "X-Website-Token": webToken,
        },
      }
    );
    const children = cont.data?.data?.children || {};
    return Object.values(children)
      .filter((f) => f && f.type === "file" && f.link)
      .map((f) =>
        mkLink("Gofile", `[Gofile] ${f.name || "Video"}`, f.link, {
          Cookie: `accountToken=${token}`,
        })
      );
  } catch {
    return [];
  }
}

// 11. Driveleech / Driveseed
async function extractDriveleech(url) {
  const out = [];
  try {
    const base = getOrigin(url);
    let html = String((await http.get(url, { headers: KAT_HEADERS })).data || "");
    if (url.includes("r?key=")) {
      const redir = html.match(/replace\("([^"]+)"\)/)?.[1];
      if (redir) html = String((await http.get(`${base}${redir}`, { headers: KAT_HEADERS })).data || "");
    }
    const $ = cheerio.load(html);
    const fileName = $("ul > li.list-group-item:contains('Name')").text().split("Name : ")[1]?.trim() || "";
    const fileSize = $("ul > li.list-group-item:contains('Size')").text().split("Size : ")[1]?.trim() || "";
    const suffix = fileName ? ` ${fileName}[${fileSize}]` : "";

    const links = [];
    $("div.text-center > a").each((_, el) => {
      links.push({ text: $(el).text().trim(), href: $(el).attr("href") || "" });
    });

    for (const { text, href } of links) {
      if (text.includes("Cloud Download") && href.startsWith("http")) {
        out.push(mkLink("Driveleech", `Driveleech [Cloud]${suffix}`, href));
      } else if (text.includes("Instant Download") && href.startsWith("http")) {
        try {
          const r = await axios.get(href, { maxRedirects: 0, validateStatus: (s) => s >= 200 && s < 400 });
          const instant = r.headers.location?.split("?url=")[1];
          if (instant) out.push(mkLink("Driveleech", `Driveleech [Instant]${suffix}`, instant));
        } catch {}
      } else if (text.includes("Resume Cloud")) {
        try {
          const rHtml = String((await http.get(`${base}${href}`, { headers: KAT_HEADERS })).data || "");
          const direct = cheerio.load(rHtml)("a.btn-success").attr("href");
          if (direct?.startsWith("http")) {
            out.push(mkLink("Driveleech", `Driveleech [ResumeCloud]${suffix}`, direct));
          }
        } catch {}
      } else if (/gofile/i.test(text) && href.startsWith("http")) {
        out.push(...(await extractGofile(href)));
      }
    }
  } catch {}
  return out;
}

// 12. Videostr / Wootly / VibePlayer / Asianload / MegaPlay / FlixCloud / PpzjYoutube
async function extractVideostr(url) {
  try {
    const base = getOrigin(url);
    const hdrs = { Accept: "*/*", "X-Requested-With": "XMLHttpRequest", Referer: `${base}/`, "User-Agent": CS_EXT_UA };
    const html = String((await http.get(url, { headers: hdrs })).data || "");
    const fileId = cheerio.load(html)('[id$="-player"]').attr("data-id");
    if (!fileId) return [];
    const triple = html.match(/\b([a-zA-Z0-9]{16})\b[\s\S]*?\b([a-zA-Z0-9]{16})\b[\s\S]*?\b([a-zA-Z0-9]{16})\b/);
    const nonce = triple ? triple[1] + triple[2] + triple[3] : html.match(/\b[a-zA-Z0-9]{48}\b/)?.[0];
    if (!nonce) return [];
    const res = await http.get(`${base}/embed-1/v3/e-1/getSources?id=${fileId}&_k=${nonce}`, { headers: hdrs });
    const m3u8 = res.data?.sources?.[0]?.file;
    return m3u8
      ? [mkLink("Videostr", "Videostr HLS", m3u8, { "User-Agent": CS_EXT_UA, Origin: base, Referer: `${base}/` })]
      : [];
  } catch {
    return [];
  }
}

async function extractWootly(url, referer) {
  try {
    const html = String((await http.get(url)).data || "");
    const iframe = cheerio.load(html)("iframe").attr("src");
    if (!iframe) return [];
    const iHtml = String(
      (await http.post(iframe, "qdfx=1", { headers: { Referer: url, "Content-Type": "application/x-www-form-urlencoded" } })).data || ""
    );
    const vd = iHtml.match(/var\s+vd\s*=\s*["']([^"']+)["']/)?.[1];
    const tk = iHtml.match(/tk\s*=\s*["']([^"']+)["']/)?.[1];
    if (!vd || !tk) return [];
    const streamUrl = String(
      (await http.get(`https://web.wootly.ch/grabm?t=${tk}&id=${vd}`, { headers: { Referer: iframe } })).data || ""
    ).trim();
    return streamUrl.startsWith("http")
      ? [mkLink("Wootly", "Wootly Direct", streamUrl, { Referer: referer || "" })]
      : [];
  } catch {
    return [];
  }
}

async function extractVibePlayer(url, referer) {
  try {
    const html = String((await http.get(url, { headers: referer ? { Referer: referer } : {} })).data || "");
    const src = html.match(/const\s+src\s*=\s*["']([^"']+)["']/)?.[1];
    return src ? [mkLink("VibePlayer", "VibePlayer HLS", src, { Referer: `${getOrigin(url)}/` })] : [];
  } catch {
    return [];
  }
}

async function extractAsianload(url) {
  try {
    const html = String((await http.get(url)).data || "");
    const script = cheerio.load(html)("div#player + script").html() || "";
    const unpacked = unpackJs(script);
    const out = [];
    for (const m of unpacked.matchAll(/window\.atob\("([^"]+)"\)/g)) {
      const dec = Buffer.from(m[1], "base64").toString("utf8");
      if (dec.includes(".m3u8") || dec.includes(".mp4")) {
        out.push(mkLink("AsianLoad", dec.includes(".m3u8") ? "AsianLoad HLS" : "AsianLoad MP4", dec, { Referer: url }));
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function extractMegaPlay(url, referer) {
  try {
    const host = getOrigin(url);
    const html = String(
      (await http.get(url, { headers: { "User-Agent": CS_EXT_UA, Referer: referer || "https://anikototv.to/" } })).data || ""
    );
    const el = cheerio.load(html)("#megaplay-player");
    const streamId =
      el.attr("data-id") || el.attr("data-realid") || url.match(/\/stream\/s-\d+\/(\d+)\//)?.[1];
    if (!streamId) return [];
    const type = url.toLowerCase().includes("/dub") ? "dub" : "sub";
    const res = await http.get(`${host}/stream/getSources?id=${streamId}&type=${type}`, { headers: { Referer: url } });
    const m3u8 = res.data?.sources?.file;
    if (!m3u8) return [];
    const subs = (res.data?.tracks || [])
      .filter((t) => (t.kind === "captions" || t.kind === "subtitles") && t.file)
      .map((t, i) => ({ id: `mp_${i}`, url: t.file, lang: t.label || "eng" }));
    return [mkLink("MegaPlay", `MegaPlay (${type.toUpperCase()})`, m3u8, { "User-Agent": CS_EXT_UA, Origin: host, Referer: `${host}/` }, subs)];
  } catch {
    return [];
  }
}

async function extractFlixCloud(url) {
  try {
    const base = getOrigin(url, "https://flixcloud.cc");
    const html = String((await http.get(url, { headers: { Referer: `${base}/` } })).data || "");
    const script = cheerio.load(html)('script:contains("video_id")').html() || "";
    const start = script.indexOf("data:{");
    if (start < 0) return [];
    const from = script.indexOf("{", start);
    let depth = 0, end = -1;
    for (let i = from; i < script.length; i++) {
      if (script[i] === "{") depth++;
      else if (script[i] === "}") {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) return [];
    const dataObj = JSON.parse(
      script.slice(from, end + 1).replace(/([{,]\s*)([A-Za-z0-9_]+)(\s*:)/g, '$1"$2"$3')
    );
    const subs = (dataObj.subtitles || [])
      .filter((s) => s.url?.startsWith("http"))
      .map((s, i) => ({ id: `fc_${i}`, url: s.url, lang: s.language || "eng" }));
    delete dataObj.subtitles;

    const tokRes = await http.post(`${CS_MULTI_DECRYPT_API}/dec-flixcloud?type=token`, { data: dataObj });
    const token = tokRes.data?.result?.token;
    const contextObj = tokRes.data?.result?.context;
    if (!token || !contextObj) return [];

    const streamRes = await http.get(`${base}/api/m3u8/${token}`, {
      headers: { "User-Agent": CS_EXT_UA, Referer: `${base}/` },
    });
    const decRes = await http.post(`${CS_MULTI_DECRYPT_API}/dec-flixcloud?type=stream`, {
      data: { context: contextObj, stream_response: streamRes.data },
    });
    const stream = decRes.data?.result?.stream;
    const wPayload = decRes.data?.result?.context?.w_payload || "";
    if (!stream) return [];

    return [
      mkLink(
        "FlixCloud",
        "FlixCloud HLS 1080p",
        `${CS_MULTI_DECRYPT_API}/parse-flixcloud?url=${stream}&w_payload=${wPayload}`,
        { Origin: base, Referer: `${base}/`, "User-Agent": CS_EXT_UA },
        subs
      ),
    ];
  } catch {
    return [];
  }
}

function evpBytesToKey(passwordBuf, salt) {
  let prev = Buffer.alloc(0);
  const out = [];
  let len = 0;
  while (len < 48) {
    prev = crypto.createHash("md5").update(Buffer.concat([prev, passwordBuf, salt])).digest();
    out.push(prev);
    len += prev.length;
  }
  const full = Buffer.concat(out);
  return { key: full.subarray(0, 32), iv: full.subarray(32, 48) };
}

async function extractPpzjYoutube(url, referer) {
  try {
    const domain = getOrigin(url);
    const hdrs = {
      "User-Agent": CS_EXT_UA,
      Referer: domain,
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded",
    };
    const html = String((await http.get(url, { headers: hdrs })).data || "");
    const encs = [...html.matchAll(/const\s*id(?:User|file)_enc\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
    if (encs.length < 2) return [];

    const decHex = (hex, pass) => {
      const buf = Buffer.from(hex, "hex");
      const { key, iv } = evpBytesToKey(Buffer.from(pass), buf.subarray(8, 16));
      const d = crypto.createDecipheriv("aes-256-cbc", key, iv);
      return Buffer.concat([d.update(buf.subarray(16)), d.final()]).toString("utf8");
    };
    const encHex = (plain, pass) => {
      const salt = crypto.randomBytes(8);
      const { key, iv } = evpBytesToKey(Buffer.from(pass), salt);
      const c = crypto.createCipheriv("aes-256-cbc", key, iv);
      return Buffer.concat([Buffer.from("Salted__"), salt, c.update(plain, "utf8"), c.final()]).toString("hex");
    };

    const fileId = decHex(encs[0], "jcLycoRJT6OWjoWspgLMOZwS3aSS0lEn");
    const userId = decHex(encs[1], "PZZ3J3LDbLT0GY7qSA5wW5vchqgpO36O");
    const payload = JSON.stringify({
      idfile: fileId,
      iduser: userId,
      domain_play: referer || "https://m4uhd.vip",
      platform: "Linux armv81",
      hlsSupport: true,
    });
    const encPayload = encHex(payload, "vlVbUQhkOhoSfyteyzGeeDzU0BHoeTyZ");
    const sig = crypto
      .createHash("md5")
      .update(encPayload + "KRWN3AdgmxEMcd2vLN1ju9qKe8Feco5h")
      .digest("hex");

    const resp = await http.post(
      "https://api-play-270325.ppzj-youtube.cfd/api/tp1rd/playiframe",
      new URLSearchParams({ data: `${encPayload}|${sig}` }).toString(),
      { headers: hdrs }
    );
    const encVid = String(resp.data?.data || "").split("|")[0];
    if (!encVid) return [];
    const videoUrl = decHex(encVid, "oJwmvmVBajMaRCTklxbfjavpQO7SZpsL");
    return [mkLink("PpzjYoutube", "PpzjYoutube HLS 1080p", videoUrl, { Referer: domain })];
  } catch {
    return [];
  }
}

// ==========================================
// UNIFIED EXTRACTOR DISPATCHER
// ==========================================
async function extractFromUrl(url, referer = "", depth = 0) {
  if (!url || !url.startsWith("http") || depth > 3) return [];
  const low = url.toLowerCase();

  if (low.includes("xcloud") || low.includes(".workers.dev/hls/") || low.includes(".workers.dev/m3u8/")) {
    return extractXCloud(url);
  }
  if (/\.(m3u8|mp4|mpd)(\?|$)/i.test(low)) {
    return [mkLink("Direct", "Direct Stream", url, referer ? { Referer: referer } : {})];
  }

  if (low.includes("fastdlserver")) {
    try {
      const r = await axios.get(url, { maxRedirects: 0, validateStatus: (s) => s >= 200 && s < 400 });
      const loc = r.headers.location;
      if (loc) {
        const unwrapped = loc.includes("url=")
          ? decodeURIComponent(loc.split("url=")[1].split("&")[0])
          : loc;
        return extractFromUrl(unwrapped, "", depth + 1);
      }
    } catch {}
    return [];
  }

  if (/(linksmod|hblinks|hubdrive|howblogs|goflix\.sbs|modiplay)/i.test(low)) {
    try {
      const html = String((await http.get(url, { headers: KAT_HEADERS })).data || "");
      const $ = cheerio.load(html);
      const targets = new Set();
      if (low.includes("modiplay")) {
        for (const m of html.matchAll(/switchServer\(['"](https?:\/\/[^'"]+)/g)) targets.add(m[1]);
      } else if (low.includes("hubdrive")) {
        const h = $(".btn.btn-primary.btn-user.btn-success1.m-1").attr("href");
        if (h?.startsWith("http")) targets.add(h);
      } else {
        $("div .view-well > a, div#primary p > a, div.center_it a, a[href]").each((_, el) => {
          const h = cleanUrl($(el).attr("href"));
          if (h.startsWith("http") && !h.includes("t.me") && !h.includes(getOrigin(url))) targets.add(h);
        });
      }
      const res = await Promise.allSettled(
        [...targets].slice(0, 4).map((t) => extractFromUrl(t, url, depth + 1))
      );
      return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    } catch {
      return [];
    }
  }

  if (low.includes("drive.google.com")) return extractGDrive(url);
  if (/(streamtape|shavetape|strcloud|strtape|stape\.fun)/i.test(low)) return extractStreamTape(url, referer);
  if (/\bvoe\.(sx|to|co)\b/i.test(low)) return extractVoe(url, referer);
  if (low.includes("pixeldrain")) return extractPixeldrain(url);
  if (low.includes("hbplay.pages.dev")) return extractHbPlay(url);
  if (low.includes("fuckingfast.net")) return extractFuckingFast(url);
  if (low.includes("vcloud")) return extractVCloud(url);
  if (low.includes("hubcloud") || low.includes("gamerxyt")) return extractHubCloud(url, referer);
  if (low.includes("gdflix") || low.includes("gdlink")) return extractGdFlix(url, referer, depth);
  if (low.includes("gofile.io")) return extractGofile(url);
  if (low.includes("driveleech") || low.includes("driveseed")) return extractDriveleech(url);
  if (low.includes("videostr") || low.includes("streameeeeee")) return extractVideostr(url);
  if (low.includes("wootly.ch")) return extractWootly(url, referer);
  if (/(vibeplayer|vivibebe|bibiemb)/i.test(low)) return extractVibePlayer(url, referer);
  if (low.includes("asianload") || low.includes("embedload")) return extractAsianload(url);
  if (/(megaplay|vidwish|vidtube)/i.test(low)) return extractMegaPlay(url, referer);
  if (low.includes("flixcloud")) return extractFlixCloud(url);
  if (low.includes("ppzj-youtube")) return extractPpzjYoutube(url, referer);

  return extractBaseJWP(url, referer, getOrigin(url).replace(/^https?:\/\//, ""));
}

module.exports = {
  extractFromUrl,
  extractBaseJWP,
  extractXCloud,
  extractHubCloud,
  extractVCloud,
  extractGdFlix,
  extractPixeldrain,
  extractStreamTape,
  extractVoe,
  extractGDrive,
  extractGofile,
  extractDriveleech,
};

