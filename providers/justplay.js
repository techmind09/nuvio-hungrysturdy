const axios = require("axios");
const cheerio = require("cheerio");
const { resolveExtractorUrl } = require("./extractors");
const { JUSTPLAY_SERVERS } = require("./justplayServers");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36";
const PROVIDERS = JUSTPLAY_SERVERS;
const LINK_RE = /hubcloud|hubdrive|greenmotors|gdflix|megaplay|streamtape|voe\.|pixeldrain|gofile|driveleech|vegadrive|fastdl|filebee|filepress|vcloud|gpdl|10gbps|gdshine|\.r2\.dev|download|\.mp4(?:\?|$)|\.m3u8(?:\?|$)/i;
function normalizeTitle(value) { return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function titleMatch(candidate, title) { const a=normalizeTitle(candidate), b=normalizeTitle(title); return !!a && !!b && (a===b || a.includes(b) || b.includes(a) || b.split(" ").filter(Boolean).every(x=>a.includes(x))); }
function absolute(href, base) { try { return new URL(href, base).href; } catch (_) { return href; } }
async function search(provider, title, year) {
  const q=encodeURIComponent((title+" "+(year||"")).trim());
  const url=provider[2]==="json" ? provider[1]+"/search.php?q="+q : provider[1]+"/?s="+q;
  try { const r=await axios.get(url,{timeout:9000,headers:{"User-Agent":UA,Referer:provider[1]+"/"}}); if(provider[2]==="json") { const hits=r.data?.hits||r.data?.results||[]; return hits.map(x=>x.document||x).map(x=>({title:x.post_title||x.title||"",url:absolute(x.permalink||x.url||x.link||"",provider[1])})).filter(x=>x.url.startsWith("http")&&titleMatch(x.title,title)); } const $=cheerio.load(String(r.data)); return $("a[href]").map((_,el)=>({title:($(el).attr("aria-label")||$(el).find("img[alt]").first().attr("alt")||$(el).text()).replace(/\s+/g," ").trim(),url:absolute($(el).attr("href")||"",provider[1])})).get().filter(x=>x.url.startsWith("http")&&titleMatch(x.title,title)).slice(0,4); } catch (_) { return []; }
}
async function links(provider, post) { try { const r=await axios.get(post.url,{timeout:9000,headers:{"User-Agent":UA,Referer:provider[1]+"/"}}); const $=cheerio.load(String(r.data)); return $("a[href],video source,video").map((_,el)=>({href:absolute($(el).attr("href")||$(el).attr("src")||"",post.url),label:($(el).attr("aria-label")||$(el).text()||"").replace(/\s+/g," ").trim()})).get().filter(x=>/^https?:\/\//i.test(x.href)&&LINK_RE.test(x.href+" "+x.label)).slice(0,12); } catch (_) { return []; } }
async function getStreams({title,year,type}) { if(!title) return []; const run=async p=>{ const posts=(await search(p,title,year)).filter(x=>!(type==="movie"&&/series|season/i.test(x.url))&&!(type==="series"&&/-movie-|\/movies\//i.test(x.url))).slice(0,2); const batches=await Promise.all(posts.map(async post=>{ const found=await links(p,post); return Promise.all(found.slice(0,6).map(async link=>{ const resolved=await resolveExtractorUrl(link.href,post.url); return resolved?.url?{provider:p[0],server:p[0]+" • "+resolved.server,quality:/2160|4k/i.test(link.label)?"4K":/1080/i.test(link.label)?"1080p":"HD",info:link.label||post.title,url:resolved.url,headers:resolved.headers}:null;})); })); return batches.flat().filter(Boolean); }; return (await Promise.all(PROVIDERS.map(p=>run(p).catch(()=>[])))).flat(); }
module.exports={getStreams,PROVIDERS:PROVIDERS.map(([name,base])=>({name,base}))};
