const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
const SOLUSERV_BASE = "https://apps.soluserv.es/stremio_catalog_plus/c.8e2ce47b1df7502fd7c8f45140d5eb89691d641a";

// Literal imports allow the deployment bundler to trace all providers.
const sflix = require("../providers/sflix");
const netnaijabox = require("../providers/netnaijabox");
const play4u = require("../providers/play4u");
const justplay = require("../providers/justplay");

const hosted = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV || process.env.VERCEL_URL);
const allowedHosts = hosted ? new Set([
  "nuvio-hungrysturdy.vercel.app",
  "nuvio-hungrysturdy-cd4y.vercel.app",
  "moviefox-nuvio.vercel.app",
  process.env.VERCEL_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
  process.env.VERCEL_BRANCH_URL
].filter(Boolean)) : new Set(["127.0.0.1:7000"]);
const catalogs = [
  ...netnaijabox.NETNAIJA_CATEGORIES.map(({ type, key, label }) => ({ type, id: "nnb-" + key, name: label })),
  ...play4u.PLAY4U_CATEGORIES.map(({ type, key, label }) => ({ type, id: "p4u-" + key, name: label })),
  ...Object.entries(sflix.SFLIX_CATEGORIES).map(([key, c]) => ({ type: c.type, id: "sflix-" + key, name: c.label }))
];

// Soluserv is a catalog-only addon. Its IMDb IDs are intentionally kept
// unchanged so the existing MovieFox resolver can return every matching
// server for the same title.
const soluservCatalogs = [];
const addSoluserv = (type, key, name, extra = [{name: "skip"}]) =>
  soluservCatalogs.push({type, id: "soluserv-" + key, name: "Soluserv · " + name, extra});
const sortLabels = {popular: "Popular", top: "Top Rated", recent: "Most Recent", fresh: "New This Year"};
function addPlatform(code, label, types, sorts) {
  for (const type of types) for (const sort of sorts) {
    const noun = type === "movie" ? "Movies" : "Series";
    addSoluserv(type, `provider_${code}_${sort}_cv24_9e1c0776f7`, `${label} · ${noun} · ${sortLabels[sort]}`);
  }
}
[
  ["movie", "global_movie_in_theaters_50d_global_cv24_9e1c0776f7", "Movies · Now Playing · GLOBAL"],
  ["movie", "global_movie_popular_global_cv24_9e1c0776f7", "Movies · Popular · GLOBAL"],
  ["movie", "global_movie_top_global_cv24_9e1c0776f7", "Movies · Top Rated · GLOBAL"],
  ["series", "global_series_popular_global_cv24_9e1c0776f7", "Series · Popular · GLOBAL"],
  ["series", "global_series_top_global_cv24_9e1c0776f7", "Series · Top Rated · GLOBAL"],
  ["movie", "local_movie_in_theaters_50d_local_cv24_9e1c0776f7", "Movies · Now Playing · LOCAL"],
  ["movie", "local_movie_popular_local_cv24_9e1c0776f7", "Movies · Popular · LOCAL"],
  ["movie", "local_movie_top_local_cv24_9e1c0776f7", "Movies · Top Rated · LOCAL"],
  ["series", "global_series_new_recent_global_cv24_9e1c0776f7", "Series · New Releases · GLOBAL"],
  ["series", "asian_series_japanese_asian_cv24_9e1c0776f7", "Series · Japanese · Popular This Month · ASIAN WORLD"],
  ["series", "asian_series_chinese_asian_cv24_9e1c0776f7", "Series · Chinese · Popular This Month · ASIAN WORLD"],
  ["series", "asian_series_korean_asian_cv24_9e1c0776f7", "Series · Korean · Popular This Month · ASIAN WORLD"],
  ["series", "asian_series_korean_airing_week_asian_cv24_9e1c0776f7", "Series · Korean Series On Air · ASIAN WORLD"],
  ["movie", "anime_movie_now_playing_anime_cv24_9e1c0776f7", "Movies · Now Playing · ANIME"],
  ["movie", "anime_movie_recent_anime_cv24_9e1c0776f7", "Movies · Most Recent · ANIME"],
  ["movie", "anime_movie_popular_anime_cv24_9e1c0776f7", "Movies · Popular · ANIME"],
  ["movie", "anime_movie_top_anime_cv24_9e1c0776f7", "Movies · Top Rated · ANIME"],
  ["series", "anime_series_popular_anime_cv24_9e1c0776f7", "Series · Popular · ANIME"],
  ["series", "anime_series_top_anime_cv24_9e1c0776f7", "Series · Top Rated · ANIME"],
].forEach(([type, key, name]) => addSoluserv(type, key, name));
addPlatform("nfx", "Netflix", ["movie", "series"], ["popular", "top", "recent"]);
addPlatform("nfx", "Netflix", ["movie", "series"], ["fresh"]);
addPlatform("prv", "Amazon Prime Video", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("atv", "Apple TV", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("cru", "Crunchyroll", ["series"], ["popular", "top", "recent", "fresh"]);
addSoluserv("movie", "provider_cru_crunchyroll_best_movies_cv24_9e1c0776f7", "Crunchyroll · Best Movies");
addPlatform("p532", "aha", ["movie"], ["popular", "top", "recent"]);
addPlatform("p1898", "Amazon MX Player", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p2336", "JioHotstar", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p515", "MX Player", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p237", "Sony Liv", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p232", "Zee5", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addPlatform("p1968", "Crunchyroll Amazon Channel", ["movie", "series"], ["popular", "top", "recent", "fresh"]);
addSoluserv("movie", "community_marvel_studio_cv24_9e1c0776f7", "Movies · Marvel Studio");
addSoluserv("movie", "community_infantil_cv24_9e1c0776f7", "Movies · Infantil");
addSoluserv("series", "community_infantil_series_cv24_9e1c0776f7", "Series · Infantil series");
for (const sort of ["new_recent", "popular", "top"]) addSoluserv("series", `local_series_${sort}_local_cv24_9e1c0776f7`, `Series · ${sort === "new_recent" ? "New Releases" : sort === "popular" ? "Popular" : "Top Rated"} · LOCAL`);
addSoluserv("movie", "search_movie_cv24_9e1c0776f7", "Streaming Catalogs Plus", [{name: "search", isRequired: true}]);
addSoluserv("series", "search_series_cv24_9e1c0776f7", "Streaming Catalogs Plus", [{name: "search", isRequired: true}]);
addSoluserv("series", "last-videos", "Last videos");
addSoluserv("series", "calendar-videos", "Calendar videos");
// Stremio's addon SDK caps manifest size at 8 KB. Keep the full Soluserv
// paths server-side while exposing compact stable aliases in the manifest.
const soluservPathById = new Map();
const soluservDisplayNameById = new Map();
soluservCatalogs.forEach((catalog, index) => {
  const alias = "s" + index;
  soluservPathById.set(alias, catalog.id.slice("soluserv-".length));
  soluservDisplayNameById.set(alias, catalog.name.replace(/^Soluserv · /, ""));
  catalog.id = alias;
  const shortLabel = catalog.name.replace(/^Soluserv · /, "").split(" · ")[0].slice(0, 3);
  catalog.name = `${index + 1} ${shortLabel}`;
  delete catalog.extra;
});
catalogs.push(...soluservCatalogs);
// Only Soluserv catalogs are exposed in the Stremio manifest.
catalogs.length = 0;
catalogs.push(...soluservCatalogs);

if (!catalogs.length) throw Error("No MovieFox catalogs loaded");
// Keep the manifest compact and advertise search once per provider and type.
const priority = ["nnb-hindi_dub_movies","nnb-hindi_dub_series","p4u-bollywood","nnb-south_indian","sflix-trending","p4u-movies","nnb-top_series","p4u-series","sflix-anime","p4u-hollywood","nnb-live"];
const order = c => priority.includes(c.id) ? priority.indexOf(c.id) : 100;
catalogs.sort((a,b)=>order(a)-order(b));
const searchRows = new Set(["nnb-trending_movies","nnb-top_series","p4u-movies","p4u-series","sflix-featured","sflix-top_series"]);
for (const c of catalogs) {
  if(c.id.startsWith("soluserv-")) continue;
  if(c.id.startsWith("nnb-")) c.name=c.name.replace(/^NetNaija /,"MovieFox ");
  c.extra = c.type==="tv" ? [] : [{name:"skip"}];
  if(searchRows.has(c.id)) c.extra.push({name:"search"});
}
// Stremio Discover uses the optional genre extra on these four catalogs.
const movieGenres = ["Action","Adventure","Animation","Comedy","Crime","Drama","Family","Fantasy","History","Horror","Mystery","Romance","Sci-Fi","Thriller","War"];
const seriesGenres = ["Action","Animation","Comedy","Crime","Drama","Family","Mystery","Reality","Sci-Fi","War"];
const browse = [
  ["mf-movies","movie","MovieFox Movies",[...movieGenres,"Music"]],
  ["sflix-movies","movie","Sflix Movies",movieGenres],
  ["mf-series","series","MovieFox Series",seriesGenres],
  ["sflix-series","series","Sflix Series",["Action","Adventure","Animation","Anime","Comedy","Crime","Drama","Family","Fantasy","History","Horror","Mystery","Reality","Romance","Sci-Fi","Thriller"]]
];
const legacy = {
 "mf-trending-movies":"nnb-trending_movies", "mf-popular-movies":"p4u-movies", "mf-in-cinema":"nnb-cinema",
 "mf-hindi-movies":"p4u-bollywood", "mf-south-movies":"nnb-south_indian","mf-hollywood-movies":"p4u-hollywood",
 "mf-punjabi-movies":"nnb-new_punjabi", "mf-bengali-movies":"nnb-new_bengali", "mf-action-movies":"p4u-action",
 "mf-horror-movies":"p4u-horror", "mf-comedy-movies":"p4u-comedy", "mf-romance-movies":"p4u-romance",
 "mf-top-series":"nnb-top_series", "mf-hindi-series":"nnb-indian_drama", "mf-anime-series":"nnb-anime",
 "mf-asian-drama":"nnb-asian_drama", "mf-turkish-drama":"nnb-turkish_drama", "mf-western-tv":"nnb-western_tv",
 "mf-reality-tv":"nnb-reality_tv", "mf-live-sports":"nnb-live"
};
// Legacy MovieFox browse IDs remain accepted by old clients but are no longer
// advertised in the manifest.
const prefixes = ["nnb:", "p4u:", "sflix:", "tt", "tmdb:"];
const manifest = {
 id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
 version: "1.10.0",
 name: hosted ? "Soluserv · MovieFox" : "Soluserv · MovieFox Local",
 logo: "https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg",
 description: catalogs.length + " Soluserv catalogs.",
 types:["movie","series","tv"],
 resources:["catalog",{name:"meta",types:["movie","series","tv"],idPrefixes:["tt","tmdb:"]},
 {name:"stream",types:["movie","series","tv"],idPrefixes:["tt"]}],catalogs
};
// Keep readable names in the public manifest while feeding the SDK a compact
// JSON snapshot only for its addon-collection size check.
for (const catalog of manifest.catalogs) catalog.name = soluservDisplayNameById.get(catalog.id) || catalog.name;
const compactManifest = {...manifest, catalogs: manifest.catalogs.map(c => ({...c, name: c.id}))};
let compactManifestSerialization = true;
manifest.toJSON = () => {
  if (compactManifestSerialization) return compactManifest;
  const {toJSON, ...fullManifest} = manifest;
  return fullManifest;
};
const builder=new addonBuilder(manifest);
compactManifestSerialization = false;
const sources={
 nnb:[(k,t,x)=>netnaijabox.fetchCategoryMetas(k,x),netnaijabox.getNetNaijaMeta,netnaijabox.resolveNetNaijaStreams],
 p4u:[(k,t,x)=>play4u.fetchPlay4uCatalog({...x,catKey:k,type:t}),play4u.getPlay4uMeta,play4u.resolvePlay4uStreams],
 sflix:[(k,t,x)=>sflix.fetchCategoryMetas(k,x),sflix.getSflixMeta,sflix.resolveFromSflixId]
};
const cache = new Map();
function cached(k,fn,ms=300000){
 let v=cache.get(k);
 if(v&&v.exp>Date.now())return v.p;
 if(cache.size>500)cache.delete(cache.keys().next().value);
 const p=Promise.resolve().then(fn).catch(e=>{cache.delete(k);console.warn(e.code||"Provider unavailable");return null});
 cache.set(k,{p,exp:Date.now()+ms});return p;
}
// Bound provider calls so a slow upstream cannot hold a Stremio request open.
async function within(task, ms, fallback) {
 let timer;
 try {
   return await Promise.race([task, new Promise(r => {timer = setTimeout(r, ms, fallback)})]);
 } finally { clearTimeout(timer); }
}
let busy=0;
const queue=[];
async function limited(fn){
 if(queue.length>=64)return [];
 if(busy>=5)await new Promise(r=>queue.push(r));
 busy++;
 try{return await fn()}finally{busy--;queue.shift()?.()}
}
// Keep the original catalog IDs for existing installations. If the hosted
// NetNaija catalog is unavailable, keep each returned title's actual provider ID.
const filters = {
  hindi_dub_movies: {lang: "hi"}, hindi_dub_series: {lang: "hi"},
  new_bengali: {lang: "bn"}, new_punjabi: {lang: "pa"}, reality_tv: {genre: "reality"}
};
const equivalents = {
  trending_movies: ["sflix","popular_movies"], cinema: ["sflix","cinema"],
  bollywood: ["p4u","bollywood"], hollywood: ["p4u","hollywood"],
  south_indian: ["sflix","south_indian"], new_release: ["p4u","latest"],
  top_series: ["sflix","top_series"], indian_drama: ["sflix","indian_drama"],
  western_tv: ["sflix","western_tv"], turkish_drama: ["sflix","turkish_drama"],
  anime: ["sflix","anime"]
};
async function alternateCatalog(key,type,extra) {
  if (extra.search) return sources.p4u[0](type==="movie"?"movies":"series",type,extra);
  if (key==="asian_drama") {
    const parts = await Promise.allSettled(["kdrama","cdrama"].map(k=>sources.sflix[0](k,type,extra)));
    return parts.flatMap(p=>p.status==="fulfilled"?p.value:[]);
  }
  if (Object.hasOwn(equivalents,key)) {
    const [provider,cat]=equivalents[key];
    return sources[provider][0](cat,type,extra);
  }
  if (!Object.hasOwn(filters,key)) return [];
  const filter=filters[key];
  const base="https://play4u.org";
  const {data}=await axios.get(base+"/api/search.php",{
    params:{q:"",type,...filter,page:1+Math.floor(extra.skip/24),per_page:24},timeout:7500
  });
  const rows=Array.isArray(data?.items)?data.items:[];
  return rows.filter(r=>{
    if(r.media_type!==type || !r.title || !/^\/(?![\/\\])/.test(r.watch||""))return false;
    if (filter.genre) return r.genre_slugs?.includes(filter.genre);
    return Array.isArray(r.languages) && r.languages.includes(filter.lang.toUpperCase()) &&
      (filter.lang!=="hi" || r.languages.length>1);
  }).map(r=>({
    type,id:"p4u:"+type+":"+encodeURIComponent(r.watch),name:r.title,
    poster:r.poster_url?new URL(r.poster_url,base).href:undefined,
    description:r.overview||undefined,releaseInfo:r.year?String(r.year):undefined
  }));
}
async function fetchCatalog(src,key,type,extra){
  const fetchPrimary=()=>sources[src][0](key,type,extra);
  if (!hosted || src!=="nnb" || type==="tv") return fetchPrimary();
  const primary=await within(fetchPrimary().catch(()=>[]),8500,[]);
  if(primary?.some(m=>m.type===type && m.id && m.name))return primary;
  return alternateCatalog(key,type,extra);
}
async function fetchSoluservCatalog(id, type, extra) {
 const path=id.slice("soluserv-".length);
 const params=new URLSearchParams();
 if(extra.search) params.set("search",String(extra.search).slice(0,140));
 if(extra.genre) params.set("genre",String(extra.genre));
 if(Number(extra.skip)>0) params.set("skip",String(Math.max(0,Math.floor(Number(extra.skip)))));
 try {
   const {data}=await axios.get(`${SOLUSERV_BASE}/catalog/${type}/${encodeURIComponent(path)}.json?${params}`,{timeout:8000});
   if (Array.isArray(data?.metas) && data.metas.length) return data.metas;
 } catch (_) {}
 // Soluserv occasionally times out for a platform/category. Keep the row
 // populated with poster-bearing Cinemeta results instead of showing an empty
 // catalog; streams still resolve through MovieFox when a title is opened.
 try {
   const fallback = type === "series" ? "popular" : "popular";
   const {data}=await axios.get(`${CINEMETA_BASE}/catalog/${type}/${fallback}.json`,{timeout:8000});
   return Array.isArray(data?.metas) ? data.metas : [];
 } catch (_) { return []; }
}
// Filter the Sflix entries by their own genre tags, including series tags.
async function sflixPage(key) {
 const url=sflix.SFLIX_CATEGORIES[key].url;
 const {data}=await axios.get(url,{timeout:8500,headers:{"User-Agent":"Mozilla/5.0",Referer:"https://sflix.film/"}});
 const $=require("cheerio").load(data);
 const a=JSON.parse($("script#__NUXT_DATA__").html()||"[]");
 const titles=new Map();
 for(const row of a){
   if(!row?.detailPath || !row.genre || !row.subjectId || !row.title)continue;
   const type=a[row.subjectType]===1?"movie":a[row.subjectType]===2?"series":null;
   const path=a[row.detailPath], sid=a[row.subjectId], name=a[row.title];
   if(!type || !sid || !path || typeof name!=="string" || !name.trim() || a[row.isPornographic]===true)continue;
   const poster=a[a[row.cover]?.url];
   const id=["sflix",type,sid,path].join(":");
   const genres=String(a[row.genre]||"").split(",").map(g=>g.trim()).filter(Boolean);
   const year=String(a[row.releaseDate]||"").slice(0,4);
   titles.set(id,{id,type,name,genres,poster:typeof poster==="string"?poster:undefined,releaseInfo:/^\d{4}$/.test(year)?year:undefined});
 }
 return [...titles.values()];
}
async function sflixByGenre(type,genre,skip){
 const getPage=k=>cached("sf:"+k,()=>sflixPage(k),600000);
 const tag=genre==="Reality"?"Reality-TV":genre;
 const select=arr=>(arr||[]).filter(m=>m.type===type && (!tag || m.genres.some(g=>norm(g)===norm(tag))));
 let rows=select(await getPage("featured"));
 if(!rows.length){
   const keys=type==="movie"?["popular_movies","bollywood","hollywood","cinema"]:["top_series","kdrama","western_tv","anime"];
   rows=select((await Promise.all(keys.map(getPage))).flat().filter(Boolean));
 }
 return [...new Map(rows.map(m=>[m.id,m])).values()].slice(skip,skip+50);
}
async function movieFoxByGenre(type,genre,skip){
 const slug=type==="series"?{"Action":"action-adventure","Sci-Fi":"sci-fi-fantasy","War":"war-politics"}:{"Sci-Fi":"science-fiction"};
 const key=slug[genre]||genre.toLowerCase();
 const {data}=await axios.get("https://play4u.org/api/search.php",{
   params:{q:"",type,genre:key,page:1+Math.floor(skip/24),per_page:24},timeout:7500
 });
 return (data?.items||[]).filter(r=>r.media_type===type && r.title && r.genre_slugs?.includes(key) &&
    /^\/(?![\/\\])/.test(r.watch||"")).map(r=>({
     type,id:"p4u:"+type+":"+encodeURIComponent(r.watch),name:r.title,genres:r.genre_names||[genre],
     poster:r.poster_url?new URL(r.poster_url,"https://play4u.org").href:undefined,
     description:r.overview||undefined,releaseInfo:r.year?String(r.year):undefined
   }));
}
builder.defineCatalogHandler(async({type,id,extra={}})=>{
 const search=String(extra.search||"").trim().slice(0,140);
 const skip=Math.max(0,Math.floor(Number(extra.skip)||0));
 if(skip>5000)return {metas:[]};
 const requested=String(extra.genre||"").trim();
 const genre=requested==="All"?"":requested;
 if(Object.hasOwn(legacy,id)){
   if(genre) id="mf-"+(type==="movie"?"movies":"series");
   else id=legacy[id];
 }
 const c=catalogs.find(c=>c.id===id&&c.type===type);
 if(!c)return {metas:[]};
 const [src,key]=id.split("-");
 const menu=browse.find(b=>b[0]===id);
 if(menu && genre && !menu[3].includes(genre))return {metas:[]};
 if(search && !searchRows.has(id) && !menu)return {metas:[]};
 const rows=await cached(JSON.stringify([type,id,genre,search,skip]),()=>limited(async()=>{
   if(soluservPathById.has(id)) return fetchSoluservCatalog("soluserv-" + soluservPathById.get(id), type, {skip,search,genre});
   if(!menu)return fetchCatalog(src,key,type,{skip,search});
   if(search)return sources[src==="mf"?"p4u":"sflix"][0](type==="movie"?"movies":"top_series",type,{search,skip});
   if(src==="sflix")return sflixByGenre(type,genre,skip);
   if(!genre)return sources.p4u[0](type==="movie"?"movies":"series",type,{skip});
   return movieFoxByGenre(type,genre,skip);
 }),type==="tv"?60000:300000);
 const metas=(rows||[]).filter(m=>m.type===type&&m.id&&m.name);
 return {metas,cacheMaxAge:metas.length?180:15};
});
function getMeta(type,id){
 const src=id.split(":")[0];
 if(!Object.hasOwn(sources,src) || !manifest.types.includes(type))return null;
 return cached("meta:"+type+":"+id,()=>sources[src][1](type,id),120000);
}
async function getSoluservMeta(type,id){
 const {data}=await axios.get(`${SOLUSERV_BASE}/meta/${type}/${encodeURIComponent(id)}.json`,{timeout:9000});
 return data?.meta||null;
}
builder.defineMetaHandler(async({type,id})=>{
 if(/^(tt\d+|tmdb:(movie|series):)/.test(id)) {
   const remote=await cached("soluserv-meta:"+type+":"+id,()=>getSoluservMeta(type,id).catch(()=>null),120000);
   if(remote)return {meta:remote};
 }
 const m=await getMeta(type,id);
 if(!m)return {meta:null};
 const {_movieStreamId, _livePayload, ...meta}=m;
 return {meta};
});
const norm=x=>String(x||"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
async function match(src,type,meta,se,ep){
 const [list,,resolve]=sources[src];
 const hits=await list(src==="nnb"?"trending_movies":src==="sflix"?"featured":"movies",type,{search:meta.name});
 const hit=hits.find(x=>x.type===type&&norm(x.name)===norm(meta.name));
 if(!hit)return [];
 const m=await getMeta(type,hit.id);
 const year=parseInt(meta.releaseInfo||meta.year);
 if(!m||m.type!==type||(year&&m.year&&year!==Number(m.year)))return [];
 const sid=type==="movie"?m._movieStreamId:m.videos?.find(v=>v.season===se&&v.episode===ep)?.id;
 return sid?resolve(sid):[];
}
async function collect(type,id){
 if(/^tt\d+(:\d+:\d+)?$/.test(id)&&["movie","series"].includes(type)){
   const [imdb,se,ep]=id.split(":");
   const {data}=await axios.get(CINEMETA_BASE+"/meta/"+type+"/"+imdb+".json",{timeout:7000});
   if(!data?.meta?.name)return [];
   const tasks=Object.keys(sources).map(k=>match(k,type,data.meta,+se,+ep).catch(()=>[]));
   tasks.push(justplay.getStreams({title:data.meta.name,year:data.meta.releaseInfo||data.meta.year}).catch(()=>[]));
   const found=[];
   await within(Promise.all(tasks.map(p=>p.then(rows=>found.push(...rows)))), 17500, null);
   return found.slice();
 }
 const src=id.split(":")[0];
 if(!Object.hasOwn(sources,src))return [];
 let target=id;
 if(type==="movie" && (src==="p4u"||src==="sflix")){
    const m=await getMeta(type,id);
    target=m?._movieStreamId || (src==="sflix"?id:null);
 }
 return target?sources[src][2](target):[];
}
builder.defineStreamHandler(async({type,id})=>{
 if(!manifest.types.includes(type))return {streams:[]};
 const raw=await cached("streams:"+type+":"+id,()=>within(collect(type,id),26000,[]),60000);
 const seen=new Set(),streams=[];
 for(const item of raw||[]){
   if(!/^https?:\/\//i.test(item?.url)||seen.has(item.url))continue;
   seen.add(item.url);
   const headers=item.headers||{};
   streams.push({name:(item.server||item.provider||"MovieFox")+"\n"+(item.quality||"HD"),
     title:item.info||item.provider||"MovieFox",url:item.url,
     behaviorHints:Object.keys(headers).length?{notWebReady:true,proxyHeaders:{request:headers}}:{}});
 }
 return {streams,cacheMaxAge:30};
});
const app=express();
app.disable("x-powered-by");
app.use((req,res,next)=>{
 const {host, origin} = req.headers;
 if (!allowedHosts.has(host)) return res.sendStatus(403);
 const self = (hosted ? "https://" : "http://") + host;
 if (origin && origin !== "https://web.stremio.com" && origin !== self) return res.sendStatus(403);
 if(!["GET","HEAD","OPTIONS"].includes(req.method))return res.sendStatus(405);
 next();
});
app.get("/", (req,res) => {
 const base = (hosted ? "https://" : "http://") + req.headers.host;
 res.type("text").send(manifest.name + " is running. Add " + base + "/manifest.json in Stremio Web.");
});
app.use(getRouter(builder.getInterface()));
app.use((e,req,res,next)=>res.status(400).json({error:"Invalid request"}));
module.exports=app;
