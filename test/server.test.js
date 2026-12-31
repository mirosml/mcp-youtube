// Starts the real program, the way an AI app does, linked to a fake Google. Nothing is sent to YouTube.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { spawn } = require('node:child_process'), readline = require('node:readline');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-yt-')), SECRET = 'test-secret-000000000';
let google, a;
function start(env = {}) {
  const p = spawn(process.execPath, [path.join(__dirname, '../src/index.js')], { env: { PATH: process.env.PATH, HOME: d, USERPROFILE: d, YOUTUBE_MCP_DATA_DIR: path.join(d, 'settings'), YOUTUBE_MCP_FAKE_GOOGLE: google.url, YOUTUBE_MCP_NO_BROWSER: '1', GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: SECRET, ...env } });
  const waiting = new Map(); let n = 0, errors = ''; p.stderr.on('data', x => { errors += x; });
  readline.createInterface({ input: p.stdout }).on('line', l => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
  const rpc = (method, params) => new Promise(ok => { const id = ++n; waiting.set(id, ok); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return { p, rpc, errors: () => errors, raw: t => new Promise(ok => { waiting.set(null, ok); p.stdin.write(t + '\n'); }), exit: new Promise(ok => p.on('exit', ok)),
    call: async (name, args) => { const r = (await rpc('tools/call', { name, arguments: args })).result, t = r.content[0].text; return r.isError ? { error: t } : JSON.parse(t); } };
}
const last = (m, p) => google.seen.filter(v => v.m === m && v.p === p).at(-1);
const mp4 = (name, n = 3e6) => { const v = crypto.randomBytes(n), c = path.join(d, name); v.write('ftypisom', 4, 'latin1'); fs.writeFileSync(c, v); return { c, v }; };
async function connect() { const u = new URL((await a.call('connect_channel', {})).link); google.challenge = u.searchParams.get('code_challenge'); return { u, back: u.searchParams.get('redirect_uri'), state: u.searchParams.get('state') }; }
test.before(async () => { google = await require('./fake-google')(); a = start(); });
test.after(() => { a.p.kill(); google.close(); fs.rmSync(d, { recursive: true, force: true }); });

test('protocol: introduction, tools, unreadable message', async () => {
  const r = (await a.rpc('initialize', { protocolVersion: '2025-06-18' })).result; assert.equal(r.serverInfo.name, 'mcp-youtube'); assert.equal(r.protocolVersion, '2025-06-18');
  const l = (await a.rpc('tools/list')).result.tools; assert.equal(l.length, 25); assert.equal(new Set(l.map(t => t.name)).size, 25); assert.ok(l.every(t => /^[a-z_]{1,64}$/.test(t.name)));
  assert.deepEqual(require('../manifest.json').tools.map(t => t.name), l.map(t => t.name));
  assert.equal((await a.raw('anything')).error.code, -32700); assert.equal((await a.rpc('unknown')).error.code, -32601);
  assert.match((await a.call('search', { query: 'a', thing: 1 })).error, /unknown parameter/);
});
test('without settings or channel: clear message', async () => {
  assert.match((await a.call('my_channel')).error, /connect_channel/);
  for (const env of [{ GOOGLE_CLIENT_ID: '' }, { GOOGLE_CLIENT_SECRET: '${user_config.secret}' }]) { const b = start(env); assert.match((await b.call('my_channel')).error, /client ID/); b.p.kill(); }
});
test('connection: wrong state refused, missing boxes, success, only once', async () => {
  let b = await connect(); assert.match(b.back, /^http:\/\/127\.0\.0\.1:\d+$/); assert.equal(b.u.searchParams.get('code_challenge_method'), 'S256'); assert.ok(!b.u.href.includes(SECRET));
  assert.equal((await fetch(`${b.back}/?state=wrong&code=c`)).status, 404);
  google.scopes = 'https://www.googleapis.com/auth/youtube.force-ssl'; assert.match(await (await fetch(`${b.back}/?state=${b.state}&code=c`)).text(), /every box/); google.scopes = null;
  b = await connect(); const t = await (await fetch(`${b.back}/?state=${b.state}&code=c`)).text(); assert.ok(t.includes('My &#60;channel&#62;'));
  await assert.rejects(fetch(`${b.back}/?state=${b.state}&code=c`));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(d, 'settings', 'authorization.json')).mode & 0o77, 0);
  assert.equal((await a.call('my_channel')).subscribers, 3);
});
test('reading', async () => {
  assert.equal((await a.call('my_videos', {})).videos[0].duration, '1:02:03');
  assert.equal((await a.call('search', { query: 'cat', since: '2026-01-01', order: 'views', length: 'short' })).next_page, 'P2'); const q = last('GET', '/youtube/v3/search').q; assert.equal(q.order, 'viewCount'); assert.equal(q.videoDuration, 'short'); assert.equal(q.publishedAfter, '2026-01-01T00:00:00Z');
  assert.deepEqual((await a.call('get_videos', { videos: ['https://youtu.be/myVideo0001?t=3', 'https://www.youtube.com/shorts/missing0001'] })).not_found, ['missing0001']);
  assert.equal((await a.call('get_channel', { channel: '@me_too' })).name, 'My <channel>'); assert.match((await a.call('get_channel', { channel: '@%E0%A4%A' })).error, /not recognized/);
  assert.equal((await a.call('get_comments', { video: 'myVideo0001' })).comments[0].text, 'hi');
  const s = await a.call('get_stats', { by: 'video' }); assert.deepEqual(s.rows[0], { video: 'myVideo0001', views: 12, title: 'Old title' }); assert.match((await a.call('get_stats', { start: '2026-02-31' })).error, /YYYY/); assert.match((await a.call('get_stats', { by: 'retention' })).error, /needs a video/);
  assert.equal((await a.call('get_transcript', { video: 'myVideo0001', timestamps: true })).text, '[0:01] My text\n[1:05] is mine');
  assert.equal((await a.call('get_transcript', { video: 'publicvid01', language: 'fr' })).text, 'hello fr');
  assert.match((await a.call('get_transcript', { video: 'blocked0001' })).error, /refuses/);
});
test('channel without any video: empty list, not an error', async () => {
  google.empty = true; assert.deepEqual(await a.call('my_videos', {}), { total: 0, videos: [] }); google.empty = false;
});
test('damaged WebM: answers at once', async () => {
  const c = path.join(d, 'damaged.webm'); fs.writeFileSync(c, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80, 0xb0, 0x01, 0x10, 0, 0, 0, 0, 0, 0]), Buffer.alloc(40)]));
  const t = Date.now(); assert.equal((await a.call('inspect_video', { path: c })).youtube_format, 'unknown'); assert.ok(Date.now() - t < 2000);
});
test('upload: refused files, cuts then resume without loss, original kept', async () => {
  const base = { format: 'short', title: 'My Short', made_for_kids: false }, secret = path.join(d, 'secret.mp4'); fs.writeFileSync(secret, 'this is a password, not a video at all');
  assert.match((await a.call('upload_video', { path: secret, ...base })).error, /not a recognized video/);
  assert.match((await a.call('upload_video', { path: 'film.mp4', ...base })).error, /full path/);
  assert.match((await a.call('upload_video', { path: d, ...base })).error, /not a usable file/);
  const { c, v } = mp4('été film.mp4'); assert.equal((await a.call('inspect_video', { path: c })).youtube_format, 'unknown');
  assert.match((await a.call('upload_video', { path: c, ...base, title: 'a<b' })).error, /forbids/);
  assert.match((await a.call('upload_video', { path: c, ...base, privacy: 'public', publish_at: '2090-01-01T10:00:00Z' })).error, /schedule/);
  google.cuts = 2; const p = await a.call('upload_video', { path: '~/' + path.basename(c), ...base }); assert.equal(p.state, 'done'); assert.match(p.warning, /cannot be predicted/); assert.ok(google.received.equals(v)); assert.deepEqual(google.starts, [0, 1e6, 1e6]);
  assert.equal(JSON.parse(last('POST', '/upload/youtube/v3/videos').body).status.privacyStatus, 'private'); assert.ok(fs.existsSync(c)); assert.equal((await a.call('get_uploads')).uploads[0].video, 'fresh000001');
  assert.equal((await a.call('upload_video', { path: c, ...base })).state, 'done');
});
test('allowed folder: the rest is refused, even through a link', { skip: process.platform === 'win32' }, async () => {
  const allowed = path.join(d, 'allowed'); fs.mkdirSync(allowed); const { c } = mp4('outside.mp4', 1000), inside = path.join(allowed, 'ok.mp4'); fs.copyFileSync(c, inside); fs.symlinkSync(c, path.join(allowed, 'link.mp4'));
  const b = start({ YOUTUBE_MCP_ALLOWED_DIR: allowed }); assert.equal((await b.call('inspect_video', { path: inside })).path, fs.realpathSync(inside));
  for (const x of [c, path.join(allowed, 'link.mp4'), path.join(allowed, '../outside.mp4')]) assert.match((await b.call('inspect_video', { path: x })).error, /Only files inside/); b.p.kill();
});
test('editing keeps the rest; thumbnail; comments; playlists', async () => {
  await a.call('update_video', { video: 'myVideo0001', title: 'New', privacy: 'unlisted' }); const c = JSON.parse(last('PUT', '/youtube/v3/videos').body);
  assert.equal(c.snippet.title, 'New'); assert.equal(c.snippet.description, 'keep me'); assert.equal(c.snippet.categoryId, '20'); assert.equal(c.status.embeddable, false); assert.equal(c.status.privacyStatus, 'unlisted');
  assert.match((await a.call('update_video', { video: 'othersvid01', title: 'x' })).error, /not on your channel/);
  const png = path.join(d, 'm.png'); fs.writeFileSync(png, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(50)]));
  assert.ok((await a.call('set_thumbnail', { video: 'myVideo0001', path: png })).ok); assert.equal(last('POST', '/upload/youtube/v3/thumbnails/set').type, 'image/png');
  assert.equal((await a.call('post_comment', { reply_to: 'C1.9', text: 'ok' })).id, 'C1.2'); assert.equal((await a.call('post_comment', { video: 'myVideo0001', text: 'ok' })).id, 'C2'); assert.match((await a.call('post_comment', { text: 'ok' })).error, /either/);
  assert.ok((await a.call('moderate_comments', { comments: ['C1'], action: 'reject' })).ok); assert.equal(last('POST', '/youtube/v3/comments/setModerationStatus').q.moderationStatus, 'rejected');
  assert.equal((await a.call('my_playlists', {})).playlists[0].title, 'P'); assert.equal((await a.call('get_playlist', { playlist: 'PL1' })).total, 1);
  assert.equal((await a.call('create_playlist', { title: 'P' })).privacy, 'private'); const m = await a.call('update_playlist', { playlist: 'PL1', title: 'Z' }); assert.equal(m.description, 'D'); assert.equal(m.privacy, 'public');
  assert.equal((await a.call('add_to_playlist', { playlist: 'PL1', videos: ['myVideo0001'], position: 1 })).added.length, 1); assert.ok((await a.call('move_in_playlist', { playlist: 'PL1', video: 'myVideo0001', position: 2 })).ok);
  assert.ok((await a.call('remove_from_playlist', { playlist: 'PL1', video: 'myVideo0001' })).ok); assert.ok((await a.call('delete_playlist', { playlist: 'PL1' })).ok);
});
test('expired token, quota, two apps at once, access withdrawn, disconnection', async () => {
  google.tokens.clear(); assert.equal((await a.call('my_channel')).subscribers, 3);
  google.quota = true; assert.match((await a.call('my_channel')).error, /free limit/); google.quota = false;
  const b = start(); assert.equal((await b.call('my_channel')).subscribers, 3);
  google.revoked = true; google.tokens.clear(); assert.match((await a.call('my_channel')).error, /connect_channel/); google.revoked = false;
  assert.match((await a.call('disconnect_channel', {})).note, /at Google/); assert.match((await b.call('my_channel')).error, /connect_channel/); b.p.kill();
});
test('stops when the AI app closes, no secret in the log', async () => { a.p.stdin.end(); assert.equal(await a.exit, 0); for (const s of [SECRET, 'R1']) assert.ok(!a.errors().includes(s)); });
