import ActionLink from './ActionLink';
import { downloadUrl } from './links';
import { ChromeIcon, DownloadIcon, SparklesIcon } from './Icons';
import GlassCard from './GlassCard';

// The letter and the folds share the same coordinate system at every width.
function BriefEnvelope() {
  return (
    <div className="post" role="group" aria-label="A sample AgMail brief">
      <div className="envelope">
        <svg viewBox="0 0 500 500" className="fold" aria-hidden="true">
          <defs>
            <linearGradient id="inside" x1="0" x2=".35" y1="0" y2=".86">
              <stop stopColor="#82b4ff" />
              <stop offset=".4" stopColor="#6184fb" />
              <stop offset="1" stopColor="#293cac" />
            </linearGradient>
          </defs>
          <path d="M12 246 Q12 231 26 219 L229 79 Q250 64 271 79 L474 219 Q488 231 488 246 V438 Q488 465 461 465 H39 Q12 465 12 438Z" fill="url(#inside)" />
        </svg>

        <div className="paper-back" />
        <div className="letter">
          <div className="letter-title">
            <strong>Inbox</strong><span>Today</span>
          </div>
          {[
            ['MC', 'Maya Chen', 'Print proof', '9:42', 'peach'],
            ['JK', 'Jon Kim', 'Design review', '9:18', 'aqua'],
            ['AL', 'Alice Lee', 'Venue booked', '8:55', 'lilac'],
          ].map(([initials, name, subject, time, tone]) => (
            <div key={name} className="letter-line">
              <span className={'avatar ' + tone}>{initials}</span>
              <div><strong>{name}</strong><p>{subject}</p></div>
              <span className="letter-time">{time}</span>
            </div>
          ))}
        </div>

        <svg viewBox="0 0 500 500" className="fold" aria-hidden="true">
          <defs>
            <linearGradient id="left" x1=".17" x2=".86" y1="0" y2="1">
              <stop stopColor="#8bc4ff"/><stop offset=".5" stopColor="#5783ff"/><stop offset="1" stopColor="#3952df"/>
            </linearGradient>
            <linearGradient id="right" x1=".8" x2=".12" y1="0" y2="1">
              <stop stopColor="#9cbeff"/><stop offset=".52" stopColor="#7285ff"/><stop offset="1" stopColor="#494be0"/>
            </linearGradient>
            <linearGradient id="bottom" x1=".25" x2=".6" y1="0" y2="1">
              <stop stopColor="#90baff"/><stop offset=".35" stopColor="#628cff"/><stop offset="1" stopColor="#4855e9"/>
            </linearGradient>
            <linearGradient id="edge">
              <stop stopColor="#8fc1ff"/><stop offset=".5" stopColor="#e7f6ff"/><stop offset="1" stopColor="#879eff"/>
            </linearGradient>
          </defs>
          <path fill="url(#left)" d="M13 237 Q8 263 12 437 Q12 465 39 465 H461 Z"/>
          <path fill="url(#right)" d="M487 237 Q492 263 488 437 Q488 465 461 465 H39 Z"/>
          <path fill="none" stroke="#c7e3ff" strokeWidth="1.8" d="M13 237 210 337 M487 237 290 337"/>
          <path className="bottom-flap" fill="url(#bottom)" d="M18 455 224 329 Q250 313 276 329 L482 455 Q476 465 461 465 H39 Q24 465 18 455"/>
          <path fill="none" stroke="url(#edge)" strokeWidth="1.8" d="M19 455 224 329 Q250 313 276 329 L481 455"/>
        </svg>
      </div>
      <div className="brief-note">
        <GlassCard className="brief-content">
          <span className="spark"><SparklesIcon size={23} /></span>
          <div>
            <strong>Daily brief</strong>
            <p>Approve Maya’s proof by 4 pm. Confirm Tuesday’s review with Jon.</p>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

export default function Hero() {
  return (
    <section className="hero">
      <div className="shell hero-layout">
        <div className="hero-copy">
          <h1>Your inbox,<br />distilled.</h1>
          <p className="hero-subtitle">Get a daily brief, a to-do list, and draft replies from your Gmail or Outlook inbox.</p>
          <div className="hero-actions">
            <ActionLink primary href={downloadUrl} download>
              <DownloadIcon size={19} /> Download ZIP
            </ActionLink>
            <ActionLink href="#demo">
              <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5 4.3Q5 2 7 3.2L17 9Q18.5 10 17 11L7 16.8Q5 18 5 15.7Z"/></svg>
              See examples
            </ActionLink>
          </div>
          <p className="install-note"><ChromeIcon size={16} /> Desktop Chrome <span>·</span> <a href="#docs">Installation guide</a></p>
        </div>
        <BriefEnvelope />
      </div>
    </section>
  );
}
