const http = require('http');
const handler = require('./api/index');

const PORT = process.env.PORT || 7000;

const server = http.createServer((req, res) => {
  handler(req, res);
});

server.listen(PORT, () => {
  console.log(`VegaMovies Nuvio Addon running at http://localhost:${PORT}`);
  console.log(`Manifest URL: http://localhost:${PORT}/manifest.json`);
});

