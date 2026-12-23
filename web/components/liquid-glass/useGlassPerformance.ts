'use client';

import { useSyncExternalStore } from 'react';

// Start conservatively during hydration; desktop optics opt in once the real
// input/viewport query is known. Phones never build a scene just to discard it.
const initial = { mobile: true, hidden: false };
let snapshot = initial;
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

/** A stable rendering mode, shared by all surfaces. Phones use CSS materials
 * throughout the interaction instead of rebuilding SVG maps after each swipe. */
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    const mobile = matchMedia('(hover: none) and (pointer: coarse), (max-width: 767px)');
    const publish = () => {
      const next = { mobile: mobile.matches, hidden: document.hidden };
      if (next.mobile === snapshot.mobile && next.hidden === snapshot.hidden) return;
      snapshot = next;
      listeners.forEach(notify => notify());
    };
    publish();
    document.addEventListener('visibilitychange', publish);
    mobile.addEventListener('change', publish);
    stop = () => {
      document.removeEventListener('visibilitychange', publish);
      mobile.removeEventListener('change', publish);
      snapshot = initial;
    };
  }
  return () => { listeners.delete(listener); if (!listeners.size) { stop?.(); stop = undefined; } };
}

export function useGlassPerformance() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => initial);
  return { ...state, paused: state.mobile || state.hidden };
}
