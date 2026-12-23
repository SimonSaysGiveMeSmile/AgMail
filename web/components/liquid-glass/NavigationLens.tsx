'use client';

import { Glass } from '@samasante/liquid-glass';
import { useEffect, useRef, useState } from 'react';
import { liveGlassOptics, glassPreferences, usesPixelGlass } from './optics';
import { useGlassPerformance } from './useGlassPerformance';

/** Filter the live backdrop directly. Never replay a copied page on scroll. */
export default function NavigationLens() {
  const layer = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [nativeRefraction, setNativeRefraction] = useState(false);
  const [radius, setRadius] = useState(46);
  const { paused } = useGlassPerformance();
  const active = enabled && !paused;

  useEffect(() => {
    const surface = layer.current?.parentElement;
    if (!surface?.closest('[data-liquid-glass-page]')) return;
    const preference = matchMedia(glassPreferences);
    const update = () => setEnabled(!preference.matches);
    const measure = () => setRadius(Math.min(surface.clientHeight, surface.clientWidth) / 2);
    setNativeRefraction(usesPixelGlass());
    update(); measure();
    const resize = new ResizeObserver(measure);
    resize.observe(surface);
    preference.addEventListener('change', update);
    return () => { resize.disconnect(); preference.removeEventListener('change', update); };
  }, []);

  return (
    <div ref={layer} data-liquid-glass-page-layer="" data-liquid-glass-page-ready={active ? '' : undefined}
      data-glass-mode={active ? nativeRefraction ? 'native-refraction' : 'native-tint' : 'css'}
      className="liquid-glass-navigation-optics" aria-hidden="true" inert>
      {active && (nativeRefraction
        ? <Glass radius={radius} optics={liveGlassOptics} className="hios-live-glass"
            style={{ position: 'absolute', inset: 0, borderRadius: 'inherit' }}><span /></Glass>
        : <div className="hios-live-tint" />)}
      <div className="liquid-glass-navigation-tint" />
    </div>
  );
}
