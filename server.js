
const app=require("./api");
const port=7000;
const host="127.0.0.1";
const server=app.listen(port,host,()=>{
 console.log("MovieFox Local 1.6.2 is running. Keep this window open while using Stremio Web.");
 console.log("Open https://web.stremio.com/ in Brave. Press Ctrl+C here to stop MovieFox Local.");
});
server.on("error",async e=>{
 if(e.code==="EADDRINUSE"){
   try{
     const r=await fetch("http://127.0.0.1:7000/manifest.json",{signal:AbortSignal.timeout(2500),redirect:"error"});
     if((await r.json()).id==="com.hungrysturdy.moviefox.local"){
        console.log("MovieFox Local is already running. Open https://web.stremio.com/ in Brave.");
        return;
     }
   }catch{}
   console.error("Another app is using port 7000.");
 }else console.error("Unable to start MovieFox Local.",e.code);
 process.exitCode=1;
});
