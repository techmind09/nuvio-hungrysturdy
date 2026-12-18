const axios = require("axios");
const crypto = require("crypto");
const { pickBestMatch, shortLangTag } = require("./titleMatcher");

const API_BASE = "https://api.mxplayer.in/v1/web";
const CDN_BASE = "https://d3sgzbosmwirao.cloudfront.net/";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Content-Type": "application/json",
  Referer: "https://www.mxplayer.in/",
  Origin: "https://www.mxplayer.in"
};

function normCdn(u) {
  if (!u) return "";
  return u.startsWith("http") ? u : `${CDN_BASE}${u.replace(/^\/+/, "")}`;
}

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  const userId = crypto.randomUUID();
  const params = `device-density=2&platform=com.mxplay.desktop&content-languages=hi,en,ta,te,ml,kn&kids-mode-enabled=false&userid=${userId}`;
  const wantedType = type === "series" ? "tvshow" : "movie";

  try {
    const { data: searchObj } = await axios.post(`${API_BASE}/search/resultv2?query=${encodeURIComponent(title)}&${params}`, "{}", {
      timeout: 3800,
      headers: HEADERS
    });

    const items = [];
    for (const sec of searchObj?.sections || []) {
      for (const it of sec?.items || []) {
        if (it?.type === wantedType && it?.id && it?.title) {
          items.push({ id: it.id, title: it.title, type: type === "series" ? "series" : "movie" });
        }
      }
    }

    const picked = pickBestMatch(items, title, (x) => x.title, { year, type, season, altTitles }, 50);
    if (!picked) return [];

    let targetId = picked.item.id;
    let detailType = "movie";

    if (type === "series") {
      const { data: showObj } = await axios.get(`${API_BASE}/detail/video?type=tvshow&id=${targetId}&${params}`, { timeout: 3500, headers: HEADERS });
      const tabs = Array.isArray(showObj?.tabs) ? showObj.tabs : [];
      const tab = tabs.find((t) => Number(t.sequence) === Number(season) || String(t.title || "").toLowerCase().includes(`season ${season}`)) || tabs[0];
      if (!tab?.api) return [];

      let next = null;
      let epId = null;
      for (let page = 0; page < 4; page++) {
        let fullApi = tab.api.startsWith("http") ? tab.api : `${API_BASE}/${tab.api.replace(/^\/+/, "")}`;
        const sep = fullApi.includes("?") ? "&" : "?";
        const pageUrl = next ? `${fullApi}${sep}next=${encodeURIComponent(next)}&${params}` : `${fullApi}${sep}${params}`;
        const { data: pageObj } = await axios.get(pageUrl, { timeout: 3500, headers: HEADERS });
        const hit = (pageObj?.items || []).find((it) => Number(it.sequence) === Number(episode));
        if (hit?.id) {
          epId = hit.id;
          break;
        }
        next = pageObj?.next || null;
        if (!next) break;
      }
      if (!epId) return [];
      targetId = epId;
      detailType = "episode";
    }

    const { data: detailObj } = await axios.get(`${API_BASE}/detail/video?type=${detailType}&id=${targetId}&${params}`, { timeout: 3500, headers: HEADERS });
    const streamObj = detailObj?.stream;
    if (!streamObj || streamObj.drmProtect) return [];

    const firstLang = detailObj?.languages?.[0] || "HI";
    const urls = [];
    const seen = new Set();
    const pushHls = (tier, raw) => {
      const u = normCdn(raw);
      if (u && !seen.has(u)) {
        seen.add(u);
        urls.push({ tier, url: u });
      }
    };

    for (const k of ["high", "base", "main"]) pushHls(k.toUpperCase(), streamObj.hls?.[k]);
    pushHls("3RD", streamObj.thirdParty?.hlsUrl);
    for (const k of ["high", "base", "main"]) pushHls(`MX-${k.toUpperCase()}`, streamObj.mxplay?.hls?.[k]);

    return urls.map(({ tier, url }) => ({
      provider: "MXPlayer",
      server: `▶️ MX Player • ${shortLangTag(firstLang) || "HI"}`,
      quality: tier.includes("HIGH") ? "1080p" : "720p",
      lang: firstLang,
      info: `${firstLang} • ${tier} • HLS`,
      url,
      headers: { Referer: "https://www.mxplayer.in/", "User-Agent": HEADERS["User-Agent"] },
      matchScore: picked.score,
      matchedTitle: picked.matchedTitle
    }));
  } catch {
    return [];
  }
}

module.exports = { getStreams };
