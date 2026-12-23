import Image from 'next/image';
import { downloadUrl, navigation } from './links';

export default function Footer() {
  return (
    <footer className="shell">
      <div className="footer-main">
        <a href="#top" className="brand">
          <Image src="/icons/icon48.png" alt="" width={36} height={36} className="nav-logo-icon" unoptimized /> AgMail
        </a>
        <nav aria-label="Footer">
          {[...navigation,
            { name: 'Examples', href: '#demo' },
            { name: 'Setup guide', href: '#docs' },
            { name: 'Privacy', href: '#privacy' },
            { name: 'Support', href: '#support' },
          ].map(({ name, href }) => <a key={href} href={href}>{name}</a>)}
        </nav>
        <a href={downloadUrl} download className="action secondary">Download ZIP</a>
      </div>
      <div className="credits">
        <a className="byline" href="https://github.com/SimonSaysGiveMeSmile">
          Made with <svg width="15" height="15" viewBox="0 0 24 24" role="img" aria-label="love"><path fill="#ec5269" d="M12 21 3 12C-4 4 6-2 12 5c6-7 16-1 9 7z"/></svg> by Simon
        </a>
        <a href="https://github.com/SimonSaysGiveMeSmile/AgMail">GitHub repository</a>
        <a href="https://www.hisimon.pro/projects">More projects by Simon Tian</a>
      </div>
    </footer>
  );
}
