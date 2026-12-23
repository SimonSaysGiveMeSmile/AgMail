import type { ReactNode } from 'react';
import LiquidGlassSurface from './liquid-glass/LiquidGlassSurface';

export default function GlassCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <LiquidGlassSurface className={`glass-card ${className}`}>
      {children}
    </LiquidGlassSurface>
  );
}
