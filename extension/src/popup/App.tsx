import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Inbox,
  AlertCircle,
  CheckCircle,
  Clock,
  Settings,
  RefreshCw,
  Zap,
  TrendingUp,
  Moon,
  Sun,
  Mail,
} from 'lucide-react';
import './popup.css';
import { initializeTheme, getThemePreference, saveThemePreference, getEffectiveThemeMode, type ThemeMode } from '../utils/theme';

interface Status {
  isInitialized: boolean;
  isOnEmailPage: boolean;
  lastSync: string | null;
  emailCount: number;
  hasBrief: boolean;
  actionRequired: number;
}

const App: React.FC = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');
  const [themePreference, setThemePreference] = useState<ThemeMode>('auto');

  useEffect(() => {
    initializeTheme().then(({ mode }) => {
      setThemeMode(mode);
    });
    getThemePreference().then(setThemePreference);
    loadStatus();

    // Set up storage change listener for theme synchronization
    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName === 'local' && changes.theme_mode) {
        const newPreference = changes.theme_mode.newValue as ThemeMode;
        setThemePreference(newPreference);
        const mode = getEffectiveThemeMode(newPreference);
        setThemeMode(mode);
        // Re-apply theme
        (async () => {
          const themeUtils = await import('../utils/theme');
          const accentColor = await themeUtils.getColorPreset();
          const colors = themeUtils.generateThemeColors(mode, accentColor);
          themeUtils.applyTheme(colors, mode);
          // Extension icon update is handled by background script via storage listener
        })();
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const loadStatus = async () => {
    try {
      const response = await chrome.runtime.sendMessage({ action: 'GET_STATUS' });
      if (response.success) {
        setStatus(response.status);
      }
    } catch (error) {
      console.error('Error loading status:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleScanEmails = async () => {
    setScanning(true);
    try {
      await chrome.runtime.sendMessage({ action: 'SCAN_EMAILS' });
      await loadStatus();
    } catch (error) {
      console.error('Error scanning emails:', error);
    } finally {
      setScanning(false);
    }
  };

  const openOptions = () => {
    chrome.runtime.openOptionsPage();
  };

  const toggleTheme = async () => {
    const newPreference: ThemeMode = themePreference === 'dark' ? 'light' : themePreference === 'light' ? 'auto' : 'dark';
    setThemePreference(newPreference);
    await saveThemePreference(newPreference);
    const mode = getEffectiveThemeMode(newPreference);
    setThemeMode(mode);
    const { generateThemeColors, getColorPreset, applyTheme } = await import('../utils/theme');
    const accentColor = await getColorPreset();
    const colors = generateThemeColors(mode, accentColor);
    applyTheme(colors, mode);
    // Extension icon update is handled by background script via storage listener
  };

  if (loading) {
    return (
      <div className="popup-container">
        <div className="loading">
          <RefreshCw className="spin" size={32} />
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="popup-container">
      {/* Header */}
      <div className="header">
        <div className="header-content">
          <img src={chrome.runtime.getURL('icons/image.svg')} alt="AgMail" className="header-icon" />
          <h1>AgMail</h1>
        </div>
        <div className="header-actions">
          <button className="icon-button theme-toggle" onClick={toggleTheme} title="Toggle theme">
            {themeMode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button className="icon-button" onClick={openOptions} title="Settings">
            <Settings size={20} />
          </button>
        </div>
      </div>

      {/* Status Cards */}
      <div className="content">
        {!status?.isOnEmailPage && (
          <div className="alert alert-warning">
            <AlertCircle size={18} />
            <span>Please navigate to Gmail or Outlook to use AgMail</span>
          </div>
        )}

        {/* Quick Stats */}
        <div className="stats-grid">
          <div className="stat-card">
            <Inbox size={24} className="stat-icon" />
            <div className="stat-info">
              <div className="stat-value">{status?.emailCount || 0}</div>
              <div className="stat-label">Emails Processed</div>
            </div>
          </div>

          <div className="stat-card highlight">
            <AlertCircle size={24} className="stat-icon" />
            <div className="stat-info">
              <div className="stat-value">{status?.actionRequired || 0}</div>
              <div className="stat-label">Action Required</div>
            </div>
          </div>

          <div className="stat-card">
            <CheckCircle size={24} className="stat-icon" />
            <div className="stat-info">
              <div className="stat-value">{status?.hasBrief ? 'Yes' : 'No'}</div>
              <div className="stat-label">Daily Brief</div>
            </div>
          </div>

          <div className="stat-card">
            <Clock size={24} className="stat-icon" />
            <div className="stat-info">
              <div className="stat-value">
                {status?.lastSync
                  ? new Date(status.lastSync).toLocaleTimeString()
                  : 'Never'}
              </div>
              <div className="stat-label">Last Sync</div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="actions">
          <button
            className="button button-primary"
            onClick={handleScanEmails}
            disabled={scanning || !status?.isOnEmailPage}
          >
            {scanning ? (
              <>
                <RefreshCw className="spin" size={18} />
                Scanning...
              </>
            ) : (
              <>
                <RefreshCw size={18} />
                Scan Emails Now
              </>
            )}
          </button>
        </div>

        {/* Features */}
        <div className="features">
          <h3>What AgMail Does</h3>
          <ul>
            <li>
              <TrendingUp size={16} />
              <span>Auto-categorizes emails by intent</span>
            </li>
            <li>
              <Zap size={16} />
              <span>Filters spam and noise automatically</span>
            </li>
            <li>
              <Mail size={16} />
              <span>Generates daily brief summaries</span>
            </li>
            <li>
              <CheckCircle size={16} />
              <span>Drafts professional replies</span>
            </li>
          </ul>
        </div>

        {/* Footer */}
        <div className="footer">
          <p>Your inbox, distilled.</p>
        </div>
      </div>
    </div>
  );
};

// Mount the app
const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<App />);
}

