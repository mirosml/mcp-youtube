# Privacy

This MCP server runs on your computer. It has no remote server, and its authors receive no data.

- **Who it talks to:** only Google and YouTube, through your own Google project.
- **What it keeps:** the authorization given by Google, and the name and identifier of your channel, in a file named `authorization.json` on your computer:
  - Linux: `~/.config/mcp-youtube/`
  - Mac: `~/Library/Application Support/mcp-youtube/`
  - Windows: `%APPDATA%\mcp-youtube\`
- **What your AI sees:** the answers of the tools you use (your videos, statistics, comments…). They therefore go to the company behind your AI app, under its own rules, unless you use a model that runs locally.
- **Your videos:** they go straight from your computer to YouTube. This server gives the AI only their path, size, shape and duration.
- **Stopping everything:** ask your AI to "disconnect my YouTube channel", or remove access at https://myaccount.google.com/permissions.

This server uses YouTube services: [YouTube Terms of Service](https://www.youtube.com/t/terms), [Google Privacy Policy](https://policies.google.com/privacy).
