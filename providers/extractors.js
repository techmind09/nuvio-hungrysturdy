const axios = require("axios");
const cheerio = require("cheerio");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function detectHost(url = "") {
  const u = url.toLowerCase();
  if (u.includes("hubcloud")) return "HubCloud";
  if (u.includes("gdflix")) return "GDFlix";
  if (u.includes("pixeldrain.com")) return "Pixeldrain";
  if (u.includes("voe.")) return "Voe";
  if (u.includes("streamtape.")) return "StreamTape";
  if (u.includes("drive.google.com") || u.includes("driveleech")) return "Drive / Driveleech";
  return "Embed / Worker";
}

async function resolveExtractorUrl(hostUrl, referer = "") {
  if (!hostUrl || !hostUrl.startsWith("http")) return null;

  const host = detectHost(hostUrl);
  const headers = {
    "User-Agent": UA,
    ...(referer ? { Referer: referer } : {})
  };

  try {
    // Pixeldrain direct API stream endpoint
    if (host === "Pixeldrain") {
      const match = hostUrl.match(/pixeldrain\.com\/(?:u|l)\/([a-zA-Z0-9]+)/);
      if (match?.[1]) {
        return {
          server: host,
          url: `https://pixeldrain.com/api/file/${match[1]}?download`,
          headers
        };
      }
    }

    // HTML / Embed pages se direct video / m3u8 / mp4 src nikalne ka generic resolver
    const { data: html } = await axios.get(hostUrl, { headers, timeout: 6000 });
    if (typeof html === "string") {
      const directMatch = html.match(/(https?:\/\/[^\s"'<>]+\.(?:mp4|m3u8|mkv)(?:\?[^\s"'<>]*)?)/i);
      if (directMatch?.[1]) {
        return {
          server: host,
          url: directMatch[1],
          headers: {
            "User-Agent": UA,
            Referer: hostUrl
          }
        };
      }

      const $ = cheerio.load(html);
      const sourceSrc = $("video source, video").attr("src");
      if (sourceSrc && sourceSrc.startsWith("http")) {
        return {
          server: host,
          url: sourceSrc,
          headers: {
            "User-Agent": UA,
            Referer: hostUrl
          }
        };
      }
    }

    // Fallback: agar direct link nahi mila to host URL hi headers ke saath return karein
    return {
      server: host,
      url: hostUrl,
      headers
    };
  } catch {
    return {
      server: host,
      url: hostUrl,
      headers
    };
  }
}

module.exports = { detectHost, resolveExtractorUrl };
