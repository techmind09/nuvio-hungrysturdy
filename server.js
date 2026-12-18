const os = require("os");
const app = require("./api");

const port = Number(process.env.PORT) || 7000;
const host = process.env.HOST || "0.0.0.0";

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "127.0.0.1";
}

const server = app.listen(port, host, () => {
  const lanIp = getLanIp();
  console.log("MovieFox Nuvio v2.0.0 is running.");
  console.log(`Local Manifest : http://127.0.0.1:${port}/manifest.json`);
  console.log(`LAN Manifest   : http://${lanIp}:${port}/manifest.json`);
  console.log(`Health Check   : http://127.0.0.1:${port}/health`);
  console.log(`Server Map     : http://127.0.0.1:${port}/servers`);
  console.log(`Live Debug     : http://127.0.0.1:${port}/debug?title=Pushpa&year=2021&type=movie`);
});

server.on("error", async (e) => {
  if (e.code === "EADDRINUSE") {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/manifest.json`, {
        signal: AbortSignal.timeout(2500),
        redirect: "error"
      });
      const data = await r.json();
      if (data?.id === "com.hungrysturdy.moviefox.local") {
        console.log(`MovieFox Local is already running on port ${port}.`);
        return;
      }
    } catch {}
    console.error(`Another app is already using port ${port}.`);
  } else {
    console.error("Unable to start MovieFox Local:", e.code || e.message);
  }
  process.exitCode = 1;
});

