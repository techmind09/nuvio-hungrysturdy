const axios = require("axios");
const cheerio = require("cheerio");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function detectHost(url = "") {
  const u = url.toLowerCase();
  if (u.includes("hubcloud")) return "HubCloud";
  if (u.includes("gdflix")) return "GDFlix";
  if (u.includes("megaplay")) return "MegaPlay";
  if (u.includes("pixeldrain.com")) return "Pixeldrain";
  if (u.includes("voe.")) return "Voe";
  if (u.includes("streamtape.")) return "StreamTape";
  if (u.includes("gofile.")) return "GoFile";
  if (u.includes("vegadrive.")) return "VegaDrive";
  if (u.includes("fastdl.")) return "FastDL";
  if (u.includes("filebee.")) return "FileBee";
  if (u.includes("filepress.")) return "FilePress";
  if (u.includes("vcloud.")) return "VCloud";
  if (u.includes("gdshine.")) return "GDShine";
  if (u.includes("greenmotors.")) return "GreenMotors";
  if (u.includes("hubcdn.")) return "HubCDN";
  if (u.includes("hubdrive.")) return "HubDrive";
  if (u.includes("hblinks.")) return "HBLinks";
  if (u.includes("4khdhub.")) return "4KHDHub";
  if (u.includes("10gbps.")) return "10Gbps";
  if (u.includes(".r2.dev") || u.includes("r2.cloudflarestorage.com")) return "Cloudflare R2";
  if (u.includes("drive.google.com") || u.includes("driveleech")) return "Drive / Driveleech";
  return "Embed / Worker";
}

async function resolveExtractorUrl(hostUrl, referer = "", depth = 0) {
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
      // Some hosts return a JavaScript redirect page before the real link.
      // Follow one redirect hop, while preventing redirect loops.
      if (depth < 2) {
        const redirect = html.match(/(?:window\.location(?:\.href)?|location\.href)\s*=\s*['"]([^'"]+)['"]/i);
        if (redirect?.[1]) {
          const nextUrl = new URL(redirect[1], hostUrl).href;
          if (nextUrl !== hostUrl) return resolveExtractorUrl(nextUrl, hostUrl, depth + 1);
        }
      }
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

    // HTML pages are not playable media. Skip them so Stremio can use a
    // different server instead of showing a playback error.
    return null;
  } catch {
    return null;
  }
}

module.exports = { detectHost, resolveExtractorUrl };
