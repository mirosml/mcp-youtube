// Link with the user's Google account: authorization, tokens, YouTube calls, video uploads.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { UserError, authorization, urls } = require('./store');

const SCOPES = ['https://www.googleapis.com/auth/youtube.force-ssl', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
const RECONNECT = 'The channel is not connected, or access has expired. Use the connect_channel tool.';
const CREDENTIALS = 'The Google client ID or client secret is missing from this MCP server’s settings (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET). Follow the README.';
function client() {
  const id = process.env.GOOGLE_CLIENT_ID?.trim(), secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret && !id.includes('${') && !secret.includes('${') ? { id, secret } : null;
}
const wait = ms => new Promise(ok => setTimeout(ok, ms));
async function request(url, options = {}, timeout = 30e3) {
  try { return await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) }); }
  catch (e) { console.error('Google unreachable:', e.cause?.code || e.name); throw new UserError('YouTube is not responding. Try again in a moment.', 502); }
}

// --- Authorization: the browser opens Google, then comes back to this computer (127.0.0.1).
let pending = null;
function openBrowser(url) {
  if (process.env.YOUTUBE_MCP_NO_BROWSER) return;
  const [c, ...a] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url];
  const p = spawn(c, a, { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref();
}
const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><body style="font:18px/1.6 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:1rem"><h1>${title}</h1><p>${text}</p></body></html>`;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
async function connect() {
  const c = client(); if (!c) throw new UserError(CREDENTIALS);
  pending?.close();
  const state = crypto.randomBytes(32).toString('base64url'), verifier = crypto.randomBytes(32).toString('base64url');
  let redirect, busy = false;
  const server = http.createServer(async (req, res) => {
    const say = (code, title, text) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' }); res.end(page(title, text)); };
    let u; try { u = new URL(req.url, 'http://x'); } catch { return say(400, 'Request refused', ''); }
    if (req.method !== 'GET' || u.pathname !== '/' || u.searchParams.get('state') !== state || busy) return say(404, 'Not found', 'Start again from your AI app.');
    busy = true;
    try { await finish(u.searchParams, c, verifier, redirect); say(200, 'Connected', `Your channel <b>${esc(channel().name)}</b> is linked. You can close this page and go back to your AI app.`); }
    catch (e) { if (!(e instanceof UserError)) console.error(e); say(400, 'That did not work', esc(e instanceof UserError ? e.message : 'Something went wrong. Start again from your AI app.')); }
    close();
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  const timer = setTimeout(() => close(), 600e3); timer.unref(); server.unref();
  function close() { clearTimeout(timer); server.close(); if (pending?.close === close) pending = null; }
  pending = { close }; redirect = `http://127.0.0.1:${server.address().port}`;
  const u = new URL(urls.consent);
  u.search = new URLSearchParams({ client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  openBrowser(u.href);
  return { link: u.href, instructions: 'The Google page should have opened in the user’s browser. If not, give them this link, valid for 10 minutes, to open on this same computer. They pick the account of their channel and keep every box ticked. Then call my_channel to check.' };
}
async function finish(q, c, verifier, redirect) {
  if (q.get('error') || !q.get('code')) throw new UserError('You declined, or Google cancelled. Nothing has changed.');
  const r = await request(urls.token, { method: 'POST', body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, code: q.get('code'), code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) { console.error('Google refused the code:', j.error); throw new UserError('Google refused the connection. Check the client ID and client secret, then start again.'); }
  const granted = (j.scope || '').split(' ');
  if (!j.refresh_token || !SCOPES.every(s => granted.includes(s))) throw new UserError('A permission is missing. Start again and keep every box ticked.');
  const v = await request(urls.api + 'channels?part=snippet&mine=true', { headers: { Authorization: 'Bearer ' + j.access_token } });
  const vj = await v.json().catch(() => ({}));
  if (!v.ok) throw new UserError(explain(v.status, vj));
  if (!vj.items?.length) throw new UserError('This Google account has no YouTube channel. Start again with the right account.');
  authorization.write({ refresh_token: j.refresh_token, channel: { id: vj.items[0].id, name: vj.items[0].snippet.title } });
  access = { token: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000, from: j.refresh_token };
}
async function disconnect() {
  const t = authorization.read().refresh_token; authorization.clear(); access = null;
  if (!t) return { ok: true, note: 'No channel was connected.' };
  const r = await request(urls.revoke, { method: 'POST', body: new URLSearchParams({ token: t }) }).catch(() => null);
  return { ok: true, note: r?.ok ? 'Access removed here and at Google.' : 'Access removed from this computer. To remove it at Google too: https://myaccount.google.com/permissions' };
}

let access = null, refreshing = null;
function token(force) {
  const c = client(); if (!c) throw new UserError(CREDENTIALS);
  const { refresh_token } = authorization.read(); if (!refresh_token) throw new UserError(RECONNECT);
  if (!force && access && access.from === refresh_token && access.exp > Date.now()) return access.token;
  return refreshing ??= (async () => {
    const r = await request(urls.token, { method: 'POST', body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token, grant_type: 'refresh_token' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error('Google refused the refresh:', r.status, j.error); throw new UserError(r.status < 500 ? RECONNECT : 'Google has a temporary problem. Try again in a moment.', 502); }
    access = { token: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000, from: refresh_token };
    return access.token;
  })().finally(() => { refreshing = null; });
}

// --- Calls
const QUOTA = 'Today’s free limit is reached. It resets at midnight Pacific Time.', DISABLED = 'An API is not enabled in the Google project (YouTube Data API v3 or YouTube Analytics API).';
const REASONS = {
  quotaExceeded: QUOTA, dailyLimitExceeded: QUOTA, accessNotConfigured: DISABLED, SERVICE_DISABLED: DISABLED,
  rateLimitExceeded: 'Too many requests at once. Try again in a minute.',
  uploadLimitExceeded: 'YouTube refuses: too many videos were uploaded to this channel recently. Try again tomorrow.',
  commentsDisabled: 'Comments are turned off on this video.',
  youtubeSignupRequired: 'This Google account has no YouTube channel.',
};
function explain(code, j) {
  const e = j?.error || {}, reason = e.errors?.[0]?.reason || e.details?.find(d => d.reason)?.reason;
  const clean = String(e.message || '').replace(/<[^>]*>/g, '').slice(0, 300);
  return REASONS[reason] || (code === 404 ? `Not found on YouTube. ${clean}`.trim() : `YouTube refused (${reason || code}). ${clean}`.trim());
}
// Returns the raw response once checked; renews the token once if it is out of date.
async function raw(url, { method = 'GET', body, type, headers, timeout } = {}) {
  for (let attempt = 0; ; attempt++) {
    const r = await request(url, { method, headers: { Authorization: 'Bearer ' + await token(attempt > 0), ...(body !== undefined && { 'Content-Type': type || 'application/json; charset=UTF-8' }), ...headers }, body }, timeout);
    if (r.ok) return r;
    if (r.status === 401 && !attempt) { await r.body?.cancel(); continue; }
    throw new UserError(explain(r.status, await r.json().catch(() => null)), r.status);
  }
}
function address(base, params = {}) {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  return u.href;
}
async function api(resource, params, method, body) {
  const r = await raw(address(urls.api + resource, params), { method, body: body && JSON.stringify(body) });
  return r.status === 204 ? {} : r.json();
}
const analytics = async params => (await raw(address(urls.analytics, { ids: 'channel==MINE', ...params }))).json();
const text = async (resource, params) => (await raw(address(urls.api + resource, params))).text();
const thumbnail = async (video, file, type) => (await raw(address(urls.upload + 'thumbnails/set', { videoId: video, uploadType: 'media' }), { method: 'POST', body: fs.readFileSync(file), type, timeout: 120e3 })).json();

// --- Video upload, resumed where it stopped
async function openUpload(params, details, size, type) {
  const r = await raw(address(urls.upload + 'videos', { uploadType: 'resumable', ...params }), { method: 'POST', body: JSON.stringify(details), headers: { 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': type } });
  const session = r.headers.get('location');
  if (!session) throw new UserError('YouTube did not open the upload. Try again.', 502);
  return session;
}
function push(session, headers, file, start, progress) {
  return new Promise((ok, fail) => {
    const req = (session.startsWith('https:') ? https : http).request(session, { method: 'PUT', headers }, res => {
      const m = []; res.on('data', d => m.push(d)); res.on('error', fail);
      res.on('end', () => { stream?.destroy(); ok({ code: res.statusCode, range: res.headers.range, body: Buffer.concat(m).toString('utf8') }); });
    });
    const stream = file && fs.createReadStream(file, { start });
    req.setTimeout(180e3, () => req.destroy(new Error('timed out')));
    req.on('error', e => { stream?.destroy(); fail(e); });
    if (!stream) return req.end();
    let n = start; stream.on('data', d => { n += d.length; progress(n); }); stream.on('error', e => req.destroy(e)); stream.pipe(req);
  });
}
const GAVE_UP = 'The upload was cut off too many times. Check with my_videos before starting again.';
async function uploadVideo(session, file, size, type, progress, delay = 1000) {
  let start = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    let r;
    try { r = await push(session, { 'Content-Type': type, 'Content-Length': size - start, ...(start && { 'Content-Range': `bytes ${start}-${size - 1}/${size}` }) }, file, start, progress); }
    catch (e) { console.error('Upload cut off:', e.message); }
    // Always ask YouTube where it stands before resuming: never a duplicate video.
    for (let i = 0; r === undefined || r.code >= 500; i++) {
      if (i === 5) throw new UserError(GAVE_UP);
      await wait(delay * 2 ** i);
      try { r = await push(session, { 'Content-Length': 0, 'Content-Range': `bytes */${size}` }); } catch { r = undefined; }
    }
    if (r.code === 200 || r.code === 201) return JSON.parse(r.body);
    if (r.code !== 308) { let j; try { j = JSON.parse(r.body); } catch {} throw new UserError(explain(r.code, j)); }
    start = r.range ? Number(/(\d+)$/.exec(r.range)[1]) + 1 : 0;
    if (start >= size) start = size - 1;
  }
  throw new UserError(GAVE_UP);
}

const channel = () => authorization.read().channel ?? null;
module.exports = { connect, disconnect, api, analytics, text, thumbnail, openUpload, uploadVideo, channel, RECONNECT };
