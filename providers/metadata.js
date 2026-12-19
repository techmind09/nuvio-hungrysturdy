const axios = require("axios");
const cheerio = require("cheerio");
const request = axios.create({ timeout: 7000, headers: {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
} });

async function resolveMetadata(type, id) {
  const kind = type === "series" ? "tv" : "movie";
  if (/^tt\d+$/.test(id)) {
    const { data } = await request.get("https://v3-cinemeta.strem.io/meta/" + (kind === "tv" ? "series" : "movie") + "/" + id + ".json");
    const m = data && data.meta;
    return m ? { title: m.name, year: String(m.releaseInfo || "").slice(0, 4), meta: m } : null;
  }
  if (!/^\d+$/.test(id)) return null;
  const token = process.env.TMDB_API_TOKEN || process.env.TMDB_READ_ACCESS_TOKEN;
  const key = process.env.TMDB_API_KEY;
  if (token || key) {
    const { data } = await request.get("https://api.themoviedb.org/3/" + kind + "/" + id, {
      params: key ? { api_key: key } : {},
      headers: token ? { Authorization: "Bearer " + token } : {}
    });
    return { title: data.title || data.name, year: String(data.release_date || data.first_air_date || "").slice(0, 4), data };
  }
  const { data } = await request.get("https://www.themoviedb.org/" + kind + "/" + id);
  const $ = cheerio.load(data);
  const title = $("h2 a[href*='language/'], h2 a[href*='/movie/'], h2 a[href*='/tv/']").first().text().trim()
    || $("meta[property='og:title']").attr("content")
    || $("title").text().replace(/\s*[—–-]\s*The Movie Database.*$/i, "").trim();
  const year = (title.match(/\((\d{4})\)/) || [])[1] || "";
  return title ? { title: title.replace(/\s*\(\d{4}\)\s*$/, "").trim(), year } : null;
}
module.exports = { resolveMetadata };
