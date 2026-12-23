'use client';

import { useState } from 'react';
import { MailIcon, CalendarIcon, GlobeIcon, SettingsIcon } from './Icons';

const workflows = [
  { title: 'Email', Icon: MailIcon, steps: ['Group new mail by topic', 'Find deadlines and requests', 'Prepare a daily brief'] },
  { title: 'Meetings', Icon: CalendarIcon, steps: ['Find a meeting request', 'Check the suggested time', 'Review the calendar invite'] },
  { title: 'Browser', Icon: GlobeIcon, steps: ['Open a project page', 'Collect relevant details', 'Turn them into a draft'] },
  { title: 'Custom', Icon: SettingsIcon, steps: ['Describe a recurring task', 'Choose when it should run', 'Review the results'] },
];

export default function Workflows() {
  const [active, setActive] = useState(0);
  return (
    <section className="shell section workflows" id="workflows">
      <h2>Workflows for recurring tasks.</h2>
      <p className="lede">Explore examples from the full agent.</p>
      <div className="workflow-controls">
        {workflows.map(({ Icon, title }, i) => (
          <button type="button" key={title} className="category-button"
            aria-label={title + ' workflows'} aria-pressed={active === i} onClick={() => setActive(i)}>
            <Icon size={17} /> {title}
          </button>
        ))}
      </div>
      <ol className="workflow-steps" aria-live="polite" aria-atomic="true">
        {workflows[active].steps.map(step => <li key={step}>{step}</li>)}
      </ol>
    </section>
  );
}
