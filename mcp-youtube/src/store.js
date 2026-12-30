// Settings and files kept on the user's computer. No secret is ever written in the code.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// An expected problem, with a message meant for the user. Anything else is a bug.
class UserError extends Error { constructor(message, code = 400) { super(message); this.code = code; } }

const home = os.homedir();
const base = process.platform === 'win32' ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
    : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
const dir = process.env.YOUTUBE_MCP_DATA_DIR || path.join(base, 'mcp-youtube');
const FILE = path.join(dir, 'authorization.json');

// The authorization given by Google: readable by the user only, written in full and then renamed.
const authorization = {
  read() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw new UserError(`The file ${FILE} is damaged. Delete it, then connect the channel again.`); } },
  write(value) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${FILE}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 }); fs.renameSync(tmp, FILE);
  },
  clear() { fs.rmSync(FILE, { force: true }); },
};

// A fake local Google, for tests only: any outside address is refused.
const fake = process.env.YOUTUBE_MCP_FAKE_GOOGLE;
if (fake && !/^http:\/\/127\.0\.0\.1:\d+$/.test(fake)) throw new Error('YOUTUBE_MCP_FAKE_GOOGLE must be a local address.');
const urls = {
  consent: fake ? fake + '/consent' : 'https://accounts.google.com/o/oauth2/v2/auth',
  token: fake ? fake + '/token' : 'https://oauth2.googleapis.com/token',
  revoke: fake ? fake + '/revoke' : 'https://oauth2.googleapis.com/revoke',
  api: fake ? fake + '/youtube/v3/' : 'https://www.googleapis.com/youtube/v3/',
  upload: fake ? fake + '/upload/youtube/v3/' : 'https://www.googleapis.com/upload/youtube/v3/',
  analytics: fake ? fake + '/v2/reports' : 'https://youtubeanalytics.googleapis.com/v2/reports',
  site: fake || 'https://www.youtube.com',
};
module.exports = { UserError, authorization, urls };
