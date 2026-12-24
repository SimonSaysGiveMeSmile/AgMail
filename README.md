# AgMail

[AgMail](https://www.agmail.app/) reads your active Gmail or Outlook inbox and expanded Gmail messages in Chrome. Select which messages to include in a brief, to-do list or draft reply.

[Download the Chrome extension](https://www.agmail.app/downloads/AgMail-1.4.0.zip) · [Installation](https://www.agmail.app/#docs) · [Privacy](https://www.agmail.app/#privacy)

## Use AgMail

1. Unzip the release and keep the folder. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Open a signed-in Gmail or Outlook inbox in the same Chrome window and select AgMail from Extensions. The panel shows three loaded subjects and snippets at a time. Use the arrows to move between pages. Choose **Refresh** after changing the list.
3. Open a Gmail conversation. AgMail shows the last expanded message, its character count and its HTML element count. **Show in Gmail** briefly highlights the message. Choose **Refresh** after expanding another message in the same thread.
4. Check **Include message text** or select one section of a long email. Each section contains up to 5,600 characters. Choose **Summarize**, **To-do list**, **Draft reply** or ask a question about the selected text.
5. In the inbox, select excerpts, then choose **Daily brief**, **To-do list**, **Draft reply**, or ask a question. The draft uses the first selection. Copy the result and review it before sending anything.

## Choose where AI runs

**On device** uses Qwen 2.5 in Ollama on your computer. AgMail remembers this choice. If the local model stops, the panel displays setup instructions and keeps the request local.

1. Install [Ollama](https://ollama.com/download) and run `ollama pull qwen2.5:3b` once with Ollama running.
2. Select **On device** in AgMail and try a task. Expand **Set up Ollama on this device** if prompted. Copy the start command into a macOS or Linux terminal. It runs a separate local instance on `127.0.0.1:11435` with cloud features off and your own extension ID allowed. Leave the terminal open for the session. Press Ctrl+C there to stop it.
3. Try your task again. AgMail checks that the local model is available before passing it selected text. If you move the unpacked extension folder, use the new command shown in the panel.

**Shared AI** uses the hosted service. Viewing or highlighting a message stays in Chrome. Running a shared task sends your request and either the selected inbox excerpts or the displayed Gmail subject and selected text through AgMail to `us.nbwcode.top`. The shared panel keeps HTML and message IDs local. The shared service has a spending limit. If its provider runs out of credit, switch to **On device** for local inference. Requests can resume a minute after the last provider rejection once credit is restored. It cannot send messages. Privacy mode disables the shared panel's previews. Settings → API & Privacy accepts a personal Anthropic key for advanced automations. Chrome requests broad site access for browser automation.

## Build the extension

Use Node.js 24, npm and Python 3 in a clean checkout. Never put credentials in client builds.

```sh
cd extension
npm ci
node --test tests/*.test.mjs
npm run package
```

Load `extension/dist` for development or unzip the verified package from `extension/build`.

## Run the website

```sh
cd web
npm ci
npm run check
npm run dev
```

The homepage and tests work without any private credentials. `web/public/downloads` contains the same versioned Chrome ZIP served by agmail.app. CI validates the extension package, static destinations, site build and server-side budget checks.

### Hosting

For your own deployment, use `web` as the Next.js project root. Connect a private Vercel Blob store and a dedicated sensitive production variable named `AGMAIL_DEMO_KEY`. Configure the provider quota independently. The server in `web/server/demo.mjs` uses a fixed OpenAI-compatible gateway, a shared $20 reservation limit and per-client throttling. The public source contains no service credentials. An independent build must change the service URL in `extension/src/sidepanel/MailboxPanel.tsx` to its own server.

This repository contains the source for the published release. Production deploys separately, so unreviewed contributions cannot access production settings.

## License

MIT. Original copyright and dependency notices are preserved. Made with ♥ by [Simon](https://github.com/SimonSaysGiveMeSmile).
