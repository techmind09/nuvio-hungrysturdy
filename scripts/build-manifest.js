const fs = require('node:fs');
const path = require('node:path');
const { manifest } = require('../manifest.js');

fs.writeFileSync(path.join(__dirname, '..', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Built manifest.json with ${manifest.catalogs.length} catalogs.`);
