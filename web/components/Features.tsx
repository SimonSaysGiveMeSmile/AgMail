'use client';

import { useState } from 'react';
import GlassCard from './GlassCard';
import { TagIcon, ClipboardIcon, PenIcon, CalendarIcon, BoltIcon, FilterIcon, SparklesIcon } from './Icons';

const examples = [
  {
    Icon: ClipboardIcon, title: 'Daily brief', sender: 'Alice Lee', initials: 'AL', tone: 'lilac',
    subject: 'Three updates for Thursday',
    message: 'We’ve booked the venue and the guest list is final. Can you send the headcount to catering by noon?',
    result: 'Send catering the headcount by noon. The venue and guest list are confirmed.',
  },
  {
    Icon: TagIcon, title: 'Smart sort', sender: 'Maya Chen', initials: 'MC', tone: 'peach',
    subject: 'Can you approve the proof?',
    message: 'The new cover is ready. We need your sign-off before the printer closes at 4 pm today.',
    result: 'Action required. Review and approve the cover by 4 pm today.',
  },
  {
    Icon: PenIcon, title: 'Draft reply', sender: 'Jon Kim', initials: 'JK', tone: 'aqua',
    subject: 'Updated proposal',
    message: 'Could you review the attached proposal and send me your feedback by Friday?',
    result: 'Hi Jon, thanks for sending the update. I’ll review the proposal and get you my notes by Friday.',
  },
  {
    Icon: CalendarIcon, title: 'Schedule', sender: 'Maya Chen', initials: 'MC', tone: 'peach',
    subject: 'Design review',
    message: 'Can we meet for 30 minutes on Tuesday at 2 pm Pacific to review the launch designs?',
    result: 'Suggested meeting for Tuesday, 2–2:30 pm Pacific. Confirm with Maya before adding it to your calendar.',
  },
  {
    Icon: BoltIcon, title: 'Automate', sender: 'Jon Kim', initials: 'JK', tone: 'aqua',
    subject: 'Weekly planning',
    message: 'It would help to have the unread project updates grouped by team for our Monday meeting.',
    result: 'Suggested workflow for Monday mornings. Find unread project updates and prepare a short brief for each team.',
  },
  {
    Icon: FilterIcon, title: 'Filter noise', sender: 'North Studio', initials: 'NS', tone: 'lilac',
    subject: 'Last chance for 15% off',
    message: 'Save on our spring collection before the sale ends tonight.',
    result: 'Promotion. Leave this message out of the daily brief.',
  },
];

export default function Features() {
  const [active, setActive] = useState(0);
  const item = examples[active];
  return (
    <section id="features" className="shell section">
      <div id="demo" className="demo-layout">
        <div>
          <h2>See what AgMail does.</h2>
          <p className="lede">Pick a task to explore a sample message.</p>
          <div className="tasks">
            {examples.map(({ Icon, title }, i) => (
              <button type="button" key={title} aria-pressed={i === active} aria-controls="example"
                className="feature-card" onClick={() => setActive(i)}>
                <Icon size={18} />{title}
              </button>
            ))}
          </div>
        </div>
        <div className="demo-stage">
          <GlassCard className="example-card">
            <div id="example" aria-live="polite" aria-atomic="true">
              <div className="sample-author">
                <span className={'avatar ' + item.tone}>{item.initials}</span>{item.sender}
              </div>
              <h3>{item.subject}</h3>
              <p>{item.message}</p>
              <div className="example-answer">
                <h3><SparklesIcon size={20} />{item.title}</h3>
                <p>{item.result}</p>
              </div>
            </div>
          </GlassCard>
        </div>
      </div>
    </section>
  );
}
