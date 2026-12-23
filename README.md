# AgMail

[AgMail](https://www.agmail.app/) reads the active Gmail or Outlook message list in Chrome. Select which messages to include in a brief, to-do list or draft reply.

[Download the Chrome extension](https://www.agmail.app/downloads/AgMail-1.2.1.zip) · [Installation](https://www.agmail.app/#docs) · [Privacy](https://www.agmail.app/#privacy)

## Use AgMail

1. Unzip the release and keep the folder. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Open a signed-in Gmail or Outlook inbox in the same Chrome window and select AgMail from Extensions. The panel shows three loaded subjects and snippets at a time. Use the arrows to move between pages. Choose **Refresh** after changing the list.
3. Select excerpts, then choose **Daily brief**, **To-do list**, **Draft reply**, or ask a question. The draft uses the first selection. Copy the result and review it before sending anything.

Viewing the list is local. Running a task shares the request and selected excerpts through AgMail with `us.nbwcode.top`. The shared service has a spending limit. It cannot send messages. Privacy mode disables the shared panel's inbox previews. Settings → API & Privacy accepts a personal Anthropic key for advanced automations. Chrome requests broad site access for browser automation.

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
