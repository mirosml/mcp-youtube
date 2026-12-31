[← Home](../README.md) · [Next: Usage →](usage.md)

# Installation

About 10 minutes, only once.

> **Free, no credit card needed.** This project and the Google credentials cost nothing. Never enter a credit card, and ignore any paid plan or free trial offered by GitHub or Google Cloud.

## 1. Create your Google credentials (free)

Everyone uses their own: that is what keeps your channel yours. Use **the Google account of your channel**.

1. Open https://console.cloud.google.com/auth/overview/personal (Google's "Personal mode": only you will be able to use it).
2. Application type: **Desktop app**.
3. Accept the terms, then click **Continue**.
4. Copy the **client ID** and the **client secret**. Google shows the secret **only once**.
5. In the same project, enable these two APIs (**Enable** button):
   - [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
   - [YouTube Analytics API](https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com)

> Never share your client secret, and never paste it into a chat with an AI.

## 2. Add the server to your AI app

### Claude Desktop (easiest)

1. Download the `.mcpb` file from the [Releases](../../../releases).
2. In Claude Desktop: Settings → Extensions → Advanced settings → **Install extension**, then choose the file.
3. Paste your client ID and client secret in the boxes, then turn the extension on.

### All other apps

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

## 3. Connect your channel

Restart your AI app, then say: **"Connect my YouTube channel"**. The Google page opens: choose your account and keep every box ticked. That's it!

Something does not work? See [Troubleshooting](troubleshooting.md).

---

[← Home](../README.md) · [Next: Usage →](usage.md)
