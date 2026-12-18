const axios = require("axios");
const cheerio = require("cheerio");
const { pickBestMatch, normalizeQuality, shortLangTag, buildSearchQueries } = require("./titleMatcher");

const HTML_DOMAINS = [
  "https://sflix.film",
  "https://movie-box.co",
  "https://123moviesfree.club"
];

const API_DOMAINS = [
  "https://h5-api.aoneroom.com",
  "https://sflix.film",
  "https://movie-box.co",
  "https://123moviesfree.club"
];

const PLAYER_URL = "https://mzfi.me";
const WEB_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DEFAULT_SFLIX_COOKIE =
  process.env.SFLIX_COOKIE ||
  "sflix_i18n_lang=en; _ga=GA1.1.622965780.1794742147; sflix_token=%22eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjE5NjY4NTU1NTcyNzgwNjIyNzYsImF0cCI6MywiZXh0IjoiMTc5NDc0MjE0NyIsImV4cCI6MTgwMjUxODE0NywiaWF0IjoxNzk0NzQxODQ3fQ.8aOIckQOSKyISQdl85SAJvuMlhXfWodHmcPOIvlg0pM%22; vrk4n8fqhwc3jzy7pbsmgt6dx5lha2u9=01a1b98c-7aec-7761-b581-b09b7730a724_2; dom3ic8zudi28v8lr6fgphwffqoz0j6c=01a1b98c-7aec-7761-b581-b09b7730a724";

const SFLIX_CATEGORIES = {
  featured: { label: "Sflix Featured", path: "/", type: "movie" },
  trending: { label: "Sflix Trending Now", path: "/ranking-list?id=5514044369772445984&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  cinema: { label: "Sflix Cinema", path: "/ranking-list?id=5692654647815587592&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  popular_movies: { label: "Sflix Popular Movies", path: "/ranking-list?id=6843072545655603600&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  action_thriller: { label: "Sflix Action & Thriller", path: "/ranking-list?id=4516404531735022304&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  hollywood: { label: "Sflix Hollywood", path: "/ranking-list?id=8019599703232971616&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  bollywood: { label: "Sflix Bollywood", path: "/ranking-list?id=414907768299210008&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  south_indian: { label: "Sflix South Indian", path: "/ranking-list?id=3859721901924910512&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  punjabi: { label: "Sflix Trending Punjabi", path: "/ranking-list?id=2602566563471442096&page_from=more_SUBJECTS_MOVIE", type: "movie" },
  top_series: { label: "Sflix Top Series", path: "/ranking-list?id=1067246098818943288&page_from=more_SUBJECTS_MOVIE", type: "series" },
  indian_drama: { label: "Sflix Indian Drama", path: "/ranking-list?id=4903182713986896328&page_from=more_SUBJECTS_MOVIE", type: "series" },
  short_tv: { label: "Sflix Hot Short TV", path: "/ranking-list?id=537172945375056936&page_from=more_SUBJECTS_MOVIE", type: "series" },
  kdrama: { label: "Sflix K-Drama", path: "/ranking-list?id=4380734070238626200&page_from=more_SUBJECTS_MOVIE", type: "series" },
  cdrama: { label: "Sflix C-Drama", path: "/ranking-list?id=8624142774394406504&page_from=more_SUBJECTS_MOVIE", type: "series" },
  anime: { label: "Sflix Top Anime", path: "/ranking-list?id=8434602210994128512&page_from=more_SUBJECTS_MOVIE", type: "series" },
  turkish_drama: { label: "Sflix Turkish Drama", path: "/ranking-list?id=5177200225164885656&page_from=more_SUBJECTS_MOVIE", type: "series" },
  western_tv: { label: "Sflix Western TV", path: "/ranking-list?id=1440506765396822800&page_from=more_SUBJECTS_MOVIE", type: "series" }
};

function getHtmlHeaders(referer = "https://sflix.film/") {
  return {
    "User-Agent": WEB_USER_AGENT,
    Referer: referer,
    Cookie: DEFAULT_SFLIX_COOKIE,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
  };
}

function getApiHeaders(referer = "https://movie-box.co/", origin = "https://movie-box.co") {
  return {
    "User-Agent": WEB_USER_AGENT,
    Referer: referer,
    Origin: origin,
    Cookie: DEFAULT_SFLIX_COOKIE,
    Accept: "application/json",
    "Content-Type": "application/json",
    "x-client-info": '{"timezone":"Asia/Calcutta"}',
    "x-request-lang": "en",
    "x-vip-restrict": "0",
    "x-no-high-risk-restrict": "0"
  };
}

function normalizePoster(raw, base = "https://sflix.film") {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("data:")) return undefined;
  const clean = trimmed.split("?x-oss-process=")[0].split("?")[0];
  if (clean.startsWith("//")) return `https:${clean}`;
  if (clean.startsWith("/")) return `${base}${clean}`;
  return clean.startsWith("http") ? clean : undefined;
}

function isRealSflixHtml(html) {
  if (typeof html !== "string" || html.length < 250) return false;
  if (/Just a moment|cf-challenge|cdn-cgi\/challenge-platform/i.test(html)) return false;
  return html.includes("__NUXT_DATA__") || html.includes("video-item") || html.includes("/detail/") || html.includes("content-title");
}

function parseNuxtArray(html) {
  const $ = cheerio.load(html);
  const raw = $("script#__NUXT_DATA__").html();
  if (!raw) return null;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : null;
  } catch {
    return null;
  }
}

function resolveNuxtVal(arr, idx) {
  if (typeof idx !== "number" || idx < 0 || idx >= arr.length) return undefined;
  return arr[idx];
}

function extractNuxtItems(arr, fallbackType = "movie", base = "https://sflix.film") {
  const posterMap = new Map();
  const items = [];
  const seen = new Set();

  for (const obj of arr) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;

    if ("detailPath" in obj && "cover" in obj) {
      const path = resolveNuxtVal(arr, obj.detailPath);
      const coverObj = resolveNuxtVal(arr, obj.cover);
      const coverUrl = coverObj && typeof coverObj === "object" ? resolveNuxtVal(arr, coverObj.url) : null;
      const norm = normalizePoster(coverUrl, base);
      if (typeof path === "string" && path && norm) posterMap.set(path, norm);
    }

    if ("title" in obj && "detailPath" in obj) {
      const title = resolveNuxtVal(arr, obj.title);
      const detailPath = resolveNuxtVal(arr, obj.detailPath);
      if (typeof title !== "string" || typeof detailPath !== "string") continue;
      if (!title.trim() || !detailPath.trim() || title.includes("{movietitle}")) continue;

      const subjectId = typeof obj.subjectId === "number" ? String(resolveNuxtVal(arr, obj.subjectId) || "") : "";
      const subjectType = typeof obj.subjectType === "number" ? resolveNuxtVal(arr, obj.subjectType) : null;
      const itemType = subjectType === 2 ? "series" : subjectType === 1 ? "movie" : fallbackType;

      let year;
      if (typeof obj.releaseDate === "number") {
        const y = parseInt(String(resolveNuxtVal(arr, obj.releaseDate) || "").slice(0, 4), 10);
        if (!Number.isNaN(y) && y > 1900) year = y;
      }

      let poster = posterMap.get(detailPath);
      if (!poster && typeof obj.cover === "number") {
        const coverObj = resolveNuxtVal(arr, obj.cover);
        if (coverObj && typeof coverObj === "object") {
          poster = normalizePoster(resolveNuxtVal(arr, coverObj.url), base);
        }
      }

      const id = subjectId ? `sflix:${itemType}:${subjectId}:${detailPath}` : `sflix:${itemType}:0:${detailPath}`;
      if (!seen.has(id)) {
        seen.add(id);
        items.push({ id, type: itemType, name: title.trim(), poster, year, releaseInfo: year ? String(year) : undefined });
      }
    }
  }
  return items;
}

async function fetchWithDomainFallback(path) {
  try {
    return await Promise.any(
      HTML_DOMAINS.map(async (domain) => {
        const url = `${domain}${path}`;
        const { data } = await axios.get(url, { headers: getHtmlHeaders(`${domain}/`), timeout: 3800 });
        if (isRealSflixHtml(data)) return { html: data, domain };
        throw new Error("Invalid or blocked Sflix HTML");
      })
    );
  } catch {
    return null;
  }
}

async function apiSearchSubjects(keyword, { type, page = 1 } = {}) {
  const wantType = type === "series" ? 2 : type === "movie" ? 1 : undefined;
  const body = { keyword: String(keyword || "").trim(), page, perPage: 20, ...(wantType ? { subjectType: wantType } : {}) };
  try {
    const res = await Promise.any(
      API_DOMAINS.map(async (domain) => {
        const { data } = await axios.post(`${domain}/wefeed-h5api-bff/subject/search`, body, {
          headers: getApiHeaders(`${domain}/`, domain),
          timeout: 3600
        });
        const items = data?.data?.items || data?.data?.subjectList || [];
        if (Array.isArray(items) && items.length) return items;
        throw new Error("No API search items");
      })
    );
    return res
      .filter((x) => x?.detailPath && x?.title)
      .map((x) => {
        const itemType = Number(x.subjectType) === 2 ? "series" : "movie";
        const year = parseInt(String(x.releaseDate || "").slice(0, 4), 10) || undefined;
        return {
          id: `sflix:${itemType}:${x.subjectId || 0}:${x.detailPath}`,
          type: itemType,
          name: String(x.title).split("[")[0].trim(),
          poster: normalizePoster(x?.cover?.url),
          year,
          releaseInfo: year ? String(year) : undefined,
          subjectId: String(x.subjectId || "0"),
          detailPath: String(x.detailPath),
          dubs: Array.isArray(x.dubs) ? x.dubs : []
        };
      });
  } catch {
    return [];
  }
}

async function apiFetchDetail(detailPath) {
  try {
    return await Promise.any(
      API_DOMAINS.map(async (domain) => {
        const { data } = await axios.get(`${domain}/wefeed-h5api-bff/detail?detailPath=${encodeURIComponent(detailPath)}`, {
          headers: getApiHeaders(`${domain}/`, domain),
          timeout: 3600
        });
        const d = data?.data;
        if (d?.subject?.subjectId || d?.subject?.title) return d;
        throw new Error("No detail");
      })
    );
  } catch {
    return null;
  }
}

async function fetchCategoryMetas(categoryKey, { search, skip, type } = {}) {
  const cat = SFLIX_CATEGORIES[categoryKey] || SFLIX_CATEGORIES.featured;
  const page = Math.floor((Number(skip) || 0) / 20) + 1;

  if (search && search.trim()) {
    const [apiItems, htmlRes] = await Promise.all([
      apiSearchSubjects(search.trim(), { type, page }),
      fetchWithDomainFallback(`/search-result?keyword=${encodeURIComponent(search.trim())}${page > 1 ? `&page=${page}` : ""}`)
    ]);
    const out = [...apiItems];
    const seen = new Set(out.map((x) => x.id));
    if (htmlRes) {
      const arr = parseNuxtArray(htmlRes.html);
      const htmlItems = arr ? extractNuxtItems(arr, cat.type, htmlRes.domain) : [];
      for (const it of htmlItems) {
        if (!seen.has(it.id)) {
          seen.add(it.id);
          out.push(it);
        }
      }
    }
    if (out.length) return out;
    return [];
  }

  const relPath = `${cat.path}${page > 1 ? `${cat.path.includes("?") ? "&" : "?"}page=${page}` : ""}`;
  const res = await fetchWithDomainFallback(relPath);
  if (!res) return [];

  const arr = parseNuxtArray(res.html);
  if (arr) {
    const nuxtItems = extractNuxtItems(arr, cat.type, res.domain);
    if (nuxtItems.length > 0) return nuxtItems;
  }

  const $ = cheerio.load(res.html);
  const domItems = [];
  const seen = new Set();

  $("a.video-item, a[href*='/detail/']").each((_, el) => {
    const href = $(el).attr("href") || "";
    if (!href.includes("/detail/")) return;
    const detailPath = href.split("/detail/")[1].split("?")[0];
    const idMatch = href.match(/[?&]id=(\d+)/);
    const subjectId = idMatch ? idMatch[1] : "0";
    const title =
      $(el).find("h3.text, .video-name h3, .video-name, h3").first().text().trim() ||
      ($(el).attr("title") || "").replace(/^go to\s+/i, "").replace(/\s+detail page$/i, "").trim();

    if (!title || !detailPath) return;
    const poster = normalizePoster(
      $(el).find("img.banner, .video-item-cover img, img").first().attr("data-src") ||
      $(el).find("img.banner, .video-item-cover img, img").first().attr("src"),
      res.domain
    );

    const id = `sflix:${cat.type}:${subjectId}:${detailPath}`;
    if (!seen.has(id)) {
      seen.add(id);
      domItems.push({ id, type: cat.type, name: title, poster });
    }
  });

  return domItems;
}

async function getSflixMeta(type, rawId) {
  const parts = String(rawId).split(":");
  const detailPath = parts[3] || "";
  const urlId = parts[2] || "";
  if (!detailPath) return null;

  // Try fast JSON API + HTML Nuxt in parallel so meta never fails if HTML is blocked
  const [apiDetail, htmlRes] = await Promise.all([
    apiFetchDetail(detailPath),
    fetchWithDomainFallback(`/detail/${detailPath}${urlId && urlId !== "0" ? `?id=${urlId}` : ""}`)
  ]);

  let title = "";
  let poster;
  let description = "";
  let subjectId = urlId;
  let subjectType = type === "series" ? 2 : 1;
  let year;
  let genres = [];
  const dubs = [];
  const videos = [];

  if (apiDetail?.subject) {
    const subj = apiDetail.subject;
    if (subj.subjectId) subjectId = String(subj.subjectId);
    if (subj.subjectType) subjectType = Number(subj.subjectType);
    if (subj.title) title = String(subj.title).split("[")[0].trim();
    if (subj.description) description = String(subj.description).trim();
    if (subj.genre) genres = String(subj.genre).split(",").map((s) => s.trim()).filter(Boolean);
    if (subj.releaseDate) {
      const y = parseInt(String(subj.releaseDate).slice(0, 4), 10);
      if (!Number.isNaN(y) && y > 1900) year = y;
    }
    if (subj.cover?.url) poster = normalizePoster(subj.cover.url);
    if (Array.isArray(subj.dubs)) {
      for (const d of subj.dubs) {
        if (d?.subjectId || d?.detailPath) {
          dubs.push({ name: d.lanName || "Dub", id: String(d.subjectId || ""), path: String(d.detailPath || detailPath) });
        }
      }
    }
    const seasonsArr = apiDetail.resource?.seasons;
    if (Array.isArray(seasonsArr)) {
      seasonsArr.forEach((seObj, sPos) => {
        const seasonNum = Math.max(1, Number(seObj?.se) || sPos + 1);
        const maxEp = Math.max(1, Number(seObj?.maxEp) || 1);
        if (subjectType === 2 || maxEp > 1 || seasonsArr.length > 1) {
          for (let ep = 1; ep <= maxEp; ep++) {
            videos.push({ id: `sflix:series:${subjectId}:${detailPath}:${seasonNum}:${ep}`, title: `Episode ${ep}`, season: seasonNum, episode: ep });
          }
        }
      });
    }
  }

  if (htmlRes && (!title || !videos.length || !dubs.length)) {
    const $ = cheerio.load(htmlRes.html);
    const arr = parseNuxtArray(htmlRes.html);
    if (!title) title = $("h1.content-title, h2.title").first().text().trim();
    if (!poster) {
      poster =
        normalizePoster($("div.info-image img").first().attr("data-src") || $("div.info-image img").first().attr("src"), htmlRes.domain) ||
        normalizePoster($("meta[property='og:image']").attr("content"), htmlRes.domain);
    }
    if (!description) description = $("p.content-desc").first().text().trim() || $("meta[property='og:description']").attr("content") || "";

    if (arr) {
      let rootObj = null;
      for (const obj of arr) {
        if (obj && typeof obj === "object" && !Array.isArray(obj) && "subject" in obj && "resource" in obj) {
          rootObj = obj;
          break;
        }
      }
      const subj = rootObj && typeof rootObj.subject === "number" ? resolveNuxtVal(arr, rootObj.subject) : null;
      if (subj && typeof subj === "object") {
        if (typeof subj.subjectId === "number" && (!subjectId || subjectId === "0")) subjectId = String(resolveNuxtVal(arr, subj.subjectId) || subjectId);
        if (typeof subj.subjectType === "number") subjectType = Number(resolveNuxtVal(arr, subj.subjectType) || subjectType);
        if (!title && typeof subj.title === "number") {
          const t = resolveNuxtVal(arr, subj.title);
          if (typeof t === "string" && t.trim() && !t.includes("{movietitle}")) title = t.trim();
        }
        if (!description && typeof subj.description === "number") {
          const d = resolveNuxtVal(arr, subj.description);
          if (typeof d === "string" && d.trim()) description = d.trim();
        }
        if (!genres.length && typeof subj.genre === "number") {
          const g = resolveNuxtVal(arr, subj.genre);
          if (typeof g === "string" && g.trim()) genres = g.split(",").map((s) => s.trim()).filter(Boolean);
        }
        if (!year && typeof subj.releaseDate === "number") {
          const y = parseInt(String(resolveNuxtVal(arr, subj.releaseDate) || "").slice(0, 4), 10);
          if (!Number.isNaN(y) && y > 1900) year = y;
        }
        if (!poster && typeof subj.cover === "number") {
          const cov = resolveNuxtVal(arr, subj.cover);
          if (cov && typeof cov === "object") poster = normalizePoster(resolveNuxtVal(arr, cov.url), htmlRes.domain) || poster;
        }
        if (!dubs.length && typeof subj.dubs === "number") {
          const dubIndices = resolveNuxtVal(arr, subj.dubs);
          if (Array.isArray(dubIndices)) {
            dubIndices.forEach((dIdx, idx) => {
              const dObj = resolveNuxtVal(arr, dIdx);
              if (!dObj || typeof dObj !== "object") return;
              const dId = typeof dObj.subjectId === "number" ? String(resolveNuxtVal(arr, dObj.subjectId) || "") : "";
              const dLan = typeof dObj.lanName === "number" ? String(resolveNuxtVal(arr, dObj.lanName) || `Server ${idx + 1}`) : `Server ${idx + 1}`;
              const dPath = typeof dObj.detailPath === "number" ? String(resolveNuxtVal(arr, dObj.detailPath) || detailPath) : detailPath;
              if (dId) dubs.push({ name: dLan, id: dId, path: dPath });
            });
          }
        }
      }

      if (!videos.length) {
        const resObj = rootObj && typeof rootObj.resource === "number" ? resolveNuxtVal(arr, rootObj.resource) : null;
        const seasonsArr = resObj && typeof resObj.seasons === "number" ? resolveNuxtVal(arr, resObj.seasons) : null;
        if (Array.isArray(seasonsArr)) {
          seasonsArr.forEach((sIdx, sPos) => {
            const seObj = resolveNuxtVal(arr, sIdx);
            if (!seObj || typeof seObj !== "object") return;
            const seasonNum = Math.max(1, Number(typeof seObj.se === "number" ? resolveNuxtVal(arr, seObj.se) : sPos + 1) || 1);
            const maxEp = Math.max(1, Number(typeof seObj.maxEp === "number" ? resolveNuxtVal(arr, seObj.maxEp) : 1) || 1);
            if (subjectType === 2 || maxEp > 1 || seasonsArr.length > 1) {
              for (let ep = 1; ep <= maxEp; ep++) {
                videos.push({ id: `sflix:series:${subjectId}:${detailPath}:${seasonNum}:${ep}`, title: `Episode ${ep}`, season: seasonNum, episode: ep });
              }
            }
          });
        }
      }
    }
  }

  if (!title) return null;

  const isSeries = subjectType === 2 || videos.length > 0;
  const dubParam = encodeURIComponent(Buffer.from(JSON.stringify(dubs)).toString("base64"));

  return {
    id: rawId,
    type: isSeries ? "series" : "movie",
    name: title,
    poster,
    background: poster,
    description,
    year,
    releaseInfo: year ? String(year) : undefined,
    genres,
    videos: isSeries
      ? (videos.length
          ? videos.map((v) => ({ ...v, id: `${v.id}:${dubParam}` }))
          : [{ id: `sflix:series:${subjectId}:${detailPath}:1:1:${dubParam}`, title: "Episode 1", season: 1, episode: 1 }])
      : undefined,
    _movieStreamId: !isSeries ? `sflix:movie:${subjectId}:${detailPath}:0:0:${dubParam}` : undefined
  };
}

async function resolvePlayForServers(servers, season, episode, matchMeta = {}) {
  const streams = [];
  const seenUrls = new Set();

  await Promise.all(
    servers.slice(0, 5).map(async (srv) => {
      try {
        let sid = srv.id;
        if (!sid || sid === "0") {
          const det = await apiFetchDetail(srv.path);
          sid = det?.subject?.subjectId ? String(det.subject.subjectId) : "";
        }
        if (!sid) return;

        const playPath =
          `/wefeed-h5api-bff/subject/play?subjectId=${sid}` +
          `&se=${season}&ep=${episode}&detailPath=${encodeURIComponent(srv.path)}` +
          `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;
        const referer = `${PLAYER_URL}/spa/videoPlayPage/movies/${srv.path}?id=${sid}&type=/movie/detail&lang=en`;

        const dataNode = await Promise.any(
          API_DOMAINS.map(async (domain) => {
            const { data: json } = await axios.get(`${domain}${playPath}`, {
              headers: getApiHeaders(referer, PLAYER_URL),
              timeout: 3800
            });
            const d = json?.data;
            if (d && (Array.isArray(d.dash) && d.dash.length || Array.isArray(d.hls) && d.hls.length || Array.isArray(d.streams) && d.streams.length)) {
              return d;
            }
            throw new Error("No streams in node");
          })
        );

        for (const b of [
          { arr: dataNode.dash, kind: "DASH" },
          { arr: dataNode.hls, kind: "HLS" },
          { arr: dataNode.streams, kind: "MP4" }
        ]) {
          if (!Array.isArray(b.arr)) continue;
          for (const item of b.arr) {
            const url = item?.url;
            if (!url || typeof url !== "string" || !url.startsWith("http")) continue;
            if (seenUrls.has(url)) continue;
            seenUrls.add(url);

            const resList = String(item.resolutions || "")
              .split(",")
              .map((n) => parseInt(n.trim(), 10))
              .filter((n) => !Number.isNaN(n));
            const maxRes = resList.length ? Math.max(...resList) : 720;
            const quality = b.kind === "DASH" && resList.length > 1 ? "1080p/720p Auto" : normalizeQuality(`${maxRes}p`);
            const langTag = shortLangTag(srv.label);

            const headers = { Origin: PLAYER_URL, Referer: `${PLAYER_URL}/`, "User-Agent": WEB_USER_AGENT, Accept: "*/*" };
            if (item.signCookie) {
              headers[item.signHeaderKey || "X-MB-Token"] = item.signCookie;
              headers.Cookie = item.signCookie;
            }

            streams.push({
              provider: "Sflix",
              server: `🎞️ Sflix • ${langTag || srv.label} [${b.kind}]`,
              quality,
              lang: srv.label,
              info: `${srv.label} • ${b.kind} • ${quality}`,
              url,
              headers,
              ...(matchMeta.matchedTitle ? { matchedTitle: matchMeta.matchedTitle, matchScore: matchMeta.matchScore } : {})
            });
          }
        }
      } catch {}
    })
  );

  return streams;
}

async function resolveFromSflixId(sflixStreamId, matchMeta = {}) {
  const parts = String(sflixStreamId).split(":");
  if (parts[0] !== "sflix") return [];

  const defaultId = parts[2] || "";
  const defaultPath = parts[3] || "";
  const season = Number(parts[4]) || 0;
  const episode = Number(parts[5]) || 0;
  let dubs = [];

  const rawDub = parts.slice(6).join(":");
  if (rawDub) {
    try {
      const dec = rawDub.includes("%") ? decodeURIComponent(rawDub) : rawDub;
      dubs = JSON.parse(Buffer.from(dec, "base64").toString("utf8"));
    } catch {
      dubs = [];
    }
  }

  // If no dubs were embedded in the ID, grab them from the JSON API
  if (!dubs.length && defaultPath) {
    const det = await apiFetchDetail(defaultPath);
    if (Array.isArray(det?.subject?.dubs)) {
      dubs = det.subject.dubs.map((d) => ({ name: d.lanName || "Dub", id: String(d.subjectId || ""), path: String(d.detailPath || defaultPath) }));
    }
  }

  const servers = [];
  if (defaultId && defaultId !== "0") servers.push({ label: "Original", id: defaultId, path: defaultPath });
  if (Array.isArray(dubs)) {
    for (const d of dubs) {
      if (d?.id && !servers.some((s) => s.id === d.id)) {
        servers.push({ label: d.name || "Dub", id: d.id, path: d.path || defaultPath });
      } else if (d?.id === defaultId && servers[0]?.label === "Original" && d.name) {
        servers[0].label = d.name;
      }
    }
  }
  if (!servers.length && defaultPath) {
    servers.push({ label: "Original", id: defaultId || "0", path: defaultPath });
  }

  return resolvePlayForServers(servers, season, episode, matchMeta);
}

async function searchAndResolve({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  const queries = buildSearchQueries(title, altTitles).slice(0, 2);
  let picked = null;

  for (const q of queries) {
    const hits = await fetchCategoryMetas("featured", { search: q, type });
    const typedHits = hits.filter((x) => !type || x.type === type);
    picked = pickBestMatch(typedHits.length ? typedHits : hits, title, (x) => x.name, { year, type, season, altTitles }, 46);
    if (picked) break;
  }
  if (!picked) return [];

  const parts = String(picked.item.id || "").split(":");
  const sid = parts[2] || "0";
  const dp = parts[3] || "";
  if (!dp) return [];

  let dubs = Array.isArray(picked.item.dubs) ? picked.item.dubs : [];
  if (!dubs.length) {
    const det = await apiFetchDetail(dp);
    if (Array.isArray(det?.subject?.dubs)) {
      dubs = det.subject.dubs;
    }
  }

  const servers = [];
  if (sid && sid !== "0") servers.push({ label: "Original", id: sid, path: dp });
  for (const d of dubs) {
    const dId = String(d?.subjectId || d?.id || "");
    const dPath = String(d?.detailPath || d?.path || dp);
    const dName = String(d?.lanName || d?.name || "Dub");
    if (dId && !servers.some((s) => s.id === dId)) {
      servers.push({ label: dName, id: dId, path: dPath });
    } else if (dId === sid && servers[0]?.label === "Original" && dName) {
      servers[0].label = dName;
    }
  }
  if (!servers.length) servers.push({ label: "Original", id: sid, path: dp });

  const se = type === "series" ? Math.max(1, Number(season) || 1) : 0;
  const ep = type === "series" ? Math.max(1, Number(episode) || 1) : 0;
  return resolvePlayForServers(servers, se, ep, { matchedTitle: picked.matchedTitle, matchScore: picked.score });
}

module.exports = {
  SFLIX_CATEGORIES,
  fetchCategoryMetas,
  getSflixMeta,
  resolveFromSflixId,
  searchAndResolve
};
