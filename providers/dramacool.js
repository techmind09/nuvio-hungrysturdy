const axios = require("axios");
const cheerio = require("cheerio");
const crypto = require("crypto");
const { resolveExtractorUrls, toAbsolute } = require("./extractors");
const { pickBestMatch } = require("./titleMatcher");

const BASES = ["https://asianc.id", "https://asianctv.do"];
const VIDBASIC_ORIGIN = "https://vidbasic.top";
const VIDBASIC_KEY = Buffer.from("94588293375053432799222445521289", "utf8");
const VIDBASIC_IV = Buffer.from("5259228356829423", "utf8");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

function decryptVidBasic(cipherB64) {
  try {
    const decipher = crypto.createDecipheriv("aes-256-cbc", VIDBASIC_KEY, VIDBASIC_IV);
    decipher.setAutoPadding(true);
    return Buffer.concat([decipher.update(Buffer.from(String(cipherB64).trim(), "base64")), decipher.final()]).toString("utf8").trim();
  } catch {
    return "";
  }
}

async function getStreams({ type, title, altTitles = [], year, season = 1, episode = 1 }) {
  if (!title) return [];
  let detailHtml = "";
  let detailUrl = "";
  let activeBase = BASES[0];
  let matchedInfo = null;

  for (const base of BASES) {
    try {
      const { data } = await axios.get(`${base}/search?type=drama&keyword=${encodeURIComponent(title)}`, {
        timeout: 3500,
        headers: { "User-Agent": UA, Referer: `${base}/` }
      });
      const $ = cheerio.load(String(data || ""));
      const cands = [];
      $("li a[href*='/drama-detail/']").each((_, el) => {
        const href = $(el).attr("href") || "";
        const name = $(el).attr("title") || $(el).parent().find("h3").first().text().trim();
        if (href && name) cands.push({ href, title: name });
      });
      const picked = pickBestMatch(cands, title, (c) => c.title, { year, type, season, altTitles }, 52);
      if (picked) {
        activeBase = base;
        detailUrl = toAbsolute(picked.item.href, base);
        matchedInfo = picked;
        const dRes = await axios.get(detailUrl, { timeout: 3500, headers: { "User-Agent": UA, Referer: `${base}/` } });
        detailHtml = String(dRes.data || "");
        break;
      }
    } catch {}
  }

  if (!detailHtml || !matchedInfo) return [];
  const $d = cheerio.load(detailHtml);
  const epLinks = [];
  $d("ul.all-episode li a[href], .list-episode-item-2 li a[href]").each((_, el) => {
    const href = toAbsolute($d(el).attr("href") || "", activeBase);
    const epTitle = $d(el).find("h3").text().trim() || $d(el).text().trim();
    const epNum = parseInt((epTitle.match(/episode\s*([0-9.]+)/i)?.[1] || "").split(".")[0], 10) || 0;
    if (href) epLinks.push({ url: href, epNum });
  });
  const ordered = epLinks.reverse();
  if (!ordered.length) return [];

  const targetEp = type === "series"
    ? ordered.find((e) => e.epNum === Number(episode)) || ordered[Number(episode) - 1]
    : ordered[0];
  if (!targetEp?.url) return [];

  try {
    const epRes = await axios.get(targetEp.url, { timeout: 3500, headers: { "User-Agent": UA, Referer: detailUrl } });
    const iframeSrc = cheerio.load(String(epRes.data || ""))("iframe[src]").first().attr("src");
    if (!iframeSrc) return [];
    const embedUrl = toAbsolute(iframeSrc, VIDBASIC_ORIGIN);
    const embRes = await axios.get(embedUrl, { timeout: 3500, headers: { "User-Agent": UA, Referer: targetEp.url } });
    const $e = cheerio.load(String(embRes.data || ""));

    const serverUrls = [];
    $e("li[data-video]").each((_, el) => {
      const v = $e(el).attr("data-video") || "";
      if (v) serverUrls.push(toAbsolute(v, VIDBASIC_ORIGIN));
    });

    const results = [];
    await Promise.all(
      serverUrls.slice(0, 4).map(async (srvUrl) => {
        try {
          if (srvUrl.includes("3rdplayer")) {
            const pRes = await axios.get(srvUrl, { timeout: 3500, headers: { "User-Agent": UA, Referer: embedUrl, Origin: VIDBASIC_ORIGIN } });
            const pHtml = String(pRes.data || "");
            const cryptoVal = pHtml.match(/data-name=['"]crypto['"][^>]*data-value=['"]([^'"]+)['"]/i)?.[1]
              || pHtml.match(/data-value=['"]([^'"]+)['"][^>]*data-name=['"]crypto['"]/i)?.[1];
            const streamUrl = cryptoVal ? decryptVidBasic(cryptoVal) : "";
            if (streamUrl && streamUrl.startsWith("http")) {
              results.push({
                provider: "Madurai",
                server: "🇰🇷 Dramacool • 1080p",
                quality: "1080p",
                lang: "KO/Sub",
                info: "Dramacool VidBasic HLS",
                url: streamUrl,
                headers: { Referer: `${VIDBASIC_ORIGIN}/`, Origin: VIDBASIC_ORIGIN, "User-Agent": UA },
                matchScore: matchedInfo.score,
                matchedTitle: matchedInfo.matchedTitle
              });
            }
          } else {
            const resolved = await resolveExtractorUrls(srvUrl, embedUrl);
            for (const r of resolved) {
              results.push({
                provider: "Madurai",
                server: `🇰🇷 Dramacool • ${r.server}`,
                quality: r.quality || "720p",
                lang: "KO/Sub",
                info: "Dramacool Mirror",
                url: r.url,
                headers: r.headers,
                matchScore: matchedInfo.score,
                matchedTitle: matchedInfo.matchedTitle
              });
            }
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
