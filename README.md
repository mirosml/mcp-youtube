<img src="icon.png" alt="" width="96">

# YouTube MCP

Lets your AI search YouTube and manage **your own** channel. Free, open source, no dependencies, and it runs entirely on your computer.

It works with any desktop app or command-line tool that supports **local (stdio) MCP servers**: Claude Desktop, Claude Code, Codex, the ChatGPT desktop app, Gemini CLI, VS Code, Cursor, LM Studio and others.

## What your AI will be able to do

- **Search and read**: videos, channels, playlists, comments, and what is said in a video.
- **See your statistics**: by day, video, country, source, Shorts or long videos…
- **Upload videos and Shorts** from your computer, right away or at a chosen date.
- **Manage your channel**: titles, descriptions, thumbnails, comments, playlists.

Examples: "Which video did best this month?", "Upload ~/Videos/film.mp4 as private", "Show me the new comments".

## Setup

About 10 minutes, only once.

### 1. Create your Google credentials (free)

Everyone uses their own: that is what keeps your channel yours. Use **the Google account of your channel**.

1. Open https://console.cloud.google.com/auth/overview/personal (Google's "Personal mode": only you will be able to use it).
2. Application type: **Desktop app**.
3. Accept the terms, then click **Continue**.
4. Copy the **client ID** and the **client secret**. Google shows the secret **only once**.
5. In the same project, enable these two APIs (**Enable** button):
   - [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
   - [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com)

> Never share your client secret, and never paste it into a chat with an AI.

### 2. Add the server to your AI app

#### Claude Desktop (easiest)

1. Download the `.mcpb` file from the [Releases](../../releases).
2. In Claude Desktop: Settings → Extensions → Advanced settings → **Install extension**, then choose the file.
3. Paste your client ID and client secret in the boxes, then turn the extension on.

#### All other apps

Install [Node.js](https://nodejs.org) 20 or later, download this project (**Code** → **Download ZIP**) and unzip it. In the examples below, replace `/path/to/mcp-youtube`, `YOUR_ID` and `YOUR_SECRET`.

**Most apps** (Gemini CLI, Cursor, LM Studio…) use this block in their MCP settings file:

```json
{
  "mcpServers": {
    "youtube": {
      "command": "node",
      "args": ["/path/to/mcp-youtube/src/index.js"],
      "env": {
        "GOOGLE_CLIENT_ID": "YOUR_ID",
        "GOOGLE_CLIENT_SECRET": "YOUR_SECRET"
      }
    }
  }
}
```

| App | Where it goes |
| --- | --- |
| Gemini CLI | `~/.gemini/settings.json` |
| LM Studio | Program tab → Install → Edit mcp.json |
| Cursor | `~/.cursor/mcp.json` |
| Another app | Look for "MCP" in its settings or documentation |

On Windows, write paths with double backslashes: `C:\\Users\\me\\mcp-youtube\\src\\index.js`.

**Codex and the ChatGPT desktop app** share the same settings, in `~/.codex/config.toml`:

```toml
[mcp_servers.youtube]
command = "node"
args = ["/path/to/mcp-youtube/src/index.js"]

[mcp_servers.youtube.env]
GOOGLE_CLIENT_ID = "YOUR_ID"
GOOGLE_CLIENT_SECRET = "YOUR_SECRET"
```

**VS Code**, in `mcp.json` (it asks for the secret and stores it safely):

```json
{
  "inputs": [
    { "type": "promptString", "id": "youtube-secret", "description": "Google client secret", "password": true }
  ],
  "servers": {
    "youtube": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/mcp-youtube/src/index.js"],
      "env": { "GOOGLE_CLIENT_ID": "YOUR_ID", "GOOGLE_CLIENT_SECRET": "${input:youtube-secret}" }
    }
  }
}
```

**Claude Code**:

```bash
claude mcp add youtube --scope user -e GOOGLE_CLIENT_ID=YOUR_ID -e GOOGLE_CLIENT_SECRET=YOUR_SECRET -- node /path/to/mcp-youtube/src/index.js
```

> **AI websites** (chatgpt.com, claude.ai, gemini.google.com in a browser) cannot start a program on your computer, so they cannot use this server.

### 3. Connect your channel

Restart your AI app, then say: **"Connect my YouTube channel"**. The Google page opens: choose your account and keep every box ticked. That's it!

## Good to know

- An uploaded video is **private** by default.
- YouTube alone decides whether a video is a Short: vertical or square, and 3 minutes at most. The server measures your video and the AI warns you; the file is never changed.
- The AI cannot delete a video, on purpose.
- Keep your AI app asking for permission before it uploads, edits or comments.
- Keep the AI app open while a video is uploading.
- The AI model must support tools. Small local models may get confused by the 25 tools.
- Google's free daily limits: 100 searches, 100 uploads, and 10,000 points for the rest (reading costs about 1, a change 50).
- The text of **other people's** videos is read through an unofficial route: YouTube sometimes refuses it, and it may stop working. For your own videos, the official route is used.
- Your data and what the AI sees: see [Privacy](PRIVACY.md).

### Optional setting

`YOUTUBE_MCP_ALLOWED_DIR`: a folder. If set, only videos and images inside it can be sent. In Claude Desktop, it is the "Allowed folder" box.

## Troubleshooting

| Message | What to do |
| --- | --- |
| "The Google client ID or client secret is missing" | Fill in both settings, then restart the AI app. |
| "An API is not enabled" | Do point 5 of step 1 again, then wait a few minutes. |
| "The channel is not connected, or access has expired" | Say "Connect my YouTube channel" again. |
| `client_user_mismatch` at Google | Use the Google account that created the credentials. |
| "Today's free limit is reached" | Wait until midnight Pacific Time. |
| Lost client secret | In the Google console: Clients → your client → add a new secret. |

## For developers

Node.js 20+, no dependencies. Tests (against a fake Google, nothing is sent to YouTube):

```bash
npm test
```

Building the Claude Desktop extension:

```bash
npx @anthropic-ai/mcpb pack . mcp-youtube.mcpb
```

## License

[MIT](LICENSE). Independent project, not affiliated with YouTube, Google, or any AI company.
