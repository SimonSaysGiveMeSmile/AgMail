import ActionLink from './ActionLink';
import GlassCard from './GlassCard';
import { ChromeIcon, DownloadIcon } from './Icons';
import { downloadUrl, extensionVersion } from './links';

export default function Download() {
  return (
    <section id="download" className="shell section">
      <div className="download-stage">
        <GlassCard className="download-box">
          <div>
            <h2>Download AgMail</h2>
            <p className="install-note"><ChromeIcon size={17} /> Desktop Chrome <span>·</span> v{extensionVersion} <span>·</span> ZIP, 224 KB</p>
          </div>
          <div className="hero-actions">
            <ActionLink href={downloadUrl} primary download><DownloadIcon size={19} /> Download ZIP</ActionLink>
            <ActionLink href="#docs">Setup guide</ActionLink>
          </div>
        </GlassCard>
      </div>
      <nav className="guide-links" aria-label="Resources">
        <a href="#privacy">Privacy</a><a href="#demo">Examples</a><a href="#support">Support</a>
      </nav>
      <div className="details" id="docs">
        <h2>Setup guide</h2>
        <ol>
          <li>Unzip AgMail and keep the folder on your computer.</li>
          <li>Open <code>chrome://extensions</code> in desktop Chrome. Turn on <strong>Developer mode</strong>, choose <strong>Load unpacked</strong> and select the folder containing <code>manifest.json</code>.</li>
          <li>Open your Gmail or Outlook inbox and choose AgMail from Chrome’s Extensions menu. You’ll see three messages at a time from the active tab. Use the arrows to move through the loaded list.</li>
          <li>To check a Gmail message, open it and choose <strong>Show in Gmail</strong>. AgMail briefly highlights the last expanded message and shows its text and HTML element count. Choose <strong>Refresh</strong> after expanding a different message.</li>
          <li>Choose <strong>On device</strong> for local AI or <strong>Shared AI</strong> for the hosted service. AgMail remembers your choice. For local setup on Mac or Linux, see Support below.</li>
          <li>Select inbox excerpts or check <strong>Include message text</strong>. Long messages are split into sections. Select one section at a time. Choose a summary, <strong>To-do list</strong> or <strong>Draft reply</strong>. A draft uses the first selection. Review and copy the result before sending it yourself.</li>
          <li>For the full agent, add your own Anthropic key in <strong>Settings → API &amp; Privacy</strong> and save. Your provider may charge for usage.</li>
        </ol>
      </div>
      <div className="details" id="privacy">
        <h3>Permissions and privacy</h3>
        <div>
          <p>Previews and highlighting stay in Chrome. On device uses a local Ollama model and keeps your request and mail on your computer. Shared AI sends your request and selected excerpts or the displayed subject and message text through AgMail to us.nbwcode.top. HTML stays in Chrome. The shared service has a usage limit and cannot send or edit mail. Privacy mode disables previews.</p>
          <p>The extension requests access to read and change data on all sites for browser automation. AgMail stores settings, your personal key and processed mail in your Chrome profile. AI tasks in the full agent send relevant content to the provider you configure.</p>
        </div>
      </div>
      <div className="details" id="support">
        <h3>Support</h3>
        <div>
          <p>To use local AI, install Ollama and run <code>ollama pull qwen2.5:3b</code> once. Choose <strong>On device</strong> and try a task. If setup is needed, expand <strong>Set up Ollama on this device</strong> and run the start command in a terminal. Keep it open while using AgMail.</p>
          <p>If the shared service runs out of credit, choose <strong>On device</strong> or use a personal Anthropic key in <strong>Settings → API &amp; Privacy</strong>. AgMail never switches a local request to Shared AI automatically.</p>
          <p>If your inbox is missing, open the message list and choose Refresh in the panel. If Chrome reports a missing manifest, check that you selected the unzipped folder containing <code>manifest.json</code>.</p>
          <p>For more help, visit <a href="https://www.hisimon.pro/contact">Simon’s contact page</a>. Keep API keys and private messages out of support requests.</p>
        </div>
      </div>
    </section>
  );
}
