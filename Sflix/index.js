const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");
const cheerio = require("cheerio");
const crypto = require("crypto");

// ================= CONFIG & CONSTANTS =================
const MAIN_URL = "https://sflix.film";
const PLAYER_URL = "https://mzfi.me";
const WEB_USER_AGENT =
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36";

const WEB_DOMAINS = [
    "https://sflix.film",
    "https://h5-api.aoneroom.com",
    "https://movie-box.co",
    "https://123moviesfree.club"
];

const TOKEN_BOOTSTRAP_URL =
    "https://apig.inmoviebox.com/wefeed-mobile-bff/tab/ranking-list?tabId=0&categoryType=4516404531735022304&page=1&perPage=1";

const SECRET_DEFAULT_B64 = "NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw==";

const USER_COOKIES =
    "sflix_i18n_lang=en; _ga=GA1.1.622965780.1794742147; " +
    "sflix_token=%22eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjE5NjY4NTU1NTcyNzgwNjIyNzYsImF0cCI6MywiZXh0IjoiMTc5NDc0MjE0NyIsImV4cCI6MTgwMjUxODE0NywiaWF0IjoxNzk0NzQxODQ3fQ.8aOIckQOSKyISQdl85SAJvuMlhXfWodHmcPOIvlg0pM%22; " +
    "vrk4n8fqhwc3jzy7pbsmgt6dx5lha2u9=01a1b98c-7aec-7761-b581-b09b7730a724_2; " +
    "dom3ic8zudi28v8lr6fgphwffqoz0j6c=01a1b98c-7aec-7761-b581-b09b7730a724";

const DEVICE_ID = crypto.randomBytes(16).toString("hex");
const MODERN_UA =
    "com.community.mbox.in/50020130 (Linux; U; Android 14; en_IN; Pixel 8; Build/UD1A.230803.041; Cronet/145.0.7582.0)";
const MODERN_CLIENT_INFO = JSON.stringify({
    package_name: "com.community.mbox.in",
    version_name: "4.0.03.0920.03",
    version_code: 50020130,
    os: "android",
    os_version: "14",
    device_id: DEVICE_ID,
    install_store: "official",
    gaid: "1b2212c1-dadf-43c3-a0c8-bd6ce48ae22d",
    brand: "Google",
    model: "Pixel 8",
    system_language: "en",
    net: "NETWORK_WIFI",
    region: "IN",
    timezone: "Asia/Calcutta",
    sp_code: ""
});

const REQUEST_HEADERS = {
    Referer: `${MAIN_URL}/`,
    "User-Agent": WEB_USER_AGENT,
    Cookie: USER_COOKIES,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
};

const CATALOG_MAP = {
    sflix_trending: `${MAIN_URL}/ranking-list?id=5514044369772445984&page_from=more_SUBJECTS_MOVIE`,
    sflix_cinema: `${MAIN_URL}/ranking-list?id=5692654647815587592&page_from=more_SUBJECTS_MOVIE`,
    sflix_hollywood: `${MAIN_URL}/ranking-list?id=8019599703232971616&page_from=more_SUBJECTS_MOVIE`,
    sflix_bollywood: `${MAIN_URL}/ranking-list?id=414907768299210008&page_from=more_SUBJECTS_MOVIE`,
    sflix_south: `${MAIN_URL}/ranking-list?id=3859721901924910512&page_from=more_SUBJECTS_MOVIE`,
    sflix_punjabi: `${MAIN_URL}/ranking-list?id=2602566563471442096&page_from=more_SUBJECTS_MOVIE`,
    sflix_popular: `${MAIN_URL}/ranking-list?id=6843072545655603600&page_from=more_SUBJECTS_MOVIE`,
    sflix_action: `${MAIN_URL}/ranking-list?id=4516404531735022304&page_from=more_SUBJECTS_MOVIE`,
    sflix_series: `${MAIN_URL}/ranking-list?id=1067246098818943288&page_from=more_SUBJECTS_MOVIE`,
    sflix_indian_drama: `${MAIN_URL}/ranking-list?id=4903182713986896328&page_from=more_SUBJECTS_MOVIE`,
    sflix_kdrama: `${MAIN_URL}/ranking-list?id=4380734070238626200&page_from=more_SUBJECTS_MOVIE`,
    sflix_cdrama: `${MAIN_URL}/ranking-list?id=8624142774394406504&page_from=more_SUBJECTS_MOVIE`,
    sflix_anime: `${MAIN_URL}/ranking-list?id=8434602210994128512&page_from=more_SUBJECTS_MOVIE`,
    sflix_turkish: `${MAIN_URL}/ranking-list?id=5177200225164885656&page_from=more_SUBJECTS_MOVIE`,
    sflix_western: `${MAIN_URL}/ranking-list?id=1440506765396822800&page_from=more_SUBJECTS_MOVIE`
};

let bearerToken = null;

// ================= AUTH & CRYPTO HELPERS =================
function md5(str) {
    return crypto.createHash("md5").update(str).digest("hex");
}

function generateXClientToken(ts = Date.now()) {
    const tsStr = String(ts);
    const reversed = tsStr.split("").reverse().join("");
    return `${tsStr},${md5(reversed)}`;
}

function buildCanonicalString(method, accept, contentType, urlStr, body, ts) {
    try {
        const parsed = new URL(urlStr);
        const params = Array.from(parsed.searchParams.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([k, v]) => `${k}=${v}`)
            .join("&");
        const canonicalUrl = params ? `${parsed.pathname}?${params}` : parsed.pathname;
        const bodyHash = body ? md5(body) : "";
        const bodyLen = body ? String(Buffer.byteLength(body)) : "";
        return `${method.toUpperCase()}\n${accept || ""}\n${contentType || ""}\n${bodyLen}\n${ts}\n${bodyHash}\n${canonicalUrl}`;
    } catch {
        return `${method.toUpperCase()}\n${accept || ""}\n${contentType || ""}\n\n${ts}\n\n`;
    }
}

function generateXTrSignature(method, accept, contentType, urlStr, body, ts = Date.now()) {
    const canonical = buildCanonicalString(method, accept, contentType, urlStr, body, ts);
    const decodedOnce = Buffer.from(SECRET_DEFAULT_B64, "base64").toString("utf8");
    const secretBytes = Buffer.from(decodedOnce, "base64");
    const sig = crypto.createHmac("md5", secretBytes).update(canonical).digest("base64");
    return `${ts}|2|${sig}`;
}

function isTokenValid(token) {
    if (!token) return false;
    try {
        const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
        return payload.exp > Math.floor(Date.now() / 1000) + 3600;
    } catch {
        return false;
    }
}

async function fetchAnonymousToken() {
    if (isTokenValid(bearerToken)) return bearerToken;
    try {
        const ts = Date.now();
        const resp = await axios.get(TOKEN_BOOTSTRAP_URL, {
            timeout: 8000,
            headers: {
                "user-agent": MODERN_UA,
                accept: "application/json",
                "content-type": "application/json",
                "x-client-token": generateXClientToken(ts),
                "x-tr-signature": generateXTrSignature("GET", "application/json", "application/json", TOKEN_BOOTSTRAP_URL, null, ts),
                "x-client-info": MODERN_CLIENT_INFO,
                "x-client-status": "0"
            }
        });
        const xUser = resp.headers["x-user"];
        if (xUser) {
            const token = JSON.parse(xUser).token;
            if (token) bearerToken = token;
        }
    } catch {}
    return bearerToken || "";
}

async function buildMobileAuthHeaders(url) {
    const ts = Date.now();
    const headers = {
        "user-agent": MODERN_UA,
        accept: "application/json",
        "content-type": "application/json",
        "x-client-token": generateXClientToken(ts),
        "x-tr-signature": generateXTrSignature("GET", "application/json", "application/json", url, null, ts),
        "x-client-info": MODERN_CLIENT_INFO,
        "x-client-status": "0"
    };
    const token = await fetchAnonymousToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return headers;
}

// ================= SCRAPING & NUXT HELPERS =================
function normalizePosterUrl(raw) {
    if (!raw || raw.startsWith("data:")) return undefined;
    const clean = raw.trim().split("?x-oss-process=")[0].split("?")[0];
    return clean.startsWith("http") ? clean : `${MAIN_URL}${clean.startsWith("/") ? "" : "/"}${clean}`;
}

async function fetchHtml(url) {
    const res = await axios.get(url, { headers: REQUEST_HEADERS, timeout: 10000, validateStatus: () => true });
    if (res.status === 429 || (typeof res.data === "string" && res.data.toLowerCase().includes("robot"))) {
        await new Promise((r) => setTimeout(r, 800));
        const retry = await axios.get(url, { headers: REQUEST_HEADERS, timeout: 10000 });
        return retry.data;
    }
    return res.data;
}

function extractItemsFromNuxt(html, defaultType = "movie") {
    const $ = cheerio.load(html);
    const nuxtRaw = $("script#__NUXT_DATA__").html();
    if (!nuxtRaw) return [];

    const metas = [];
    const seen = new Set();

    try {
        const arr = JSON.parse(nuxtRaw);
        for (const obj of arr) {
            if (!obj || typeof obj !== "object" || !("title" in obj) || !("detailPath" in obj)) continue;
            const title = String(arr[obj.title] || "").trim();
            const detailPath = String(arr[obj.detailPath] || "").trim();
            if (!title || !detailPath || title.includes("{movietitle}")) continue;

            const subjectId = obj.subjectId >= 0 ? String(arr[obj.subjectId] || "") : "";
            const subjectType = obj.subjectType >= 0 ? Number(arr[obj.subjectType]) : 1;
            let poster;
            if (obj.cover >= 0 && arr[obj.cover] && arr[obj.cover].url >= 0) {
                poster = normalizePosterUrl(arr[arr[obj.cover].url]);
            }

            const id = `sflix:${subjectId}:${detailPath}`;
            if (seen.has(id)) continue;
            seen.add(id);

            metas.push({
                id,
                type: subjectType === 2 ? "series" : defaultType,
                name: title,
                poster
            });
        }
    } catch {}

    return metas;
}

async function fetchCaptions(streamId, languageLabel, subjectId) {
    const subs = [];
    const seen = new Set();
    try {
        const subLink = `https://api6.aoneroom.com/wefeed-mobile-bff/subject-api/get-stream-captions?subjectId=${subjectId}&streamId=${streamId}`;
        const headers = await buildMobileAuthHeaders(subLink);
        const res = await axios.get(subLink, { headers, timeout: 6000 });
        const captions = res.data?.data?.extCaptions || [];
        for (const cap of captions) {
            if (!cap.url || seen.has(cap.url)) continue;
            seen.add(cap.url);
            subs.push({
                id: `sflix-sub-${subs.length}`,
                url: cap.url,
                lang: `${cap.lanName || cap.language || "English"} (${languageLabel})`
            });
        }
    } catch {}
    return subs;
}

// ================= STREMIO MANIFEST =================
const manifest = {
    id: "com.hungrysturdy.sflix",
    version: "1.0.0",
    name: "Sflix",
    description: "Sflix Movies, Series & Anime by HungrySturdy",
    logo: "https://raw.githubusercontent.com/techmind09/hungrysturdy/refs/heads/main/246481509.png",
    resources: ["catalog", "meta", "stream"],
    types: ["movie", "series"],
    idPrefixes: ["sflix:"],
    catalogs: [
        { type: "movie", id: "sflix_trending", name: "Sflix Trending", extra: [{ name: "search" }, { name: "skip" }] },
        { type: "movie", id: "sflix_cinema", name: "Sflix Cinema", extra: [{ name: "skip" }] },
        { type: "movie", id: "sflix_hollywood", name: "Sflix Hollywood", extra: [{ name: "skip" }] },
        { type: "movie", id: "sflix_bollywood", name: "Sflix Bollywood", extra: [{ name: "skip" }] },
        { type: "movie", id: "sflix_south", name: "Sflix South Indian", extra: [{ name: "skip" }] },
        { type: "movie", id: "sflix_punjabi", name: "Sflix Punjabi", extra: [{ name: "skip" }] },
        { type: "movie", id: "sflix_popular", name: "Sflix Popular Movies", extra: [{ name: "skip" }] },
        { type: "movie", id: "sflix_action", name: "Sflix Action & Thriller", extra: [{ name: "skip" }] },
        { type: "series", id: "sflix_series", name: "Sflix Top Series", extra: [{ name: "search" }, { name: "skip" }] },
        { type: "series", id: "sflix_indian_drama", name: "Sflix Indian Drama", extra: [{ name: "skip" }] },
        { type: "series", id: "sflix_kdrama", name: "Sflix K-Drama", extra: [{ name: "skip" }] },
        { type: "series", id: "sflix_cdrama", name: "Sflix C-Drama", extra: [{ name: "skip" }] },
        { type: "series", id: "sflix_anime", name: "Sflix Top Anime", extra: [{ name: "skip" }] },
        { type: "series", id: "sflix_turkish", name: "Sflix Turkish Drama", extra: [{ name: "skip" }] },
        { type: "series", id: "sflix_western", name: "Sflix Western TV", extra: [{ name: "skip" }] }
    ]
};

const builder = new addonBuilder(manifest);

// ================= 1. CATALOG HANDLER =================
builder.defineCatalogHandler(async ({ type, id, extra }) => {
    try {
        let targetUrl;
        if (extra && extra.search) {
            targetUrl = `${MAIN_URL}/search-result?keyword=${encodeURIComponent(extra.search)}`;
        } else {
            const base = CATALOG_MAP[id] || CATALOG_MAP.sflix_trending;
            const page = extra && extra.skip ? Math.floor(Number(extra.skip) / 20) + 1 : 1;
            targetUrl = page > 1 ? `${base}${base.includes("?") ? "&" : "?"}page=${page}` : base;
        }

        const html = await fetchHtml(targetUrl);
        const metas = extractItemsFromNuxt(html, type);
        return { metas };
    } catch {
        return { metas: [] };
    }
});

// ================= 2. META HANDLER =================
builder.defineMetaHandler(async ({ type, id }) => {
    const [, subjectId, detailPath] = id.split(":");
    if (!detailPath) return { meta: null };

    try {
        const url = subjectId ? `${MAIN_URL}/detail/${detailPath}?id=${subjectId}` : `${MAIN_URL}/detail/${detailPath}`;
        const html = await fetchHtml(url);
        const $ = cheerio.load(html);

        let title = $("h1.content-title").text().trim() || $("h2.title").text().trim() || detailPath;
        let poster = normalizePosterUrl($("div.info-image img").attr("data-src") || $("meta[property='og:image']").attr("content"));
        let description = $("p.content-desc").text().trim() || $("meta[property='og:description']").attr("content") || "";
        let releaseInfo = "";
        let genres = [];
        let imdbRating = "";
        const videos = [];

        const nuxtRaw = $("script#__NUXT_DATA__").html();
        if (nuxtRaw) {
            const arr = JSON.parse(nuxtRaw);
            const rootObj = arr.find((o) => o && typeof o === "object" && "subject" in o && "resource" in o);
            const sub = rootObj && rootObj.subject >= 0 ? arr[rootObj.subject] : null;

            if (sub) {
                if (sub.title >= 0) title = arr[sub.title] || title;
                if (sub.description >= 0) description = arr[sub.description] || description;
                if (sub.imdbRatingValue >= 0) imdbRating = String(arr[sub.imdbRatingValue] || "");
                if (sub.genre >= 0) genres = String(arr[sub.genre] || "").split(",").map((g) => g.trim()).filter(Boolean);
                if (sub.releaseDate >= 0) releaseInfo = String(arr[sub.releaseDate] || "").slice(0, 4);
                if (sub.cover >= 0 && arr[sub.cover]?.url >= 0) {
                    poster = normalizePosterUrl(arr[arr[sub.cover].url]) || poster;
                }
            }

            const resObj = rootObj && rootObj.resource >= 0 ? arr[rootObj.resource] : null;
            const seasonsArr = resObj && resObj.seasons >= 0 ? arr[resObj.seasons] : null;

            if (Array.isArray(seasonsArr)) {
                seasonsArr.forEach((seIdx, idx) => {
                    const seObj = arr[seIdx];
                    if (!seObj) return;
                    const seasonNum = seObj.se >= 0 ? Number(arr[seObj.se]) || idx + 1 : idx + 1;
                    const maxEp = seObj.maxEp >= 0 ? Number(arr[seObj.maxEp]) || 1 : 1;
                    for (let ep = 1; ep <= maxEp; ep++) {
                        videos.push({
                            id: `sflix:${subjectId}:${detailPath}:${seasonNum}:${ep}`,
                            title: `Episode ${ep}`,
                            season: seasonNum,
                            episode: ep
                        });
                    }
                });
            }
        }

        return {
            meta: {
                id,
                type: videos.length > 1 ? "series" : type,
                name: title,
                poster,
                description,
                releaseInfo,
                genres,
                imdbRating,
                videos: videos.length > 0 ? videos : undefined
            }
        };
    } catch {
        return { meta: null };
    }
});

// ================= 3. STREAM HANDLER =================
builder.defineStreamHandler(async ({ id }) => {
    const parts = id.split(":");
    const subjectId = parts[1];
    const detailPath = parts[2];
    const season = parts[3] ? Number(parts[3]) : 0;
    const episode = parts[4] ? Number(parts[4]) : 0;

    if (!subjectId || !detailPath) return { streams: [] };

    const streams = [];
    const emittedUrls = new Set();

    for (const domain of WEB_DOMAINS) {
        try {
            const playUrl =
                `${domain}/wefeed-h5api-bff/subject/play?subjectId=${subjectId}` +
                `&se=${season}&ep=${episode}&detailPath=${detailPath}` +
                `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;

            const referer = `${PLAYER_URL}/spa/videoPlayPage/movies/${detailPath}?id=${subjectId}&type=/movie/detail&lang=en`;
            const resp = await axios.get(playUrl, {
                timeout: 8000,
                headers: {
                    "User-Agent": WEB_USER_AGENT,
                    Referer: referer,
                    Origin: PLAYER_URL,
                    Accept: "application/json",
                    Cookie: USER_COOKIES,
                    "x-client-info": JSON.stringify({ timezone: "Asia/Calcutta" }),
                    "x-request-lang": "en",
                    "x-vip-restrict": "0",
                    "x-no-high-risk-restrict": "0"
                },
                validateStatus: () => true
            });

            if (resp.status !== 200 || !resp.data?.data) continue;
            const dataNode = resp.data.data;

            const processList = async (list, kind) => {
                if (!Array.isArray(list)) return;
                for (const item of list) {
                    if (!item.url || emittedUrls.has(item.url)) continue;
                    emittedUrls.add(item.url);

                    const signCookie = item.signCookie || null;
                    const signHeaderKey = item.signHeaderKey || "X-MB-Token";
                    const resolutions = item.resolutions || "";
                    const streamId = item.id || subjectId;

                    const reqHeaders = {
                        Origin: PLAYER_URL,
                        Referer: `${PLAYER_URL}/`,
                        "User-Agent": WEB_USER_AGENT,
                        Accept: "*/*"
                    };
                    if (signCookie) {
                        reqHeaders[signHeaderKey] = signCookie;
                        reqHeaders["Cookie"] = signCookie;
                    }

                    const subtitles = await fetchCaptions(streamId, "Original", subjectId);

                    streams.push({
                        name: `Sflix ${kind}`,
                        title: `${kind} ${resolutions ? `(${resolutions}p)` : ""}`.trim(),
                        url: item.url,
                        subtitles,
                        behaviorHints: {
                            notWebReady: true,
                            proxyHeaders: { request: reqHeaders }
                        }
                    });
                }
            };

            await processList(dataNode.dash, "DASH");
            await processList(dataNode.hls, "HLS");
            await processList(dataNode.streams, "MP4");

            if (streams.length > 0) break;
        } catch {
            continue;
        }
    }

    return { streams };
});

// ================= EXPRESS + VERCEL SERVER =================
const app = express();

app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    next();
});

app.get("/", (req, res) => {
    res.send(`
        <html>
            <body style="background:#111;color:#fff;font-family:sans-serif;text-align:center;padding:50px;">
                <h1>Sflix Stremio Addon</h1>
                <p>Install link: <code>${req.protocol}://${req.get("host")}/manifest.json</code></p>
                <a href="stremio://${req.get("host")}/manifest.json" style="color:#a855f7;font-size:18px;">Click to Install in Stremio</a>
            </body>
        </html>
    `);
});

app.use("/", getRouter(builder.getInterface()));

if (require.main === module) {
    const PORT = process.env.PORT || 7000;
    app.listen(PORT, () => console.log(`Sflix Addon running at http://127.0.0.1:${PORT}/manifest.json`));
}

module.exports = app;
