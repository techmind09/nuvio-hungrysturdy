const cheerio = require('cheerio');
const { getSearchVariants, scoreCandidate } = require('./matcher');

const WEB_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36';
const MAIN_URL = 'https://sflix.film';
const PLAYER_URL = 'https://mzfi.me';
const AONE_BASE = 'https://h5-api.aoneroom.com';
const WEB_DOMAINS = [
  'https://sflix.film',
  'https://h5-api.aoneroom.com',
  'https://movie-box.co',
];
const USER_COOKIES =
  'sflix_i18n_lang=en; _ga=GA1.1.622965780.1794742147; ' +
  'sflix_token=%22eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjE5NjY4NTU1NTcyNzgwNjIyNzYsImF0cCI6MywiZXh0IjoiMTc5NDc0MjE0NyIsImV4cCI6MTgwMjUxODE0NywiaWF0IjoxNzk0NzQxODQ3fQ.8aOIckQOSKyISQdl85SAJvuMlhXfWodHmcPOIvlg0pM%22; ' +
  'vrk4n8fqhwc3jzy7pbsmgt6dx5lha2u9=01a1b98c-7aec-7761-b581-b09b7730a724_2; ' +
  'dom3ic8zudi28v8lr6fgphwffqoz0j6c=01a1b98c-7aec-7761-b581-b09b7730a724';

let cachedToken = { value: '', at: 0 };

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getAoneroomToken() {
  if (cachedToken.value && Date.now() - cachedToken.at < 25 * 60 * 1000) {
    return cachedToken.value;
  }
  try {
    const res = await fetchWithTimeout(
      `${AONE_BASE}/wefeed-h5api-bff/app/get-latest-app-pkgs?app_name=moviebox`,
      { headers: { 'User-Agent': WEB_UA } },
      7000
    );
    const xUser = res.headers.get('x-user');
    if (xUser) {
      const tok = JSON.parse(xUser).token;
      if (tok) {
        cachedToken = { value: tok, at: Date.now() };
        return tok;
      }
    }
  } catch {
    // ignore
  }
  return '';
}

async function searchAoneroom(keyword, wantType, token) {
  if (!token) return [];
  try {
    const res = await fetchWithTimeout(
      `${AONE_BASE}/wefeed-h5api-bff/subject/search`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': WEB_UA,
          Referer: `${PLAYER_URL}/`,
          'X-Client-Info': '{"timezone":"Asia/Kolkata"}',
          'x-vip-restrict': '0',
          'x-no-high-risk-restrict': '0',
        },
        body: JSON.stringify({ keyword, page: 1, perPage: 15, subjectType: wantType }),
      },
      8000
    );
    if (!res.ok) return [];
    const root = await res.json();
    const data = (root && root.data && (root.data.data || root.data)) || {};
    const items = Array.isArray(data.items) ? data.items : [];
    return items
      .map((it) => ({
        title: String(it.title || it.name || '').trim(),
        detailPath: String(it.detailPath || '').trim(),
        subjectId: String(it.subjectId || it.id || '').trim(),
        subjectType: Number(it.subjectType || wantType),
        year: String(it.releaseDate || '').slice(0, 4),
        lanName: String(it.lanName || '').trim(),
      }))
      .filter((x) => x.title && x.subjectId);
  } catch {
    return [];
  }
}

async function searchSflixHtml(keyword) {
  try {
    const res = await fetchWithTimeout(
      `${MAIN_URL}/search-result?keyword=${encodeURIComponent(keyword)}`,
      {
        headers: {
          Referer: `${MAIN_URL}/`,
          'User-Agent': WEB_UA,
          Cookie: USER_COOKIES,
        },
      },
      9000
    );
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const out = [];
    const nuxtRaw = $('script#__NUXT_DATA__').first().html();
    if (nuxtRaw) {
      try {
        const arr = JSON.parse(nuxtRaw);
        if (Array.isArray(arr)) {
          for (const obj of arr) {
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
            if (typeof obj.title !== 'number' || typeof obj.detailPath !== 'number') continue;
            const title = String(arr[obj.title] || '').trim();
            const detailPath = String(arr[obj.detailPath] || '').trim();
            const subjectId =
              typeof obj.subjectId === 'number' ? String(arr[obj.subjectId] || '') : '';
            const subjectType =
              typeof obj.subjectType === 'number' ? Number(arr[obj.subjectType]) : 1;
            const year =
              typeof obj.releaseDate === 'number'
                ? String(arr[obj.releaseDate] || '').slice(0, 4)
                : '';
            const lanName =
              typeof obj.lanName === 'number' ? String(arr[obj.lanName] || '') : '';
            if (title && detailPath && !title.includes('{movietitle}')) {
              out.push({ title, detailPath, subjectId, subjectType, year, lanName });
            }
          }
        }
      } catch {
        // ignore
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function getStreamsForTitle({ type, title, year, season = null, episode = null }) {
  if (!title) return [];
  const wantType = type === 'series' ? 2 : 1;
  const variants = getSearchVariants(title);
  const primaryQuery = variants[0] || title;

  const token = await getAoneroomToken();

  // Parallel: Aoneroom API (primary + Hindi dub) + Sflix HTML
  const searchJobs = [
    searchAoneroom(primaryQuery, wantType, token),
    searchAoneroom(`${primaryQuery} Hindi`, wantType, token),
    searchSflixHtml(primaryQuery),
  ];
  if (variants[1]) searchJobs.push(searchAoneroom(variants[1], wantType, token));

  const rawLists = await Promise.all(searchJobs);
  const dedupMap = new Map();
  for (const list of rawLists) {
    for (const item of list) {
      const k = item.subjectId || item.detailPath;
      if (k && !dedupMap.has(k)) dedupMap.set(k, item);
    }
  }
  const subjects = [...dedupMap.values()];
  if (!subjects.length) return [];

  const scored = subjects
    .map((s) => {
      const rawForScore = s.year ? `${s.title} (${s.year})` : s.title;
      const sc = scoreCandidate(rawForScore, title, {
        targetYear: year,
        targetType: type,
        candIsSeries: s.subjectType === 2,
      });
      const dubBonus = /hindi|dub|dual/i.test(`${s.title} ${s.lanName}`) ? 12 : 0;
      return { s, score: sc > 0 ? sc + dubBonus : 0 };
    })
    .filter((x) => x.score >= 60)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (!scored.length) return [];

  const isSeries = type === 'series';
  const se = isSeries ? Math.max(1, Number(season || 1)) : 0;
  const ep = isSeries ? Math.max(1, Number(episode || 1)) : 0;

  const seenUrls = new Set();
  const streams = [];

  await Promise.all(
    scored.map(async ({ s: subj }) => {
      const sid = subj.subjectId;
      if (!sid) return;
      const detailPath =
        subj.detailPath ||
        primaryQuery
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');

      const langTag =
        subj.lanName ||
        (/hindi/i.test(subj.title) ? 'Hindi' : /tamil/i.test(subj.title) ? 'Tamil' : 'Original');

      const baseQuery =
        `subjectId=${encodeURIComponent(sid)}&se=${se}&ep=${ep}` +
        `&detailPath=${encodeURIComponent(detailPath)}` +
        `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;

      const detailType = isSeries ? '/tv/detail' : '/movie/detail';
      const reqHeaders = {
        'User-Agent': WEB_UA,
        Referer: `${PLAYER_URL}/spa/videoPlayPage/movies/${detailPath}?id=${sid}&type=${detailType}&lang=en`,
        Origin: PLAYER_URL,
        Accept: 'application/json',
        Cookie: USER_COOKIES,
        'x-client-info': '{"timezone":"Asia/Calcutta"}',
        'x-request-lang': 'en',
        'x-vip-restrict': '0',
        'x-no-high-risk-restrict': '0',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      const collect = (arr, kind) => {
        if (!Array.isArray(arr)) return false;
        let hit = false;
        for (const item of arr) {
          if (!item || item.vipLocked) continue;
          const streamUrl = typeof item.url === 'string' ? item.url.trim() : '';
          if (!streamUrl.startsWith('http') || seenUrls.has(streamUrl)) continue;
          seenUrls.add(streamUrl);
          hit = true;

          const signCookie = typeof item.signCookie === 'string' ? item.signCookie.trim() : '';
          const signHeaderKey =
            typeof item.signHeaderKey === 'string' && item.signHeaderKey.trim()
              ? item.signHeaderKey.trim()
              : 'X-MB-Token';
          const resStr = String(item.resolutions || '');
          const maxRes =
            resStr
              .split(',')
              .map((n) => parseInt(n.trim(), 10))
              .filter((n) => Number.isFinite(n) && n > 0)
              .sort((a, b) => b - a)[0] ||
            Number(item.resolution) ||
            720;

          const playHeaders = {
            Origin: PLAYER_URL,
            Referer: `${PLAYER_URL}/`,
            'User-Agent': WEB_UA,
            Accept: '*/*',
          };
          if (signCookie) {
            playHeaders[signHeaderKey] = signCookie;
            playHeaders.Cookie = signCookie;
          }

          const isAdaptive =
            kind === 'DASH' ||
            kind === 'HLS' ||
            streamUrl.includes('.mpd') ||
            streamUrl.includes('.m3u8');

          streams.push({
            name: `Sflix\n${maxRes}p`,
            title: `Sflix • ${langTag} [${kind} ${maxRes}p]\n${subj.title}`,
            url: streamUrl,
            behaviorHints: {
              notWebReady: isAdaptive,
              proxyHeaders: { request: playHeaders },
            },
          });
        }
        return hit;
      };

      for (const domain of WEB_DOMAINS) {
        try {
          const r = await fetchWithTimeout(
            `${domain}/wefeed-h5api-bff/subject/play?${baseQuery}`,
            { headers: reqHeaders },
            8000
          );
          if (r.ok) {
            const j = await r.json();
            const d = j && j.data && (j.data.data || j.data);
            if (d) {
              const a = collect(d.hls, 'HLS');
              const b = collect(d.dash, 'DASH');
              const c = collect(d.streams, 'MP4');
              if (a || b || c) return;
            }
          }

          const dl = await fetchWithTimeout(
            `${domain}/wefeed-h5api-bff/subject/download?${baseQuery}`,
            { headers: reqHeaders },
            8000
          );
          if (dl.ok) {
            const j2 = await dl.json();
            const d2 = j2 && j2.data && (j2.data.data || j2.data);
            if (d2 && collect(d2.downloads, 'DL')) return;
          }
        } catch {
          // next domain
        }
      }
    })
  );

  return streams;
}

module.exports = {
  name: 'Sflix',
  getStreamsForTitle,
};

