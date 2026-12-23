/**
 * Theme utility for managing dark/light mode and accent colors
 */

export type ThemeMode = 'light' | 'dark' | 'auto';

export interface ThemeColors {
  primary: string;
  primaryHover: string;
  background: string;
  surface: string;
  surfaceElevated: string;
  cardBg: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  success: string;
  warning: string;
  error: string;
  accent: string;
}

export interface ColorPreset {
  id: string;
  name: string;
  color: string;
  description?: string;
}

// Predefined color presets matching the dashboard design
export const COLOR_PRESETS: ColorPreset[] = [
  { id: 'agmail', name: 'AgMail', color: '#4454e5', description: 'AgMail blue' },
  { id: 'gold', name: 'Gold', color: '#d4af37', description: 'Classic & Elegant' },
  { id: 'cyan', name: 'Cyan', color: '#06b6d4', description: 'Cool & Modern' },
  { id: 'blue', name: 'Blue', color: '#3b82f6', description: 'Professional' },
  { id: 'orange', name: 'Orange', color: '#f59e0b', description: 'Warm & Energetic' },
  { id: 'green', name: 'Green', color: '#10b981', description: 'Fresh & Natural' },
  { id: 'purple', name: 'Purple', color: '#8b5cf6', description: 'Creative' },
  { id: 'pink', name: 'Pink', color: '#ec4899', description: 'Vibrant' },
  { id: 'red', name: 'Red', color: '#ef4444', description: 'Bold & Powerful' },
];

/**
 * Extract accent color from the current page
 */
export async function detectPageAccentColor(): Promise<string> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab.id) return '#4454e5';

    // Try to get computed styles from the page
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        // Try to find accent color from common sources
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
          return metaTheme.getAttribute('content') || null;
        }

        // Try to get from CSS variables
        const root = getComputedStyle(document.documentElement);
        const accent = root.getPropertyValue('--accent-color') || 
                      root.getPropertyValue('--primary-color') ||
                      root.getPropertyValue('--brand-color');
        
        if (accent && accent.trim()) {
          return accent.trim();
        }

        // Try to get from common email providers
        if (window.location.hostname.includes('gmail.com')) {
          return '#ea4335'; // Gmail red
        }
        if (window.location.hostname.includes('outlook')) {
          return '#0078d4'; // Outlook blue
        }

        return null;
      },
    });

    const color = results[0]?.result;
    return color && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#4454e5';
  } catch (error) {
    console.error('Error detecting accent color:', error);
    return '#4454e5'; // AgMail blue
  }
}

/**
 * Generate theme colors based on mode and accent color
 */
export function generateThemeColors(mode: 'light' | 'dark', accentColor: string): ThemeColors {
  const isDark = mode === 'dark';
  
  // Parse accent color
  const accent = accentColor || '#4454e5';
  
  // Generate primary colors from accent
  const primary = accent;
  const primaryHover = adjustBrightness(accent, isDark ? 15 : -10);

  if (isDark) {
    return {
      primary,
      primaryHover,
      background: '#090e1d',
      surface: '#111a30',
      surfaceElevated: '#1b2540',
      cardBg: 'rgba(23, 34, 63, 0.6)',
      border: 'rgba(255, 255, 255, 0.06)',
      textPrimary: '#f5f7ff',
      textSecondary: 'rgba(255, 255, 255, 0.65)',
      textTertiary: 'rgba(255, 255, 255, 0.45)',
      success: '#10b981',
      warning: '#f59e0b',
      error: '#ef4444',
      accent,
    };
  } else {
    return {
      primary,
      primaryHover,
      background: '#f8faff',
      surface: '#ffffff',
      surfaceElevated: '#ffffff',
      cardBg: 'rgba(255, 255, 255, 0.7)',
      border: 'rgba(0, 0, 0, 0.06)',
      textPrimary: '#111932',
      textSecondary: '#4c5975',
      textTertiary: '#999999',
      success: '#10b981',
      warning: '#f59e0b',
      error: '#ef4444',
      accent,
    };
  }
}

/**
 * Adjust brightness of a hex color
 */
function adjustBrightness(hex: string, percent: number): string {
  const num = parseInt(hex.replace('#', ''), 16);
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, Math.max(0, (num >> 16) + amt));
  const G = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
  const B = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
  return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
}

/**
 * Apply theme to document
 */
export function applyTheme(colors: ThemeColors, mode: 'light' | 'dark') {
  const root = document.documentElement;
  
  root.style.setProperty('--theme-primary', colors.primary);
  root.style.setProperty('--theme-primary-hover', colors.primaryHover);
  root.style.setProperty('--theme-background', colors.background);
  root.style.setProperty('--theme-surface', colors.surface);
  root.style.setProperty('--theme-surface-elevated', colors.surfaceElevated);
  root.style.setProperty('--theme-card-bg', colors.cardBg);
  root.style.setProperty('--theme-border', colors.border);
  root.style.setProperty('--theme-text-primary', colors.textPrimary);
  root.style.setProperty('--theme-text-secondary', colors.textSecondary);
  root.style.setProperty('--theme-text-tertiary', colors.textTertiary);
  root.style.setProperty('--theme-success', colors.success);
  root.style.setProperty('--theme-warning', colors.warning);
  root.style.setProperty('--theme-error', colors.error);
  root.style.setProperty('--theme-accent', colors.accent);
  
  root.setAttribute('data-theme', mode);
  document.body.classList.toggle('dark-mode', mode === 'dark');
}

/**
 * Get saved color preset
 */
export async function getColorPreset(): Promise<string> {
  try {
    const result = await chrome.storage.local.get('color_preset');
    return (result.color_preset as string) || '#4454e5';
  } catch {
    return '#4454e5';
  }
}

/**
 * Save color preset
 */
export async function saveColorPreset(color: string): Promise<void> {
  try {
    await chrome.storage.local.set({ color_preset: color });
  } catch (error) {
    console.error('Error saving color preset:', error);
  }
}

/**
 * Get stored theme preference
 */
export async function getThemePreference(): Promise<ThemeMode> {
  try {
    const result = await chrome.storage.local.get('theme_mode');
    return (result.theme_mode as ThemeMode) || 'auto';
  } catch {
    return 'auto';
  }
}

/**
 * Save theme preference
 */
export async function saveThemePreference(mode: ThemeMode): Promise<void> {
  try {
    await chrome.storage.local.set({ theme_mode: mode });
  } catch (error) {
    console.error('Error saving theme preference:', error);
  }
}

/**
 * Get effective theme mode (resolves 'auto' to light or dark)
 */
export function getEffectiveThemeMode(preference: ThemeMode): 'light' | 'dark' {
  if (preference === 'auto') {
    // Check system preference
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }
  return preference;
}

/**
 * Update extension icon based on theme mode
 * Note: Logos are white by default, black only on white backgrounds (light mode)
 * Chrome extension icons are PNG files, so CSS filters don't apply.
 * For true white icons in dark mode, white versions of the PNG files would be needed.
 * 
 * This function should only be called from the background script context.
 * @param mode - Theme mode (currently unused but kept for future icon variants)
 */
export async function updateExtensionIcon(_mode: 'light' | 'dark'): Promise<void> {
  try {
    if (typeof chrome === 'undefined' || !chrome.action) {
      return; // Not in extension context
    }

    // chrome.action.setIcon() expects relative paths from the extension root
    const iconPaths = {
      16: 'icons/icon16.png',
      32: 'icons/icon32.png',
      48: 'icons/icon48.png',
      128: 'icons/icon128.png',
    };

    // Extension icons are PNG files, so we can't use CSS filters
    // The current icons will be used for both modes
    // To have white icons in dark mode, white versions of the PNG files would be needed
    await chrome.action.setIcon({
      path: iconPaths,
    });
  } catch (error) {
    console.error('Error updating extension icon:', error);
    // Silently fail - icons may not be available during development
  }
}

/**
 * Initialize theme system
 */
export async function initializeTheme(): Promise<{ mode: 'light' | 'dark'; colors: ThemeColors }> {
  const preference = await getThemePreference();
  const mode = getEffectiveThemeMode(preference);
  const accentColor = await getColorPreset();
  const colors = generateThemeColors(mode, accentColor);
  
  applyTheme(colors, mode);
  
  // Extension icon update is handled by background script via storage listener
  // Don't call updateExtensionIcon here as it may not be available in UI contexts
  
  // Listen for system theme changes
  if (preference === 'auto' && window.matchMedia) {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', async () => {
      const newMode = getEffectiveThemeMode(preference);
      const newColors = generateThemeColors(newMode, accentColor);
      applyTheme(newColors, newMode);
      // Extension icon update is handled by background script via storage listener
    });
  }
  
  return { mode, colors };
}

