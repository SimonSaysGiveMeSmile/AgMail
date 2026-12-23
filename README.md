# AgMail

[AgMail](https://www.agmail.app/) reads the active Gmail or Outlook message list in Chrome. Select which messages to include in a brief, to-do list or draft reply.

[Download the Chrome extension](https://www.agmail.app/downloads/AgMail-1.2.0.zip) · [Installation](https://www.agmail.app/#docs) · [Privacy](https://www.agmail.app/#privacy)

## Use AgMail

1. Unzip the release and keep the folder. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`.
2. Open a signed-in Gmail or Outlook inbox in the same Chrome window and select AgMail from Extensions. The panel reads up to three visible subjects and snippets. Choose **Refresh** after changing the list.
3. Select excerpts, then choose **Daily brief**, **To-do list**, **Draft reply**, or ask a question. The draft uses the first selection. Copy the result and review it before sending anything.

Viewing the list is local. Running a task shares the request and selected excerpts through AgMail with `us.nbwcode.top`. The shared service has a spending limit. It cannot send messages. Privacy mode disables the shared panel's inbox previews. Settings → API & Privacy accepts a personal Anthropic key for advanced automations. Chrome requests broad site access for browser automation.

## Build the extension

Use Node.js 24, npm and Python 3 in a clean checkout. Never put credentials in client builds.

```sh
cd extension
npm ci
npm run package
```

Load `extension/dist` for development or unzip the verified package from `extension/build`.

## License

MIT. Original copyright and dependency notices are preserved. Made with ♥ by [Simon](https://github.com/SimonSaysGiveMeSmile).
