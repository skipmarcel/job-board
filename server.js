// JobBoard — a personal job-application tracker that stores everything on your own drive.
// No dependencies: run with `node server.js` (or `npm start`) and open http://localhost:4321
//
// Data lives in a plain folder you can browse in Finder (default: ~/Documents/JobBoard Data):
//   JobBoard Data/
//     settings.json                 categories + statuses (edit to add your own)
//     jobs/<company>-<role>-<date>/
//       job.json                    everything about the application
//       Resume - <file>.pdf         the resume you submitted
//       Cover Letter - <file>.pdf   the cover letter you submitted
//     _archive/                     deleted applications are moved here, never erased

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 4321;
const DATA_DIR = path.resolve(
  (process.env.JOBBOARD_DATA || path.join(os.homedir(), 'Documents', 'JobBoard Data')).replace(/^~(?=$|\/)/, os.homedir())
);
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const ARCHIVE_DIR = path.join(DATA_DIR, '_archive');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const DEFAULT_SETTINGS = {
  categories: ['Graphic Design', 'Graphic Design Contract', 'General Coding'],
  statuses: ['Applied', 'Follow-up due', 'Callback', 'Interviewing', 'Offer', 'Rejected'],
};

const EDITABLE = [
  'company', 'role', 'category', 'status', 'location', 'source', 'appliedDate', 'appliedTime', 'followUpOn',
  'companyUrl', 'postingUrl', 'description', 'descriptionHtml', 'notes', 'notesHtml', 'contacts', 'followUps',
  'statusBeforeRejected', // remembered so the card's ✕ button can undo a rejection
];
const FILE_KINDS = { resume: { field: 'resumeFile', label: 'Resume' }, cover: { field: 'coverFile', label: 'Cover Letter' } };
const MAX_UPLOAD = 25 * 1024 * 1024;

// ---------- storage ----------

async function ensureDirs() {
  await fsp.mkdir(JOBS_DIR, { recursive: true });
  await fsp.mkdir(ARCHIVE_DIR, { recursive: true });
  if (!fs.existsSync(SETTINGS_FILE)) await writeJson(SETTINGS_FILE, DEFAULT_SETTINGS);
}

async function writeJson(file, data) {
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, file); // atomic replace so a crash never leaves half a file
}

async function readSettings() {
  try {
    const s = JSON.parse(await fsp.readFile(SETTINGS_FILE, 'utf8'));
    return {
      categories: Array.isArray(s.categories) && s.categories.length ? s.categories : DEFAULT_SETTINGS.categories,
      statuses: Array.isArray(s.statuses) && s.statuses.length ? s.statuses : DEFAULT_SETTINGS.statuses,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function slug(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,120}$/.test(id);
}

function jobDir(id) {
  return path.join(JOBS_DIR, id);
}

async function readJob(id) {
  if (!validId(id)) return null;
  try {
    return JSON.parse(await fsp.readFile(path.join(jobDir(id), 'job.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function listJobs() {
  const entries = await fsp.readdir(JOBS_DIR, { withFileTypes: true });
  const jobs = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const job = await readJob(e.name);
    if (job) jobs.push(job);
  }
  // Newest first: by date applied, then by time applied (or, without one, when it was added).
  jobs.sort((a, b) => String(b.appliedDate || '').localeCompare(String(a.appliedDate || '')) ||
    (b.appliedTime || localTime(b.createdAt)).localeCompare(a.appliedTime || localTime(a.createdAt)));
  return jobs;
}

function today() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// "HH:MM" in this computer's time zone, from an ISO timestamp.
function localTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function clean(input) {
  const out = {};
  for (const k of EDITABLE) {
    if (!(k in input)) continue;
    const v = input[k];
    if (k === 'contacts' || k === 'followUps') {
      out[k] = Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').map((x) => {
        const o = {};
        for (const [kk, vv] of Object.entries(x)) if (typeof vv === 'string') o[kk] = vv.slice(0, 5000);
        if (!o.id) o.id = crypto.randomBytes(5).toString('hex');
        return o;
      }) : [];
    } else {
      out[k] = typeof v === 'string' ? v.slice(0, 100000) : '';
    }
    if (k === 'appliedTime' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(out[k])) out[k] = '';
  }
  return out;
}

async function createJob(input) {
  const data = clean(input);
  if (!data.company) throw httpError(400, 'Company is required');
  const settings = await readSettings();
  const base = [slug(data.company), slug(data.role), (data.appliedDate || today()).replace(/-/g, '')].filter(Boolean).join('-') || 'job';
  let id = base;
  for (let n = 2; fs.existsSync(jobDir(id)); n++) id = base + '-' + n;
  const now = new Date().toISOString();
  const job = {
    id,
    company: '', role: '', category: settings.categories[0], status: settings.statuses[0],
    location: '', source: '', appliedDate: today(), appliedTime: '', followUpOn: '',
    companyUrl: '', postingUrl: '', description: '', descriptionHtml: '', notes: '', notesHtml: '',
    contacts: [], followUps: [], resumeFile: '', coverFile: '',
    ...data,
    createdAt: now, updatedAt: now,
  };
  if (!job.appliedTime && job.appliedDate === today()) job.appliedTime = localTime(now);
  await fsp.mkdir(jobDir(id), { recursive: true });
  await writeJson(path.join(jobDir(id), 'job.json'), job);
  return job;
}

async function updateJob(id, input) {
  const job = await readJob(id);
  if (!job) throw httpError(404, 'Not found');
  Object.assign(job, clean(input), { updatedAt: new Date().toISOString() });
  await writeJson(path.join(jobDir(id), 'job.json'), job);
  return job;
}

async function archiveJob(id) {
  if (!(await readJob(id))) throw httpError(404, 'Not found');
  let dest = path.join(ARCHIVE_DIR, id);
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(ARCHIVE_DIR, id + '-' + n);
  await fsp.rename(jobDir(id), dest);
}

function safeFileName(name) {
  const base = path.basename(String(name || 'document.pdf')).replace(/[^\w .()&,+-]+/g, '_').trim() || 'document.pdf';
  return /\.pdf$/i.test(base) ? base : base + '.pdf';
}

async function saveFile(id, kind, req) {
  const info = FILE_KINDS[kind];
  const job = await readJob(id);
  if (!info || !job) throw httpError(404, 'Not found');
  const body = await readBody(req, MAX_UPLOAD);
  if (body.slice(0, 5).toString() !== '%PDF-') throw httpError(400, 'That file is not a PDF');
  const original = safeFileName(decodeURIComponent(req.headers['x-filename'] || ''));
  let name = `${info.label} - ${original}`;
  // Keep earlier versions: never overwrite a different file with the same name.
  for (let n = 2; fs.existsSync(path.join(jobDir(id), name)) && name !== job[info.field]; n++) {
    name = `${info.label} - ${original.replace(/\.pdf$/i, '')} (${n}).pdf`;
  }
  await fsp.writeFile(path.join(jobDir(id), name), body);
  job[info.field] = name;
  job.updatedAt = new Date().toISOString();
  await writeJson(path.join(jobDir(id), 'job.json'), job);
  return job;
}

// ---------- http helpers ----------

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, 'File too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readBody(req, 2 * 1024 * 1024);
  try {
    return buf.length ? JSON.parse(buf.toString('utf8')) : {};
  } catch {
    throw httpError(400, 'Invalid JSON');
  }
}

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

async function serveStatic(res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 404, { error: 'Not found' });
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

// ---------- routes ----------

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  // Only answer requests addressed to this machine (blocks other websites from poking the API).
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(res, 403, { error: 'Forbidden' });

  if (parts[0] !== 'api') {
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
    return serveStatic(res, url.pathname);
  }

  if (req.method !== 'GET' && req.headers['x-jobboard'] !== '1') return send(res, 403, { error: 'Forbidden' });

  const [, resource, id, sub, kind] = parts;

  if (resource === 'presence' && req.method === 'GET') return trackTab(req, res);
  if (resource === 'presence' && req.method === 'POST') return tabClosing(res);

  if (resource === 'meta' && req.method === 'GET') {
    return send(res, 200, { ...(await readSettings()), dataDir: DATA_DIR, canReveal: process.platform === 'darwin' });
  }

  if (resource !== 'jobs') return send(res, 404, { error: 'Not found' });

  if (!id) {
    if (req.method === 'GET') return send(res, 200, await listJobs());
    if (req.method === 'POST') return send(res, 201, await createJob(await readJsonBody(req)));
    return send(res, 405, { error: 'Method not allowed' });
  }

  if (!validId(id)) return send(res, 404, { error: 'Not found' });

  if (!sub) {
    if (req.method === 'GET') {
      const job = await readJob(id);
      return job ? send(res, 200, job) : send(res, 404, { error: 'Not found' });
    }
    if (req.method === 'PUT') return send(res, 200, await updateJob(id, await readJsonBody(req)));
    if (req.method === 'DELETE') {
      await archiveJob(id);
      return send(res, 200, { ok: true });
    }
    return send(res, 405, { error: 'Method not allowed' });
  }

  if (sub === 'files' && FILE_KINDS[kind]) {
    if (req.method === 'PUT') return send(res, 200, await saveFile(id, kind, req));
    if (req.method === 'GET') {
      const job = await readJob(id);
      const name = job && job[FILE_KINDS[kind].field];
      if (!name) return send(res, 404, { error: 'No file' });
      const file = path.join(jobDir(id), path.basename(name));
      try {
        const stat = await fsp.stat(file);
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Length': stat.size,
          'Content-Disposition': `inline; filename="${encodeURIComponent(path.basename(name))}"`,
        });
        return fs.createReadStream(file).pipe(res);
      } catch {
        return send(res, 404, { error: 'File missing from folder' });
      }
    }
  }

  if (sub === 'reveal' && req.method === 'POST') {
    if (!(await readJob(id))) return send(res, 404, { error: 'Not found' });
    if (process.platform !== 'darwin') return send(res, 400, { error: 'Only available on macOS' });
    execFile('open', [jobDir(id)]);
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'Not found' });
}

// ---------- stop when the last tab closes ----------
// Each open tab holds a /api/presence connection. A tab that is really closing (or reloading)
// also says so with POST /api/presence. When no connections are left:
//  - after a "closing" message, wait a little (so a reload doesn't count) and shut down;
//  - otherwise the connection most likely dropped because the Mac slept or the browser paused
//    the tab, which reconnects on its own, so wait much longer before giving up.

const IDLE_GRACE_MS = 15 * 1000;
const DROPPED_GRACE_MS = 2 * 60 * 60 * 1000; // counts only time the Mac is awake
const CLOSING_WINDOW_MS = 10 * 1000;
const openTabs = new Set();
let idleTimer = null;
let lastClosingAt = 0;
let server;

function scheduleIdleStop() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (openTabs.size) return;
  const closedOnPurpose = Date.now() - lastClosingAt < CLOSING_WINDOW_MS;
  idleTimer = setTimeout(shutDown, closedOnPurpose ? IDLE_GRACE_MS : DROPPED_GRACE_MS);
}

function tabClosing(res) {
  lastClosingAt = Date.now();
  send(res, 200, { ok: true });
  // The connection may close just before or just after this message arrives.
  setTimeout(scheduleIdleStop, 1000);
}

function trackTab(req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  res.write(': connected\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 25 * 1000);
  openTabs.add(res);
  clearTimeout(idleTimer);
  idleTimer = null;
  req.on('close', () => {
    clearInterval(ping);
    openTabs.delete(res);
    scheduleIdleStop();
  });
}

function shutDown() {
  console.log('  All JobBoard tabs are closed, so the server is stopping.\n');
  server.close(() => process.exit(0)); // let any request still in progress finish
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5000).unref();
}

ensureDirs().then(() => {
  server = http
    .createServer((req, res) => {
      handle(req, res).catch((err) => {
        if (!res.headersSent) send(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong' });
        if (!err.status) console.error(err);
      });
    })
    .on('error', (err) => {
      if (err.code !== 'EADDRINUSE') throw err;
      console.error(`\n  JobBoard is already running at http://localhost:${PORT}, so open that instead.`);
      console.error('  To start a fresh copy (for example with npm run dev), stop the running one first:');
      console.error('    pkill -f "node server.js"\n');
      process.exit(1);
    })
    .listen(PORT, '127.0.0.1', () => {
      console.log(`\n  JobBoard is running → http://localhost:${PORT}`);
      console.log(`  Your data folder   → ${DATA_DIR}\n  Press Ctrl+C to stop.\n`);
      if (process.argv.includes('--open') && process.platform === 'darwin') execFile('open', [`http://localhost:${PORT}`]);
    });
});
