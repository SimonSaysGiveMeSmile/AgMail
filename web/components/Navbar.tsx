import Image from 'next/image';
import ThemeToggle from './ThemeToggle';
import NavigationLens from './liquid-glass/NavigationLens';
import { navigation } from './links';

export default function Navbar() {
  return (
    <nav aria-label="Main" data-liquid-glass-navigation="" className="site-nav">
      <div className="liquid-glass-navigation-surface">
        <NavigationLens />
        <div className="nav-inner">
          <a href="#top" className="brand">
            <Image src="/icons/icon48.png" alt="" className="nav-logo-icon" width={36} height={36} unoptimized />
            AgMail
          </a>
          <div className="nav-links">
            {navigation.map(({ name, href }) => <a key={href} href={href}>{name}</a>)}
          </div>
          <ThemeToggle />
        </div>
      </div>
    </nav>
  );
}
