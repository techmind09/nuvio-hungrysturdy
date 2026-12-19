const { CATALOG_ROWS } = require('../manifest.js');
const { getCatalog } = require('../provider/vegamovies');

async function main() {
  const results = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (cursor < CATALOG_ROWS.length) {
      const row = CATALOG_ROWS[cursor++];
      const started = Date.now();
      try {
        const { metas } = await getCatalog(row.type, row.id);
        results.push({ id: row.id, category: row.name, count: metas.length, milliseconds: Date.now() - started });
      } catch (error) {
        results.push({ id: row.id, category: row.name, count: 0, error: error.message });
      }
    }
  }));
  results.sort((a, b) => CATALOG_ROWS.findIndex((r) => r.id === a.id) - CATALOG_ROWS.findIndex((r) => r.id === b.id));
  console.log(JSON.stringify({ checked: results.length, populated: results.filter((r) => r.count > 0).length, results }, null, 2));
  if (results.some((r) => !r.count)) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
