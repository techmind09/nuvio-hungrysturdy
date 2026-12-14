const express = require("express");
const { addonBuilder, getRouter } = require("stremio-addon-sdk");
const axios = require("axios");

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";

// Literal imports allow the deployment bundler to trace all providers.
const sflix = require("../providers/sflix");
const netnaijabox = require("../providers/netnaijabox");
const play4u = require("../providers/play4u");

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

if (!catalogs.length) throw Error("No MovieFox catalogs loaded");
// Keep the manifest compact and advertise search once per provider and type.
const priority = ["nnb-hindi_dub_movies","nnb-hindi_dub_series","p4u-bollywood","nnb-south_indian","sflix-trending","p4u-movies","nnb-top_series","p4u-series","sflix-anime","p4u-hollywood","nnb-live"];
const order = c => priority.includes(c.id) ? priority.indexOf(c.id) : 100;
catalogs.sort((a,b)=>order(a)-order(b));
const searchRows = new Set(["nnb-trending_movies","nnb-top_series","p4u-movies","p4u-series","sflix-featured","sflix-top_series"]);
for (const c of catalogs) {
  if(hosted && c.id.startsWith("nnb-") && c.type!=="tv") c.name=c.name.replace(/^NetNaija /,"MovieFox ");
  c.extra = c.type==="tv" ? [] : [{name:"skip"}];
  if(searchRows.has(c.id)) c.extra.push({name:"search"});
}
const prefixes = ["nnb:", "p4u:", "sflix:"];
const manifest = {
 id: hosted ? "com.hungrysturdy.moviefox" : "com.hungrysturdy.moviefox.local",
 version: "1.6.4",
 name: hosted ? "MovieFox" : "MovieFox Local",
 description: catalogs.length + " categories from NetNaija, Play4u and Sflix." +
   (hosted ? "" : " Requires MovieFox Local running on this PC."),
 types:["movie","series","tv"],
 resources:["catalog",{name:"meta",types:["movie","series","tv"],idPrefixes:prefixes},
 {name:"stream",types:["movie","series","tv"],idPrefixes:[...prefixes,"tt"]}],catalogs
};
const builder=new addonBuilder(manifest);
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
builder.defineCatalogHandler(async({type,id,extra={}})=>{
 // Older Stremio installations may still request the two original hosted rows.
 if(id==="mf-movies")id="nnb-trending_movies";
 if(id==="mf-series")id="nnb-top_series";
 const c=catalogs.find(c=>c.id===id&&c.type===type);
 if(!c)return {metas:[]};
 const [src,key]=id.split("-");
 const search=String(extra.search||"").trim().slice(0,140);
 const skip=Math.max(0, Math.floor(Number(extra.skip)||0));
 if(skip>5000 || (search && !searchRows.has(id)))return {metas:[]};
 const rows=await cached(JSON.stringify([type,id,search,skip]),()=>limited(()=>fetchCatalog(src,key,type,{skip,search})),type==="tv"?60000:300000);
 const metas=(rows||[]).filter(m=>m.type===type&&m.id&&m.name);
 return {metas,cacheMaxAge:metas.length?180:15};
});
function getMeta(type,id){
 const src=id.split(":")[0];
 if(!Object.hasOwn(sources,src) || !manifest.types.includes(type))return null;
 return cached("meta:"+type+":"+id,()=>sources[src][1](type,id),120000);
}
builder.defineMetaHandler(async({type,id})=>{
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

