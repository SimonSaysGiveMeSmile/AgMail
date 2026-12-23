import type { ReactNode } from 'react';

type ActionLinkProps = {
  children: ReactNode;
  primary?: boolean;
  href: string;
  download?: boolean;
};

export default function ActionLink({ children, primary, href, download }: ActionLinkProps) {
  return (
    <a href={href} download={download} className={primary ? 'action primary' : 'action secondary'}>
      {children}
    </a>
  );
}
