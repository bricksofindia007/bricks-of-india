// Proof tool only (not used by any workflow). Preload with: node -r ./scripts/radar/snapshot-fetch.js <radar script>
// RADAR_SNAPSHOT_DIR set: feed responses come from saved files, so two runs see the same feed content.
// RADAR_SNAPSHOT_SAVE=1 with it: the live response is fetched once and saved there (a read; nothing is written anywhere else).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = process.env.RADAR_SNAPSHOT_DIR;
if (dir) {
  const save = process.env.RADAR_SNAPSHOT_SAVE === '1';
  const real = globalThis.fetch;
  const fileFor = (url) => path.join(dir, crypto.createHash('sha256').update(String(url)).digest('hex') + '.json');
  globalThis.fetch = async (url, opts) => {
    const file = fileFor(url);
    if (save) {
      const res = await real(url, opts);
      const body = await res.text();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ status: res.status, body }));
      return new Response(body, { status: res.status });
    }
    if (!fs.existsSync(file)) return new Response('', { status: 599 });
    const { status, body } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return new Response(body, { status });
  };
}
