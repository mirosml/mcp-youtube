// Imitates just enough of Google and YouTube for the tests.
const http = require('node:http');
const crypto = require('node:crypto');
module.exports = function fake() {
  const F = { seen: [], tokens: new Set(['A0']), n: 0, received: null, cuts: 0, quota: false, empty: false, revoked: false, scopes: null,
    video: { id: 'myVideo0001', snippet: { title: 'Old title', description: 'keep me', tags: ['a'], categoryId: '20', channelId: 'UC' + 'm'.repeat(22), channelTitle: 'My channel', publishedAt: '2026-01-01T00:00:00Z', defaultAudioLanguage: 'fr' }, status: { privacyStatus: 'private', embeddable: false, license: 'youtube' }, contentDetails: { duration: 'PT1H2M3S' }, statistics: { viewCount: '5' } } };
  const s = http.createServer(async (req, res) => {
    const m = []; const u = new URL(req.url, 'http://x'), p = u.pathname, q = u.searchParams;
    const say = (c, v, h = {}) => { res.writeHead(c, { 'Content-Type': 'application/json', ...h }); res.end(typeof v === 'string' ? v : JSON.stringify(v)); };
    if (p === '/session') {                                  // resumable upload
      const range = /bytes (\d+|\*)-?(\d+)?\/(\d+)/.exec(req.headers['content-range'] || ''), total = range ? +range[3] : +req.headers['content-length'];
      if (range?.[1] === '*') { for await (const _ of req); return F.received.length >= total ? say(201, { id: 'fresh000001', status: { privacyStatus: 'private' } }) : say(308, '', F.received.length ? { Range: `bytes=0-${F.received.length - 1}` } : {}); }
      const from = range ? +range[1] : 0; F.starts.push(from);
      let kept = F.received.subarray(0, from);
      for await (const d of req) { kept = Buffer.concat([kept, d]); if (F.cuts && kept.length > total / 3) { F.cuts--; F.received = kept.subarray(0, Math.floor(total / 3)); return req.socket.destroy(); } }
      F.received = kept; return say(201, { id: 'fresh000001', status: { privacyStatus: 'private' } });
    }
    for await (const d of req) m.push(d);
    const rawBody = Buffer.concat(m), body = rawBody.toString('utf8'); F.seen.push({ m: req.method, p, q: Object.fromEntries(q), body, type: req.headers['content-type'], h: req.headers });
    if (p === '/token') {
      const f = new URLSearchParams(body);
      if (f.get('client_secret') !== 'test-secret-000000000') return say(401, { error: 'invalid_client' });
      if (f.get('grant_type') === 'refresh_token' && (F.revoked || f.get('refresh_token') !== 'R1')) return say(400, { error: 'invalid_grant' });
      if (f.get('grant_type') === 'authorization_code' && crypto.createHash('sha256').update(f.get('code_verifier')).digest('base64url') !== F.challenge) return say(400, { error: 'invalid_grant' });
      const a = 'A' + ++F.n; F.tokens.add(a);
      return say(200, { access_token: a, expires_in: 3600, scope: F.scopes ?? 'https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/yt-analytics.readonly', ...(f.get('grant_type') === 'authorization_code' && { refresh_token: 'R1' }) });
    }
    if (p === '/revoke') return say(200, {});
    if (p === '/youtubei/v1/player') { const id = JSON.parse(body).videoId; return say(200, id === 'blocked0001' ? { playabilityStatus: { status: 'LOGIN_REQUIRED' } } : { playabilityStatus: { status: 'OK' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: '/st?l=en', languageCode: 'en' }, { baseUrl: '/st?l=fr', languageCode: 'fr', kind: 'asr' }] } } }); }
    if (p === '/st') return say(200, { events: [{ tStartMs: 65000, segs: [{ utf8: 'hello ' }, { utf8: q.get('l') }] }] });
    if (!F.tokens.has((req.headers.authorization || '').slice(7))) return say(401, { error: { message: 'Invalid Credentials' } });
    if (F.quota) return say(403, { error: { message: 'quota <a href="x">here</a>', errors: [{ reason: 'quotaExceeded' }] } });
    const r = p.replace('/youtube/v3/', ''), k = req.method + ' ' + r;
    if (p === '/upload/youtube/v3/videos') { F.received = Buffer.alloc(0); F.starts = []; return say(200, '', { Location: `http://127.0.0.1:${s.address().port}/session` }); }
    if (p === '/upload/youtube/v3/thumbnails/set') return say(200, {});
    if (p === '/v2/reports') return say(200, { columnHeaders: [{ name: 'video' }, { name: 'views' }], rows: q.get('dimensions') === 'video' ? [['myVideo0001', 12]] : undefined });
    const R = {
      'GET channels': () => ({ items: [{ id: F.video.snippet.channelId, snippet: { title: 'My <channel>' }, statistics: { videoCount: '1', viewCount: '5', subscriberCount: '3' }, contentDetails: { relatedPlaylists: { uploads: 'UUx' } } }] }),
      'GET videos': () => ({ items: q.get('id').split(',').filter(i => i !== 'missing0001').map(id => ({ ...F.video, id, snippet: { ...F.video.snippet, ...(id !== 'myVideo0001' && { channelId: 'UCother' }) } })) }),
      'PUT videos': () => ({}), 'GET search': () => ({ items: [{ id: { videoId: 'myVideo0001' }, snippet: {} }], nextPageToken: 'P2' }),
      'GET playlistItems': () => ({ pageInfo: { totalResults: 1 }, items: [{ id: 'PLI1', snippet: { title: 'x', position: 0, resourceId: { kind: 'youtube#video', videoId: 'myVideo0001' } }, contentDetails: { videoId: 'myVideo0001' } }] }),
      'POST playlistItems': () => ({}), 'PUT playlistItems': () => ({}), 'DELETE playlistItems': () => null, 'DELETE playlists': () => null,
      'GET playlists': () => ({ items: [{ id: 'PL1', snippet: { title: 'P', description: 'D' }, status: { privacyStatus: 'public' } }] }), 'POST playlists': () => ({ id: 'PL2', ...JSON.parse(body) }), 'PUT playlists': () => JSON.parse(body),
      'GET commentThreads': () => ({ items: [{ snippet: { videoId: 'myVideo0001', totalReplyCount: 0, topLevelComment: { id: 'C1', snippet: { authorDisplayName: 'x', textDisplay: 'hi' } } } }] }),
      'POST comments': () => ({ id: 'C1.2', snippet: { textDisplay: 'ok' } }), 'POST commentThreads': () => ({ snippet: { topLevelComment: { id: 'C2', snippet: {} } } }), 'POST comments/setModerationStatus': () => null,
      'GET captions': () => ({ items: [{ id: 'CC1', snippet: { language: 'fr', trackKind: 'ASR', status: 'serving' } }] }), 'GET captions/CC1': () => '1\n00:00:01,000 --> 00:00:02,000\nMy <i>text</i>\n\n2\n00:01:05,000 --> 00:01:06,000\nis mine\n',
    }[k];
    if (!R || (F.empty && k === 'GET playlistItems')) return say(404, { error: { message: 'Not found', errors: [{ reason: 'notFound' }] } });
    const v = R(); return v === null ? (res.writeHead(204), res.end()) : say(200, v);
  });
  return new Promise(ok => s.listen(0, '127.0.0.1', () => { F.url = `http://127.0.0.1:${s.address().port}`; F.close = () => { s.closeAllConnections(); s.close(); }; ok(F); }));
};
