'use client';

import { Glass } from '@samasante/liquid-glass';
import { useEffect, useState } from 'react';
import { liveGlassOptics, glassPreferences, usesPixelGlass } from './optics';
import { useGlassPerformance } from './useGlassPerformance';

/** Live backdrop material. No sampled ancestor paint, copied content or scroll loop. */
export default function GlassBackdrop({ surface }: { surface: HTMLElement }) {
  const [visible, setVisible] = useState(false);
  const [seen, setSeen] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [nativeRefraction, setNativeRefraction] = useState(false);
  const [radius, setRadius] = useState(14);
  const { paused } = useGlassPerformance();
  const mounted = seen && enabled && !paused;

  useEffect(() => {
    if (paused) return;
    const preference = matchMedia(glassPreferences);
    const update = () => setEnabled(!preference.matches);
    const measure = () => {
      const corner = getComputedStyle(surface).borderTopLeftRadius;
      const requested = parseFloat(corner) * (corner.includes('%') ? Math.min(surface.clientWidth, surface.clientHeight) / 100 : 1);
      setRadius(Math.min(requested || 0, surface.clientWidth / 2, surface.clientHeight / 2));
    };
    // Plain reading cards do not need an SVG lens over a nearly uniform canvas.
    // Explicit image stages can opt in; normal cards keep a clear, faint tint.
    const refract = usesPixelGlass() && !!surface.closest('[data-liquid-glass-stage]');
    update(); measure();
    const observer = new IntersectionObserver(entries => {
      const next = entries[0].isIntersecting;
      setVisible(next);
      if (next) { setNativeRefraction(refract); setSeen(true); }
    }, { rootMargin: '80px' });
    const resize = new ResizeObserver(measure);
    observer.observe(surface); resize.observe(surface);
    preference.addEventListener('change', update);
    return () => { observer.disconnect(); resize.disconnect(); preference.removeEventListener('change', update); };
  }, [surface, paused]);

  return (
    <div className="liquid-glass-optics" data-liquid-glass-layer=""
      data-liquid-glass-ready={mounted && visible ? '' : undefined}
      data-glass-mode={mounted ? nativeRefraction ? 'native-refraction' : 'native-tint' : 'css'}
      aria-hidden="true" inert>
      {mounted && (nativeRefraction
        ? <Glass radius={radius} optics={liveGlassOptics} className="hios-live-glass"
            style={{ position: 'absolute', inset: 0, borderRadius: 'inherit' }}><span /></Glass>
        : <div className="hios-live-tint" />)}
      <div className="liquid-glass-tint" />
    </div>
  );
}
