// Deletes old Firebase Hosting versions so the Spark plan's 10 GB storage never fills up.
// Keeps the KEEP newest finalized versions (the live one is always kept).
import { GoogleAuth } from 'google-auth-library';

const SITE = process.env.HOSTING_SITE || 'techdaily-prod';
const KEEP = Number(process.env.KEEP_VERSIONS || 5);
const API = 'https://firebasehosting.googleapis.com/v1beta1';

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
const client = await auth.getClient();
const call = async (method, url) => {
  const r = await client.request({ method, url, validateStatus: () => true });
  return r;
};

// Live version = newest release's version.
const rel = await call('GET', `${API}/sites/${SITE}/releases?pageSize=1`);
const live = rel.data?.releases?.[0]?.version?.name;

let versions = [], token = '';
do {
  const r = await call('GET', `${API}/sites/${SITE}/versions?pageSize=100${token ? `&pageToken=${token}` : ''}`);
  if (r.status !== 200) { console.error('list failed', r.status, JSON.stringify(r.data).slice(0, 300)); process.exit(0); }
  versions.push(...(r.data.versions || []));
  token = r.data.nextPageToken || '';
} while (token);

const finalized = versions
  .filter(v => v.status === 'FINALIZED')
  .sort((a, b) => String(b.finalizeTime || b.createTime).localeCompare(String(a.finalizeTime || a.createTime)));
const keep = new Set(finalized.slice(0, KEEP).map(v => v.name));
if (live) keep.add(live);
const stale = versions.filter(v => !keep.has(v.name) && ['FINALIZED', 'CREATED', 'ABANDONED', 'EXPIRED'].includes(v.status));

let freed = 0, deleted = 0, failed = 0;
for (const v of stale) {
  const r = await call('DELETE', `${API}/${v.name}`);
  if (r.status === 200) { deleted++; freed += Number(v.versionBytes || 0); }
  else { failed++; if (failed <= 3) console.error('delete failed', v.name, r.status, JSON.stringify(r.data).slice(0, 200)); }
}
console.log(`versions=${versions.length} finalized=${finalized.length} kept=${keep.size} deleted=${deleted} failed=${failed} freed=${(freed / 1e9).toFixed(2)} GB`);
