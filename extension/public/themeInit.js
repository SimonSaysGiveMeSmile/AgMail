// Initialize theme immediately to prevent black screen
(function() {
  const root = document.documentElement;
  
  // Set default light theme colors immediately
  root.style.setProperty('--theme-primary', '#4454e5');
  root.style.setProperty('--theme-primary-hover', '#3543c3');
  root.style.setProperty('--theme-background', '#f8faff');
  root.style.setProperty('--theme-surface', '#ffffff');
  root.style.setProperty('--theme-surface-elevated', '#ffffff');
  root.style.setProperty('--theme-card-bg', 'rgba(255, 255, 255, 0.75)');
  root.style.setProperty('--theme-border', 'rgba(0, 0, 0, 0.06)');
  root.style.setProperty('--theme-text-primary', '#111932');
  root.style.setProperty('--theme-text-secondary', '#4c5975');
  root.style.setProperty('--theme-text-tertiary', '#999999');
  root.style.setProperty('--theme-success', '#10b981');
  root.style.setProperty('--theme-warning', '#f59e0b');
  root.style.setProperty('--theme-error', '#ef4444');
  root.style.setProperty('--theme-accent', '#4454e5');
  
  root.setAttribute('data-theme', 'light');
  
  // Set body styles immediately
  if (document.body) {
    document.body.style.background = '#f8faff';
    document.body.style.color = '#111932';
  } else {
    document.addEventListener('DOMContentLoaded', function() {
      document.body.style.background = '#f8faff';
      document.body.style.color = '#111932';
    });
  }
  
  // Load actual theme preference asynchronously
  if (typeof chrome !== 'undefined' && chrome.storage) {
    chrome.storage.local.get(['theme_mode', 'color_preset'], function(result) {
      const preference = result.theme_mode || 'auto';
      const accentColor = result.color_preset || '#4454e5';
      
      let mode = 'light';
      if (preference === 'dark') {
        mode = 'dark';
      } else if (preference === 'auto' && window.matchMedia) {
        mode = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      
      const isDark = mode === 'dark';
      
      if (isDark) {
        root.style.setProperty('--theme-background', '#090e1d');
        root.style.setProperty('--theme-surface', '#111a30');
        root.style.setProperty('--theme-surface-elevated', '#1b2540');
        root.style.setProperty('--theme-card-bg', 'rgba(23, 34, 63, 0.6)');
        root.style.setProperty('--theme-border', 'rgba(255, 255, 255, 0.06)');
        root.style.setProperty('--theme-text-primary', '#f5f7ff');
        root.style.setProperty('--theme-text-secondary', 'rgba(255, 255, 255, 0.65)');
        root.style.setProperty('--theme-text-tertiary', 'rgba(255, 255, 255, 0.45)');
        if (document.body) {
          document.body.style.background = '#090e1d';
          document.body.style.color = '#f5f7ff';
        }
      }
      
      root.style.setProperty('--theme-primary', accentColor);
      root.style.setProperty('--theme-accent', accentColor);
      root.setAttribute('data-theme', mode);
      if (document.body) {
        document.body.classList.toggle('dark-mode', isDark);
      }
    });
  }
})();
