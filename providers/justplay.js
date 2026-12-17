const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrl } = require("./extractors");
const { MOVIEFOX_SERVERS } = require("./moviefoxServers");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36";
const PROVIDERS = [
  ["VegaMovies", "https://vegamovies.lease", "json"],
  ["4KHDHub", "https://4khdhub.one", "html"],
  ["HDHub4u", "https://new17.hdhub4u.cl", "html"],
  ["UHDMovies", "https://uhdmovies.tokyo", "html"],
  ["Prmovies", "https://prmovies.press", "html"],
  ["DramaVerse", "https://mydverse.com", "html"],
  ["HindiDrama", "https://hindidrama.net", "html"],
  ["KatDrama", "https://katdrama.org", "html"],
  ["TheMoviesFlix", "https://one.1moviesflix.lol", "html"],
  ["Multimovies", "https://m1.multimovies.bar", "html"],
  ["Movies4u", "https://new6.movies4u.garden", "html"],
  ["MoviesDrive", "https://new3.moviesdrive.cyou", "json"],
  ["BollyFlix", "https://bollyflix3.asia", "html"],
  ["KDramaSmaza", "https://kdramasmaza.net", "html"],
  ["YodesiTV", "https://yodesitv.org.in", "html"],
  ["AnimeWorld", "https://watchanimeworld.top", "html"],
  ["HindMoviez", "https://v3.hindmovie.im", "html"],
  ["MovieLinkBD", "https://utdyd7.movielinkbd.de", "html"]
];
// Include the additional MovieFox/CloudStream sites supplied by the user.
// De-duplicate by hostname so a site already present in the legacy list is
// queried only once.
for (const server of MOVIEFOX_SERVERS) {
  if (!PROVIDERS.some(p => p[1] === server[1])) PROVIDERS.push(server);
}
const LINK_RE = /hubcloud|gdflix|megaplay|streamtape|voe\.|pixeldrain|gofile|driveleech|vegadrive|fastdl|filebee|filepress|vcloud|gpdl|10gbps|gdshine|\.r2\.dev/i;

function normalizeTitle(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function titleMatch(candidate, title) {
  const a = normalizeTitle(candidate), b = normalizeTitle(title);
  return a === b || a.includes(b) || b.includes(a) || b.split(" ").filter(Boolean).every(x => a.includes(x));
}
function absolute(href, base) {
  try { return new URL(href, base).href; } catch { return href; }
}
async function search(provider, title, year) {
  if (provider[2] === "api") return [];
  const q = encodeURIComponent(`${title} ${year || ""}`.trim());
  const url = provider[2] === "json"
    ? `${provider[1]}/search.php?q=${q}`
    : `${provider[1]}/?s=${q}`;
  try {
    const { data } = await axios.get(url, { timeout: 9000, headers: { "User-Agent": UA, Referer: provider[1] + "/" } });
    if (provider[2] === "json") {
      const hits = data?.hits || data?.results || [];
      return hits.map(x => x.document || x).map(x => ({
        title: x.post_title || x.title || "", url: absolute(x.permalink || x.url || x.link || "", provider[1])
      })).filter(x => x.url.startsWith("http") && titleMatch(x.title, title));
    }
    const $ = cheerio.load(String(data));
    return $("a[href]").map((_, el) => ({ title: $(el).text().replace(/\s+/g, " ").trim(), url: absolute($(el).attr("href") || "", provider[1]) }))
      .get().filter(x => x.url.startsWith("http") && titleMatch(x.title, title)).slice(0, 4);
  } catch { return []; }
}
async function links(provider, post) {
  try {
    const { data } = await axios.get(post.url, { timeout: 9000, headers: { "User-Agent": UA, Referer: provider[1] + "/" } });
    const $ = cheerio.load(String(data));
    return $("a[href]").map((_, el) => ({ href: absolute($(el).attr("href") || "", post.url), label: $(el).text().replace(/\s+/g, " ").trim() }))
      .get().filter(x => /^https?:\/\//i.test(x.href) && LINK_RE.test(x.href + " " + x.label)).slice(0, 10);
  } catch { return []; }
}
async function getStreams({ title, year }) {
  if (!title) return [];
  const runProvider = async (provider) => {
    const out = [];
    const posts = await search(provider, title, year);
    for (const post of posts.slice(0, 2)) {
      for (const link of await links(provider, post)) {
        const resolved = await resolveExtractorUrl(link.href, post.url);
        if (!resolved?.url) continue;
        out.push({ provider: provider[0], server: `${provider[0]} • ${resolved.server}`, quality: /2160|4k/i.test(link.label) ? "4K" : /1080/i.test(link.label) ? "1080p" : "HD", info: link.label || post.title, url: resolved.url, headers: resolved.headers });
      }
    }
    return out;
  };
  // Run all JustPlay providers concurrently so a slow site cannot prevent
  // 4KHDHub and the other servers from being queried.
  const results = await Promise.all(PROVIDERS.map(provider =>
    runProvider(provider).catch(() => [])
  ));
  return results.flat();
}
module.exports = { getStreams, PROVIDERS: PROVIDERS.map(([name, base]) => ({ name, base })) };
