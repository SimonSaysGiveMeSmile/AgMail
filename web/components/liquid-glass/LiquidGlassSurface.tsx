'use client';

import { useState, type HTMLAttributes } from 'react';
import GlassBackdrop from './GlassBackdrop';

/** Standalone entry point for new websites. Import the companion material CSS. */
export default function LiquidGlassSurface({ children, style, ...props }: HTMLAttributes<HTMLDivElement>) {
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  return <div {...props} style={{ borderRadius: 24, ...style }} ref={setSurface} data-liquid-glass-surface="">
    {surface && <GlassBackdrop surface={surface} />}
    {children}
  </div>;
}
