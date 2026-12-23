import { ChromeIcon, ClipboardIcon, MailIcon } from './Icons';

const steps = [
  { Icon: ChromeIcon, title: 'Load in Chrome', text: 'Unzip the extension, enable Developer mode and load the folder.' },
  { Icon: ClipboardIcon, title: 'Open your inbox', text: 'Open Gmail or Outlook in Chrome. Click AgMail to see messages from the active tab.' },
  { Icon: MailIcon, title: 'Choose a task', text: 'Select messages for a daily brief, an action list, or a draft reply. Start without a personal key.' },
];

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="shell section process">
      <h2>How it works</h2>
      <ol>
        {steps.map(({ Icon, title, text }) => (
          <li key={title}>
            <Icon size={24} />
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
