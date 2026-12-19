const cheerio = require('cheerio');

const WEB_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36';
const MAIN_URL = 'https://sflix.film';
const PLAYER_URL = 'https://mzfi.me';
const WEB_DOMAINS = [
  'https://sflix.film',
  'https://h5-api.aoneroom.com',
  'https://movie-box.co',
  'https://123moviesfree.club',
];
const USER_COOKIES =
  'sflix_i18n_lang=en; _ga=GA1.1.622965780.1794742147; ' +
  'sflix_token=%22eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjE5NjY4NTU1NTcyNzgwNjIyNzYsImF0cCI6MywiZXh0IjoiMTc5NDc0MjE0NyIsImV4cCI6MTgwMjUxODE0NywiaWF0IjoxNzk0NzQxODQ3fQ.8aOIckQOSKyISQdl85SAJvuMlhXfWodHmcPOIvlg0pM%22; ' +
  'vrk4n8fqhwc3jzy7pbsmgt6dx5lha2u9=01a1b98c-7aec-7761-b581-b09b7730a724_2; ' +
  'dom3ic8zudi28v8lr6fgphwffqoz0j6c=01a1b98c-7aec-7761-b581-b09b7730a724';

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function pageHeaders() {
  return {
    Referer: `${MAIN_URL}/`,
    'User-Agent': WEB_UA,
    Cookie: USER_COOKIES,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  };
}

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSearchSubjects(html) {
  const $ = cheerio.load(html);
  const out = [];
  const seen = new Set();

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
          if (!title || !detailPath || title.includes('{movietitle}')) continue;
          const subjectId =
            typeof obj.subjectId === 'number' ? String(arr[obj.subjectId] || '') : '';
          const subjectType =
            typeof obj.subjectType === 'number' ? Number(arr[obj.subjectType]) : 1;
          const releaseDate =
            typeof obj.releaseDate === 'number' ? String(arr[obj.releaseDate] || '') : '';
          const key = subjectId || detailPath;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ title, detailPath, subjectId, subjectType, year: releaseDate.slice(0, 4) });
        }
      }
    } catch {
      // fallback to DOM
    }
  }

  if (!out.length) {
    $('a.video-item, a[href*="/detail/"]').each((_, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      if (!href.includes('/detail/')) return;
      const title =
        a.find('h3.text, .video-name h3, .video-name, h3').first().text().trim() ||
        (a.attr('title') || '').replace(/^go to /i, '').replace(/ detail page$/i, '').trim();
      const detailPath = href.split('/detail/')[1].split('?')[0];
      const idMatch = /[?&]id=(\d+)/.exec(href);
      const subjectId = idMatch ? idMatch[1] : '';
      const key = subjectId || detailPath;
      if (!title || !detailPath || seen.has(key)) return;
      seen.add(key);
      out.push({ title, detailPath, subjectId, subjectType: 1, year: '' });
    });
  }

  return out;
}

async function fetchDubServers(subject) {
  const servers = [];
  if (subject.subjectId) {
    servers.push({ label: 'Original', id: subject.subjectId, path: subject.detailPath });
  }

  const detailUrl = subject.subjectId
    ? `${MAIN_URL}/detail/${subject.detailPath}?id=${subject.subjectId}`
    : `${MAIN_URL}/detail/${subject.detailPath}`;

  try {
    const res = await fetchWithTimeout(detailUrl, { headers: pageHeaders() }, 10000);
    if (!res.ok) return servers;
    const html = await res.text();
    const $ = cheerio.load(html);
    const nuxtRaw = $('script#__NUXT_DATA__').first().html();
    if (!nuxtRaw) return servers;

    const arr = JSON.parse(nuxtRaw);
    const rootObj = Array.isArray(arr)
      ? arr.find((o) => o && typeof o === 'object' && !Array.isArray(o) && 'subject' in o && 'resource' in o)
      : null;
    const subjectObj =
      rootObj && typeof rootObj.subject === 'number' ? arr[rootObj.subject] : null;
    if (!subjectObj || typeof subjectObj !== 'object') return servers;

    if (!subject.subjectId && typeof subjectObj.subjectId === 'number') {
      const sid = String(arr[subjectObj.subjectId] || '');
      if (sid) servers.push({ label: 'Original', id: sid, path: subject.detailPath });
    }

    const dubsArr = typeof subjectObj.dubs === 'number' ? arr[subjectObj.dubs] : null;
    if (Array.isArray(dubsArr)) {
      for (let i = 0; i < dubsArr.length; i++) {
        const dubObj = typeof dubsArr[i] === 'number' ? arr[dubsArr[i]] : null;
        if (!dubObj || typeof dubObj !== 'object') continue;
        const dId = typeof dubObj.subjectId === 'number' ? String(arr[dubObj.subjectId] || '') : '';
        if (!dId) continue;
        const dName =
          (typeof dubObj.lanName === 'number' && String(arr[dubObj.lanName] || '')) ||
          `Dub ${i + 1}`;
        const dPath =
          (typeof dubObj.detailPath === 'number' && String(arr[dubObj.detailPath] || '')) ||
          subject.detailPath;

        const existing = servers.find((s) => s.id === dId);
        if (existing) existing.label = dName;
        else servers.push({ label: dName, id: dId, path: dPath });
      }
    }
  } catch {
    // use original subject
  }

  return servers.slice(0, 4);
}

async function getStreamsForTitle({ type, title, year, season = null, episode = null }) {
  if (!title) return [];

  let searchHtml = '';
  try {
    const res = await fetchWithTimeout(
      `${MAIN_URL}/search-result?keyword=${encodeURIComponent(title)}`,
      { headers: pageHeaders() },
      10000
    );
    if (!res.ok) return [];
    searchHtml = await res.text();
  } catch {
    return [];
  }

  const subjects = extractSearchSubjects(searchHtml);
  if (!subjects.length) return [];

  const normTarget = normalize(title);
  const wantType = type === 'series' ? 2 : 1;

  const scored = subjects
    .map((s) => {
      let score = 0;
      const normCand = normalize(s.title);
      if (normCand === normTarget) score += 100;
      else if (normCand.includes(normTarget) || normTarget.includes(normCand)) score += 60;
      if (year && s.year && s.year === String(year)) score += 30;
      if (s.subjectType === wantType) score += 20;
      return { s, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0] && scored[0].score >= 55 ? scored[0].s : null;
  if (!best) return [];

  const servers = await fetchDubServers(best);
  if (!servers.length) return [];

  const isSeries = type === 'series';
  const se = isSeries ? Math.max(1, Number(season || 1)) : 0;
  const ep = isSeries ? Math.max(1, Number(episode || 1)) : 0;

  const seenUrls = new Set();
  const streams = [];

  await Promise.all(
    servers.map(async (server) => {
      for (const domain of WEB_DOMAINS) {
        try {
          const playUrl =
            `${domain}/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(server.id)}` +
            `&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(server.path)}` +
            `&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1`;
          const detailType = isSeries ? '/tv/detail' : '/movie/detail';
          const referer = `${PLAYER_URL}/spa/videoPlayPage/movies/${server.path}?id=${server.id}&type=${detailType}&lang=en`;

          const res = await fetchWithTimeout(
            playUrl,
            {
              headers: {
                'User-Agent': WEB_UA,
                Referer: referer,
                Origin: PLAYER_URL,
                Accept: 'application/json',
                Cookie: USER_COOKIES,
                'x-client-info': '{"timezone":"Asia/Calcutta"}',
                'x-request-lang': 'en',
                'x-vip-restrict': '0',
                'x-no-high-risk-restrict': '0',
              },
            },
            9000
          );
          if (!res.ok) continue;
          const json = await res.json();
          const dataNode = json && json.data;
          if (!dataNode) continue;

          let foundOnDomain = false;

          const collect = (arr, kind) => {
            if (!Array.isArray(arr)) return;
            for (const item of arr) {
              if (!item || item.vipLocked) continue;
              const streamUrl = typeof item.url === 'string' ? item.url.trim() : '';
              if (!streamUrl.startsWith('http') || seenUrls.has(streamUrl)) continue;
              seenUrls.add(streamUrl);
              foundOnDomain = true;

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

              const reqHeaders = {
                Origin: PLAYER_URL,
                Referer: `${PLAYER_URL}/`,
                'User-Agent': WEB_UA,
                Accept: '*/*',
              };
              if (signCookie) {
                reqHeaders[signHeaderKey] = signCookie;
                reqHeaders.Cookie = signCookie;
              }

              const isAdaptive =
                kind === 'DASH' ||
                kind === 'HLS' ||
                streamUrl.includes('.mpd') ||
                streamUrl.includes('.m3u8');

              streams.push({
                name: `Sflix\n${maxRes}p`,
                title: `Sflix • ${server.label} [${kind} ${maxRes}p]\n${best.title}`,
                url: streamUrl,
                behaviorHints: {
                  notWebReady: isAdaptive,
                  proxyHeaders: { request: reqHeaders },
                },
              });
            }
          };

          collect(dataNode.hls, 'HLS');
          collect(dataNode.dash, 'DASH');
          collect(dataNode.streams, 'MP4');

          if (foundOnDomain) break;
        } catch {
          // try next mirror domain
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

