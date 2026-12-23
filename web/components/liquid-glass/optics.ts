import type { GlassOptics } from '@samasante/liquid-glass';

/** HiOS material shape; the live path uses one displacement pass. */
export const glassOptics: Partial<GlassOptics> = {
  strength: 0.085, depth: 0.65, curvature: 0.5,
  bend: 0.65, bendWidth: 0.2, dispersion: 0.18,
  frost: 2.5, brightness: 0, sheen: 0.08, sheenWidth: 1, glow: 0,
};
export const chromiumGlassOptics = { ...glassOptics, strength: 0.055 };
// Keep the live backdrop detailed. The narrow bend band produced a raised,
// rippling edge; CSS already clips the continuous map to the host's radius.
// Refraction provides the glass shape; the CSS tint supplies a faint hue.
// No frost or saturation boost obscures the live backdrop.
export const liveGlassOptics = {
  ...chromiumGlassOptics, strength: 0.035, frost: 0, saturate: 1,
  bend: 0, clipToShape: false,
  dispersion: 0, specular: 0, sheen: 0, mapSize: 1024,
};
export const glassPreferences = '(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)';
export function usesPixelGlass() {
  return /Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent) && !/CriOS|EdgiOS|OPiOS/.test(navigator.userAgent);
}
