const axios = require("axios");
const { pickBestMatch, normalizeQuality, shortLangTag } = require("./titleMatcher");

const BASE = "https://h5-api.aoneroom.com/wefeed-h5api-bff";
const HEADERS = {
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://movie-box.co/",
  Origin: "https://movie-box.co",
  "X-Client-Info": '{"timezone":"Asia/Kolkata"}',
  "X-Request-Lang": "en",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
};

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  const wantType = type === "series" ? 2 : 1;

  try {
    let sRes = await axios.post(`${BASE}/subject/search`, { keyword: title, page: 1, perPage: 24, subjectType: wantType }, { timeout: 3800, headers: HEADERS }).catch(() => null);
    let items = sRes?.data?.data?.items || sRes?.data?.data?.subjectList || [];
    if (!items.length) {
      sRes = await axios.post(`${BASE}/subject/search`, { keyword: title, page: 1, perPage: 24 }, { timeout: 3800, headers: HEADERS }).catch(() => null);
      items = sRes?.data?.data?.items || sRes?.data?.data?.subjectList || [];
    }
    if (!items.length) return [];

    const mapped = items.map((x) => ({
      ...x,
      type: Number(x.subjectType) === 2 ? "series" : "movie",
      year: Number(String(x.releaseDate || "").slice(0, 4)) || 0
    }));

    const picked = pickBestMatch(mapped, title, (x) => x.title || "", { year, type, season, altTitles }, 45);
    if (!picked?.item?.detailPath) return [];

    const detailRes = await axios.get(`${BASE}/detail?detailPath=${encodeURIComponent(picked.item.detailPath)}`, { timeout: 3500, headers: HEADERS }).catch(() => null);
    const subject = detailRes?.data?.data?.subject || picked.item;
    const primarySid = subject.subjectId;
    const finalDp = subject.detailPath || picked.item.detailPath;
    if (!primarySid || !finalDp) return [];

    const targets = [];
    const primaryDub = (subject.dubs || []).find((d) => d.detailPath === finalDp);
    targets.push({ sid: primarySid, dp: finalDp, lang: primaryDub?.lanName || "EN" });
    for (const d of subject.dubs || []) {
      if (d?.detailPath && d.detailPath !== finalDp) {
        targets.push({ sid: d.subjectId || "", dp: d.detailPath, lang: d.lanName || "MULTI" });
      }
    }

    targets.sort((a, b) => (b.lang.toLowerCase().includes("hindi") ? 1 : 0) - (a.lang.toLowerCase().includes("hindi") ? 1 : 0));

    const se = type === "series" ? Number(season) || 1 : 0;
    const ep = type === "series" ? Number(episode) || 1 : 0;
    const results = [];
    const seen = new Set();

    await Promise.all(
      targets.slice(0, 4).map(async (t) => {
        try {
          let sid = t.sid;
          if (!sid) {
            const dr = await axios.get(`${BASE}/detail?detailPath=${encodeURIComponent(t.dp)}`, { timeout: 3000, headers: HEADERS });
            sid = dr?.data?.data?.subject?.subjectId;
          }
          if (!sid) return;
          const playUrl = `${BASE}/subject/play?subjectId=${encodeURIComponent(sid)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(t.dp)}`;
          const { data: playData } = await axios.get(playUrl, {
            timeout: 3500,
            headers: { ...HEADERS, Referer: `https://movie-box.co/movies/${t.dp}` }
          });
          const p = playData?.data;
          if (!p) return;

          for (const s of [...(p.streams || []), ...(p.hls || [])]) {
            if (s?.vipLocked || !s?.url || !/^https?:\/\//i.test(s.url) || seen.has(s.url)) continue;
            seen.add(s.url);
            const q = normalizeQuality(String(s.resolutions || "720p"));
            const isHls = String(s.format || "").toUpperCase() === "HLS" || s.url.includes(".m3u8");
            results.push({
              provider: "RKMovies",
              server: `📦 RKMovies • ${shortLangTag(t.lang) || t.lang}`,
              quality: q,
              lang: t.lang,
              info: `${t.lang} • ${isHls ? "HLS" : "MP4"}`,
              url: s.url,
              headers: { Referer: "https://movie-box.co/", "User-Agent": HEADERS["User-Agent"] },
              matchScore: picked.score,
              matchedTitle: picked.matchedTitle
            });
          }
        } catch {}
      })
    );

    return results;
  } catch {
    return [];
  }
}

module.exports = { getStreams };
