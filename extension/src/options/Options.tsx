import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Save, AlertCircle, CheckCircle, Trash2, Moon, Sun, Palette, Plus, Edit2, FileText, Zap, Settings, Shield, Eye, EyeOff, Clock, Bell, BellOff, Play, Gauge } from 'lucide-react';
import './options.css';
import { StorageService } from '../utils/storage';
import { SpeedConfig, CONFIG, type SpeedMultiplier } from '../utils/config';
import type { UserPreferences, EmailTemplate } from '../types/email';
import type { Schedule, NotificationSettings, ScheduleFrequency, ScheduleAction } from '../types/schedule';
import { 
  initializeTheme, 
  getThemePreference, 
  saveThemePreference, 
  getEffectiveThemeMode, 
  getColorPreset,
  saveColorPreset,
  generateThemeColors,
  applyTheme,
  COLOR_PRESETS,
  type ThemeMode 
} from '../utils/theme';
import { TaskChatbot } from '../components/TaskChatbot';

type SettingsCategory = 'agent-tasks' | 'templates' | 'appearance' | 'api';

const Options: React.FC = () => {
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [apiKeys, setApiKeys] = useState<{ anthropicApiKey: string; browserUseApiKey: string; anthropicBaseUrl: string }>({
    anthropicApiKey: '',
    browserUseApiKey: '',
    anthropicBaseUrl: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');
  const [themePreference, setThemePreference] = useState<ThemeMode>('auto');
  const [selectedColor, setSelectedColor] = useState<string>('#4454e5');
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [editingTemplate, setEditingTemplate] = useState<EmailTemplate | null>(null);
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [activeCategory, setActiveCategory] = useState<SettingsCategory>('agent-tasks');
  const [privacyMode, setPrivacyMode] = useState<boolean>(false);
  
  // Scheduler state
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>({
    enabled: true,
    showOnSuccess: true,
    showOnFailure: true,
    showProgress: false,
    quietHoursEnabled: false,
  });

  // Execution speed state
  const [executionSpeed, setExecutionSpeed] = useState<SpeedMultiplier>(1);

  // Claude model state
  const [selectedModel, setSelectedModel] = useState<string>('claude-sonnet-4-5-20250929');

  useEffect(() => {
    initializeTheme().then(({ mode }) => {
      setThemeMode(mode);
    });
    getThemePreference().then(setThemePreference);
    getColorPreset().then(setSelectedColor);
    loadPreferences();

    // Set up storage change listener for theme synchronization
    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName === 'local' && changes.theme_mode) {
        const newPreference = changes.theme_mode.newValue as ThemeMode;
        setThemePreference(newPreference);
        const mode = getEffectiveThemeMode(newPreference);
        setThemeMode(mode);
        // Re-apply theme
        (async () => {
          const accentColor = await getColorPreset();
          const colors = generateThemeColors(mode, accentColor);
          applyTheme(colors, mode);
        })();
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const loadPreferences = async () => {
    try {
      const prefs = await StorageService.getPreferences();
      if (prefs) {
        setPreferences(prefs);
      }
      
      // Load API keys
      const keys = await StorageService.getApiKeys();
      if (keys) {
        setApiKeys({
          anthropicApiKey: keys.anthropicApiKey || '',
          browserUseApiKey: keys.browserUseApiKey || '',
          anthropicBaseUrl: keys.anthropicBaseUrl || '',
        });
      }

      // Load email templates
      const loadedTemplates = await StorageService.getEmailTemplates();
      setTemplates(loadedTemplates);

      // Load privacy mode setting
      const stored = await chrome.storage.local.get(['privacyMode']);
      if (stored.privacyMode !== undefined) {
        setPrivacyMode(stored.privacyMode);
      }

      // Load schedules
      const loadedSchedules = await StorageService.getSchedules();
      setSchedules(loadedSchedules);

      // Load notification settings
      const loadedNotificationSettings = await StorageService.getNotificationSettings();
      setNotificationSettings(loadedNotificationSettings);

      // Load execution speed
      const loadedSpeed = await StorageService.getExecutionSpeed();
      setExecutionSpeed(loadedSpeed);

      // Load Claude model
      const loadedModel = await StorageService.getClaudeModel();
      setSelectedModel(loadedModel);
    } catch (error) {
      console.error('Error loading preferences:', error);
      showMessage('error', 'Failed to load preferences');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!preferences) return;

    setSaving(true);
    try {
      await StorageService.savePreferences(preferences);
      await StorageService.saveApiKeys(apiKeys);
      await StorageService.saveEmailTemplates(templates);
      await StorageService.saveSchedules(schedules);
      await StorageService.saveNotificationSettings(notificationSettings);
      await StorageService.saveExecutionSpeed(executionSpeed);
      await StorageService.saveClaudeModel(selectedModel);
      await chrome.storage.local.set({ privacyMode });
      showMessage('success', 'Preferences saved successfully!');
      
      // Notify background script to reinitialize with new API keys and schedules
      chrome.runtime.sendMessage({ action: 'RELOAD_CONFIG' });
    } catch (error) {
      console.error('Error saving preferences:', error);
      showMessage('error', 'Failed to save preferences');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTemplate = () => {
    const newTemplate: EmailTemplate = {
      id: `template_${Date.now()}`,
      name: '',
      description: '',
      tone: 'WARM',
      template: '',
      variables: ['{{senderName}}', '{{subject}}', '{{emailBody}}', '{{context}}'],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    setEditingTemplate(newTemplate);
    setShowTemplateForm(true);
  };

  const handleEditTemplate = (template: EmailTemplate) => {
    setEditingTemplate({ ...template });
    setShowTemplateForm(true);
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (!confirm('Are you sure you want to delete this template?')) {
      return;
    }
    try {
      await StorageService.deleteEmailTemplate(templateId);
      setTemplates(templates.filter(t => t.id !== templateId));
      showMessage('success', 'Template deleted successfully');
    } catch (error) {
      console.error('Error deleting template:', error);
      showMessage('error', 'Failed to delete template');
    }
  };

  const handleSaveTemplate = async () => {
    if (!editingTemplate || !editingTemplate.name.trim() || !editingTemplate.template.trim()) {
      showMessage('error', 'Please fill in all required fields');
      return;
    }

    try {
      const updatedTemplates = editingTemplate.id && templates.find(t => t.id === editingTemplate.id)
        ? templates.map(t => t.id === editingTemplate.id ? { ...editingTemplate, updatedAt: new Date() } : t)
        : [...templates, { ...editingTemplate, createdAt: new Date(), updatedAt: new Date() }];
      
      setTemplates(updatedTemplates);
      await StorageService.saveEmailTemplates(updatedTemplates);
      setShowTemplateForm(false);
      setEditingTemplate(null);
      showMessage('success', 'Template saved successfully');
    } catch (error) {
      console.error('Error saving template:', error);
      showMessage('error', 'Failed to save template');
    }
  };

  const handleCancelTemplate = () => {
    setShowTemplateForm(false);
    setEditingTemplate(null);
  };

  // Schedule handlers
  const handleAddSchedule = () => {
    const newSchedule: Schedule = {
      id: `schedule_${Date.now()}`,
      name: '',
      description: '',
      frequency: 'DAILY',
      time: '08:00',
      action: 'SCAN_INBOX',
      parameters: {
        maxEmails: 50,
        applyLabels: false,
        notifyOnComplete: true,
      },
      enabled: true,
      runCount: 0,
      successCount: 0,
      failureCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    setEditingSchedule(newSchedule);
    setShowScheduleForm(true);
  };

  const handleEditSchedule = (schedule: Schedule) => {
    setEditingSchedule({ ...schedule });
    setShowScheduleForm(true);
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    if (!confirm('Are you sure you want to delete this schedule?')) {
      return;
    }
    try {
      await StorageService.deleteSchedule(scheduleId);
      setSchedules(schedules.filter(s => s.id !== scheduleId));
      showMessage('success', 'Schedule deleted successfully');
    } catch (error) {
      console.error('Error deleting schedule:', error);
      showMessage('error', 'Failed to delete schedule');
    }
  };

  const handleSaveSchedule = async () => {
    if (!editingSchedule || !editingSchedule.name.trim()) {
      showMessage('error', 'Please provide a schedule name');
      return;
    }

    try {
      const updatedSchedules = editingSchedule.id && schedules.find(s => s.id === editingSchedule.id)
        ? schedules.map(s => s.id === editingSchedule.id ? { ...editingSchedule, updatedAt: new Date() } : s)
        : [...schedules, { ...editingSchedule, createdAt: new Date(), updatedAt: new Date() }];
      
      setSchedules(updatedSchedules);
      await StorageService.saveSchedules(updatedSchedules);
      setShowScheduleForm(false);
      setEditingSchedule(null);
      showMessage('success', 'Schedule saved successfully');
      
      // Notify background to reload schedules
      chrome.runtime.sendMessage({ action: 'RELOAD_SCHEDULES' });
    } catch (error) {
      console.error('Error saving schedule:', error);
      showMessage('error', 'Failed to save schedule');
    }
  };

  const handleCancelSchedule = () => {
    setShowScheduleForm(false);
    setEditingSchedule(null);
  };

  const handleTaskCreated = async (schedule: Schedule) => {
    console.log('[Options] handleTaskCreated called with schedule:', schedule);
    try {
      console.log('[Options] Current schedules:', schedules);
      const updatedSchedules = [...schedules, schedule];
      console.log('[Options] Updated schedules:', updatedSchedules);
      
      setSchedules(updatedSchedules);
      console.log('[Options] Saving schedules to storage');
      await StorageService.saveSchedules(updatedSchedules);
      console.log('[Options] Schedules saved successfully');
      
      showMessage('success', 'Task created successfully!');
      
      // Notify background to reload schedules
      console.log('[Options] Sending RELOAD_SCHEDULES message to background');
      chrome.runtime.sendMessage({ action: 'RELOAD_SCHEDULES' }, (response) => {
        console.log('[Options] Background response:', response);
      });
    } catch (error) {
      console.error('[Options] Error creating task:', error);
      showMessage('error', 'Failed to create task');
    }
  };

  const handleToggleSchedule = async (scheduleId: string) => {
    try {
      const updatedSchedules = schedules.map(s => 
        s.id === scheduleId ? { ...s, enabled: !s.enabled, updatedAt: new Date() } : s
      );
      setSchedules(updatedSchedules);
      await StorageService.saveSchedules(updatedSchedules);
      
      // Notify background to reload schedules
      chrome.runtime.sendMessage({ action: 'RELOAD_SCHEDULES' });
    } catch (error) {
      console.error('Error toggling schedule:', error);
      showMessage('error', 'Failed to toggle schedule');
    }
  };

  const handleRunTaskInstantly = async (scheduleId: string) => {
    try {
      showMessage('success', 'Running task...');
      chrome.runtime.sendMessage({ 
        action: 'EXECUTE_SCHEDULE', 
        scheduleId,
        force: true // Allow execution even if disabled
      }, (response) => {
        if (response?.success) {
          showMessage('success', 'Task started successfully');
        } else {
          showMessage('error', 'Failed to start task');
        }
      });
    } catch (error) {
      console.error('Error running task instantly:', error);
      showMessage('error', 'Failed to run task');
    }
  };

  const handleClearData = async () => {
    if (!confirm('Are you sure you want to clear all data? This cannot be undone.')) {
      return;
    }

    try {
      await StorageService.clearAll();
      showMessage('success', 'All data cleared');
      setTimeout(() => window.location.reload(), 1500);
    } catch (error) {
      console.error('Error clearing data:', error);
      showMessage('error', 'Failed to clear data');
    }
  };

  const showMessage = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 3000);
  };

  const handleColorChange = async (color: string) => {
    setSelectedColor(color);
    await saveColorPreset(color);
    const colors = generateThemeColors(themeMode, color);
    applyTheme(colors, themeMode);
    showMessage('success', 'Color theme updated!');
  };

  if (loading) {
    return (
      <div className="options-container">
        <div className="loading">Loading...</div>
      </div>
    );
  }

  if (!preferences) {
    return (
      <div className="options-container">
        <div className="error">No preferences found</div>
      </div>
    );
  }

  const categories: Array<{ id: SettingsCategory; label: string; icon: React.ReactNode }> = [
    { id: 'agent-tasks', label: 'Agent Tasks', icon: <Zap size={24} /> },
    { id: 'templates', label: 'Templates', icon: <FileText size={24} /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette size={24} /> },
    { id: 'api', label: 'API & Privacy', icon: <Shield size={24} /> },
  ];

  const renderCategoryContent = () => {
    switch (activeCategory) {
      case 'agent-tasks':
        return (
          <>
            {/* Scheduler Interface */}
            <section className="settings-section">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <h2>
                  <Clock size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                  Automated Schedules
                </h2>
                <button className="button" onClick={handleAddSchedule} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Plus size={18} />
                  Manual Setup
                </button>
              </div>

              {/* Natural Language Input - Always Visible */}
              <div style={{ marginBottom: '24px' }}>
                <TaskChatbot onTaskCreated={handleTaskCreated} />
              </div>

              {showScheduleForm && editingSchedule && (
                <div className="schedule-form" style={{ 
                  background: 'var(--theme-surface)', 
                  padding: '24px', 
                  borderRadius: '12px', 
                  marginBottom: '24px',
                  border: '1px solid var(--theme-border)'
                }}>
                  <div className="form-group">
                    <label htmlFor="schedule-name">Schedule Name *</label>
                    <input
                      id="schedule-name"
                      type="text"
                      placeholder="e.g., Morning Inbox Scan"
                      value={editingSchedule.name}
                      onChange={(e) => setEditingSchedule({ ...editingSchedule, name: e.target.value })}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="schedule-description">Description</label>
                    <input
                      id="schedule-description"
                      type="text"
                      placeholder="Brief description of what this schedule does"
                      value={editingSchedule.description || ''}
                      onChange={(e) => setEditingSchedule({ ...editingSchedule, description: e.target.value })}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                    <div className="form-group">
                      <label htmlFor="schedule-frequency">Frequency</label>
                      <select
                        id="schedule-frequency"
                        value={editingSchedule.frequency}
                        onChange={(e) => setEditingSchedule({ ...editingSchedule, frequency: e.target.value as ScheduleFrequency })}
                      >
                        <option value="DAILY">Daily at specific time</option>
                        <option value="HOURLY">Every hour</option>
                        <option value="EVERY_30_MIN">Every 30 minutes</option>
                        <option value="EVERY_10_MIN">Every 10 minutes</option>
                      </select>
                    </div>

                    {(editingSchedule.frequency === 'DAILY' || editingSchedule.frequency === 'ONCE') && (
                      <div className="form-group">
                        <label htmlFor="schedule-time">Time</label>
                        <input
                          id="schedule-time"
                          type="time"
                          value={editingSchedule.time || '08:00'}
                          onChange={(e) => setEditingSchedule({ ...editingSchedule, time: e.target.value })}
                        />
                      </div>
                    )}
                  </div>

                  <div className="form-group">
                    <label htmlFor="schedule-action">Action</label>
                    <select
                      id="schedule-action"
                      value={editingSchedule.action}
                      onChange={(e) => setEditingSchedule({ ...editingSchedule, action: e.target.value as ScheduleAction })}
                    >
                      <option value="SCAN_INBOX">Scan & Categorize Inbox</option>
                      <option value="FILTER_SPAM">Filter Spam Emails</option>
                      <option value="GENERATE_BRIEF">Generate Daily Brief</option>
                      <option value="PROCESS_EMAILS">Process Emails with Labels</option>
                      <option value="CATEGORIZE_ONLY">Categorize Only (No Labels)</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="schedule-max-emails">Maximum Emails to Process</label>
                    <input
                      id="schedule-max-emails"
                      type="number"
                      min="10"
                      max="200"
                      value={editingSchedule.parameters?.maxEmails || 50}
                      onChange={(e) => setEditingSchedule({ 
                        ...editingSchedule, 
                        parameters: { 
                          ...editingSchedule.parameters, 
                          maxEmails: parseInt(e.target.value) 
                        } 
                      })}
                    />
                  </div>

                  <div className="form-group checkbox">
                    <label>
                      <input
                        type="checkbox"
                        checked={editingSchedule.parameters?.applyLabels || false}
                        onChange={(e) => setEditingSchedule({ 
                          ...editingSchedule, 
                          parameters: { 
                            ...editingSchedule.parameters, 
                            applyLabels: e.target.checked 
                          } 
                        })}
                      />
                      <span>Apply category labels to emails</span>
                    </label>
                  </div>

                  <div className="form-group checkbox">
                    <label>
                      <input
                        type="checkbox"
                        checked={editingSchedule.parameters?.notifyOnComplete || false}
                        onChange={(e) => setEditingSchedule({ 
                          ...editingSchedule, 
                          parameters: { 
                            ...editingSchedule.parameters, 
                            notifyOnComplete: e.target.checked 
                          } 
                        })}
                      />
                      <span>Show notification when complete</span>
                    </label>
                  </div>

                  <div className="actions" style={{ marginTop: '16px' }}>
                    <button className="button button-primary" onClick={handleSaveSchedule}>
                      <Save size={18} />
                      Save Schedule
                    </button>
                    <button className="button" onClick={handleCancelSchedule} style={{ marginLeft: '8px' }}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {schedules.length === 0 && !showScheduleForm && (
                <div className="empty-state">
                  <Clock size={48} style={{ opacity: 0.3, marginBottom: '16px' }} />
                  <p>No schedules yet. Create your first automated schedule to get started.</p>
                </div>
              )}

              {schedules.length > 0 && !showScheduleForm && (
                <div className="schedules-grid" style={{ 
                  display: 'grid', 
                  gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', 
                  gap: '16px' 
                }}>
                  {schedules.map((schedule) => (
                    <div 
                      key={schedule.id} 
                      className="schedule-tile"
                      style={{
                        background: 'var(--theme-surface)',
                        padding: '20px',
                        borderRadius: '12px',
                        border: `2px solid ${schedule.enabled ? 'var(--theme-primary)' : 'var(--theme-border)'}`,
                        position: 'relative',
                        opacity: schedule.enabled ? 1 : 0.6,
                      }}
                    >
                      {/* Toggle Switch - Top Right */}
                      <div style={{ 
                        position: 'absolute', 
                        top: '16px', 
                        right: '16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px'
                      }}>
                        <label 
                          style={{
                            display: 'inline-block',
                            position: 'relative',
                            width: '36px',
                            height: '20px',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={schedule.enabled}
                            onChange={() => handleToggleSchedule(schedule.id)}
                            style={{
                              opacity: 0,
                              width: 0,
                              height: 0,
                            }}
                          />
                          <span
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              right: 0,
                              bottom: 0,
                              backgroundColor: schedule.enabled ? 'var(--theme-primary)' : 'var(--theme-border)',
                              borderRadius: '10px',
                              transition: 'background-color 0.2s',
                            }}
                          />
                          <span
                            style={{
                              position: 'absolute',
                              top: '4px',
                              left: schedule.enabled ? '20px' : '4px',
                              width: '12px',
                              height: '12px',
                              borderRadius: '50%',
                              backgroundColor: '#fff',
                              transition: 'left 0.2s',
                              boxShadow: '0 2px 4px rgba(0, 0, 0, 0.2)',
                            }}
                          />
                        </label>
                      </div>

                      <div style={{ marginBottom: '12px' }}>
                        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>{schedule.name}</h3>
                        {schedule.description && (
                          <p style={{ margin: '4px 0 0 0', fontSize: '14px', opacity: 0.7 }}>{schedule.description}</p>
                        )}
                      </div>

                      <div style={{ marginBottom: '16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                          <Clock size={16} color="var(--theme-text-primary)" />
                          <span style={{ fontSize: '14px', color: 'var(--theme-text-primary)' }}>
                            {schedule.frequency === 'DAILY' && `Daily at ${schedule.time}`}
                            {schedule.frequency === 'HOURLY' && 'Every hour'}
                            {schedule.frequency === 'EVERY_30_MIN' && 'Every 30 minutes'}
                            {schedule.frequency === 'EVERY_10_MIN' && 'Every 10 minutes'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Zap size={16} color="var(--theme-text-primary)" />
                          <span style={{ fontSize: '14px', color: 'var(--theme-text-primary)' }}>
                            {schedule.action.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>

                      {schedule.runCount > 0 && (
                        <div style={{ 
                          fontSize: '12px', 
                          color: 'var(--theme-text-primary)',
                          marginBottom: '12px',
                          paddingTop: '12px',
                          borderTop: '1px solid var(--theme-border)'
                        }}>
                          <div>Runs: {schedule.runCount} | Success: {schedule.successCount}</div>
                          {schedule.lastRun && (
                            <div>Last: {new Date(schedule.lastRun).toLocaleString()}</div>
                          )}
                        </div>
                      )}

                      <div className="schedule-actions" style={{ 
                        display: 'flex', 
                        gap: '8px', 
                        marginTop: '12px' 
                      }}>
                        <button 
                          className="button button-small" 
                          onClick={() => handleEditSchedule(schedule)}
                          style={{ flex: 1 }}
                        >
                          <Edit2 size={16} />
                          Edit
                        </button>
                        <button 
                          className="button button-small button-danger" 
                          onClick={() => handleDeleteSchedule(schedule.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRunTaskInstantly(schedule.id);
                          }}
                          className="button button-small"
                          style={{
                            width: '36px',
                            height: '36px',
                            padding: 0,
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            minWidth: '36px',
                            flexShrink: 0,
                            flex: '0 0 auto',
                            cursor: 'pointer',
                            position: 'relative',
                            backgroundColor: 'var(--theme-primary)',
                            border: 'none',
                            transition: 'background-color 0.2s, opacity 0.2s',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.opacity = '0.9';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.opacity = '1';
                          }}
                          title="Run task instantly"
                        >
                          <Play 
                            size={16} 
                            color="#fff"
                            strokeWidth={2.5}
                            fill="#fff"
                            style={{
                              pointerEvents: 'none',
                            }}
                          />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Reply Settings */}
            <section className="settings-section">
              <h2>Reply Assistant Settings</h2>
              
              <div className="form-group">
                <label htmlFor="reply-tone">Default Reply Tone</label>
                <select
                  id="reply-tone"
                  value={preferences?.replyTone || 'WARM'}
                  onChange={(e) =>
                    setPreferences({
                      ...preferences!,
                      replyTone: e.target.value as any,
                    })
                  }
                >
                  <option value="DIRECT">Direct - Brief and to-the-point</option>
                  <option value="WARM">Warm - Friendly and personable</option>
                  <option value="CONCISE">Concise - Short and efficient</option>
                  <option value="FORMAL">Formal - Professional and respectful</option>
                  <option value="CASUAL">Casual - Relaxed and conversational</option>
                </select>
              </div>
            </section>

            {/* Notification Settings */}
            <section className="settings-section">
              <h2>
                <Bell size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                Notification Settings
              </h2>
              <p className="section-description">
                Configure how and when you receive notifications from scheduled tasks
              </p>

              <div className="form-group checkbox">
                <label>
                  <input
                    type="checkbox"
                    checked={notificationSettings.enabled}
                    onChange={(e) => setNotificationSettings({ ...notificationSettings, enabled: e.target.checked })}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {notificationSettings.enabled ? <Bell size={18} /> : <BellOff size={18} />}
                    <div>
                      <span style={{ fontWeight: 600 }}>Enable Notifications</span>
                      <p style={{ fontSize: '12px', margin: '4px 0 0 0', opacity: 0.7 }}>
                        Receive notifications when scheduled tasks complete
                      </p>
                    </div>
                  </div>
                </label>
              </div>

              {notificationSettings.enabled && (
                <>
                  <div className="form-group checkbox">
                    <label>
                      <input
                        type="checkbox"
                        checked={notificationSettings.showOnSuccess}
                        onChange={(e) => setNotificationSettings({ ...notificationSettings, showOnSuccess: e.target.checked })}
                      />
                      <span>Show notification on successful completion</span>
                    </label>
                  </div>

                  <div className="form-group checkbox">
                    <label>
                      <input
                        type="checkbox"
                        checked={notificationSettings.showOnFailure}
                        onChange={(e) => setNotificationSettings({ ...notificationSettings, showOnFailure: e.target.checked })}
                      />
                      <span>Show notification on failure</span>
                    </label>
                  </div>

                  <div className="form-group checkbox">
                    <label>
                      <input
                        type="checkbox"
                        checked={notificationSettings.showProgress}
                        onChange={(e) => setNotificationSettings({ ...notificationSettings, showProgress: e.target.checked })}
                      />
                      <span>Show progress notifications during execution</span>
                    </label>
                  </div>

                  <div className="form-group checkbox">
                    <label>
                      <input
                        type="checkbox"
                        checked={notificationSettings.quietHoursEnabled}
                        onChange={(e) => setNotificationSettings({ ...notificationSettings, quietHoursEnabled: e.target.checked })}
                      />
                      <span>Enable quiet hours (no notifications during this time)</span>
                    </label>
                  </div>

                  {notificationSettings.quietHoursEnabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginTop: '12px' }}>
                      <div className="form-group">
                        <label htmlFor="quiet-hours-start">Quiet Hours Start</label>
                        <input
                          id="quiet-hours-start"
                          type="time"
                          value={notificationSettings.quietHoursStart || '22:00'}
                          onChange={(e) => setNotificationSettings({ ...notificationSettings, quietHoursStart: e.target.value })}
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="quiet-hours-end">Quiet Hours End</label>
                        <input
                          id="quiet-hours-end"
                          type="time"
                          value={notificationSettings.quietHoursEnd || '07:00'}
                          onChange={(e) => setNotificationSettings({ ...notificationSettings, quietHoursEnd: e.target.value })}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Execution Speed Settings */}
            <section className="settings-section">
              <h2>
                <Gauge size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                Execution Speed
              </h2>
              <p className="section-description">
                Adjust how fast the agent executes actions during web page interactions. Higher speeds reduce delays between actions but may be less reliable on slower connections or complex pages.
              </p>

              <div className="form-group">
                <label>Speed Multiplier</label>
                <div className="speed-selector" style={{
                  display: 'flex',
                  gap: '12px',
                  marginTop: '12px',
                }}>
                  {([1, 2, 3, 4] as SpeedMultiplier[]).map((speed) => (
                    <button
                      key={speed}
                      onClick={async () => {
                        setExecutionSpeed(speed);
                        // Immediately save and notify background
                        await StorageService.saveExecutionSpeed(speed);
                        
                        // Show warning for 3x and above
                        if (speed >= 3) {
                          showMessage('error', `⚠️ Speed set to ${speed}x: Verification steps will be skipped. Higher chance of failure.`);
                        } else {
                          showMessage('success', `Execution speed set to ${SpeedConfig.getSpeedLabel(speed)}`);
                        }
                      }}
                      style={{
                        flex: 1,
                        padding: '16px 12px',
                        borderRadius: '12px',
                        border: executionSpeed === speed ? '2px solid var(--theme-primary)' : '2px solid var(--theme-border)',
                        background: executionSpeed === speed ? 'var(--theme-primary-transparent, rgba(68, 84, 229, 0.1))' : 'var(--theme-surface)',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <span style={{
                        fontSize: '24px',
                        fontWeight: 700,
                        color: executionSpeed === speed ? 'var(--theme-primary)' : 'var(--theme-text-primary)',
                      }}>
                        {speed}x
                      </span>
                      <span style={{
                        fontSize: '12px',
                        color: executionSpeed === speed ? 'var(--theme-primary)' : 'var(--theme-text-secondary)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                      }}>
                        {speed === 1 ? 'Normal' : speed === 2 ? 'Fast' : speed === 3 ? 'Faster' : 'Maximum'}
                      </span>
                    </button>
                  ))}
                </div>
                <div style={{ 
                  marginTop: '16px', 
                  padding: '12px 16px', 
                  background: 'var(--theme-surface)', 
                  borderRadius: '8px',
                  border: '1px solid var(--theme-border)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <Gauge size={16} color="var(--theme-primary)" />
                    <span style={{ fontWeight: 600, color: 'var(--theme-text-primary)' }}>
                      Current: {SpeedConfig.getSpeedLabel(executionSpeed)}
                    </span>
                  </div>
                  <p style={{ fontSize: '13px', color: 'var(--theme-text-secondary)', margin: 0, lineHeight: 1.5 }}>
                    {executionSpeed === 1 && 'Standard timing for maximum reliability. Best for slower connections or complex email providers.'}
                    {executionSpeed === 2 && 'Reduced delays for faster execution. Good balance between speed and reliability.'}
                    {executionSpeed === 3 && '⚠️ Verification steps will be skipped. The agent will proceed directly to the next task without checking if actions completed. Higher chance of failure.'}
                    {executionSpeed === 4 && '⚠️ Maximum speed mode: All wait times removed and verification steps skipped. The agent will execute actions as fast as possible without any checks. Highest chance of failure.'}
                  </p>
                  {executionSpeed >= 3 && (
                    <div style={{
                      marginTop: '12px',
                      padding: '10px 12px',
                      background: 'rgba(255, 193, 7, 0.1)',
                      border: '1px solid rgba(255, 193, 7, 0.3)',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: 'var(--theme-text-primary)',
                    }}>
                      <strong>⚠️ Warning:</strong> At {executionSpeed}x speed, the agent will not verify whether pages have loaded, elements have appeared, or actions have completed. This may cause tasks to fail if pages load slowly or elements are not immediately available.
                    </div>
                  )}
                </div>
              </div>
            </section>
          </>
        );

      case 'templates':
        return (
          <section className="settings-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2>
                <FileText size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                Email Templates
              </h2>
              <button className="button button-primary" onClick={handleAddTemplate} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={18} />
                Add Template
              </button>
            </div>
            <p className="section-description">
              Create custom email templates for the agent to use when writing emails. Use placeholders like {'{{senderName}}'}, {'{{subject}}'}, {'{{emailBody}}'}, and {'{{context}}'} to personalize your templates.
            </p>

            {showTemplateForm && editingTemplate && (
              <div className="template-form">
                <div className="form-group">
                  <label htmlFor="template-name">Template Name *</label>
                  <input
                    id="template-name"
                    type="text"
                    placeholder="e.g., Professional Follow-up"
                    value={editingTemplate.name}
                    onChange={(e) => setEditingTemplate({ ...editingTemplate, name: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="template-description">Description</label>
                  <input
                    id="template-description"
                    type="text"
                    placeholder="Brief description of when to use this template"
                    value={editingTemplate.description || ''}
                    onChange={(e) => setEditingTemplate({ ...editingTemplate, description: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="template-tone">Tone</label>
                  <select
                    id="template-tone"
                    value={editingTemplate.tone}
                    onChange={(e) => setEditingTemplate({ ...editingTemplate, tone: e.target.value as any })}
                  >
                    <option value="DIRECT">Direct</option>
                    <option value="WARM">Warm</option>
                    <option value="CONCISE">Concise</option>
                    <option value="FORMAL">Formal</option>
                    <option value="CASUAL">Casual</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="template-content">Template Content *</label>
                  <textarea
                    id="template-content"
                    rows={8}
                    placeholder={`Example:\nHi {{senderName}},\n\nThank you for your email about {{subject}}.\n\n{{context}}\n\nBest regards`}
                    value={editingTemplate.template}
                    onChange={(e) => setEditingTemplate({ ...editingTemplate, template: e.target.value })}
                  />
                  <small style={{ color: 'var(--theme-text-secondary)', marginTop: '8px', display: 'block' }}>
                    Available placeholders: {'{{senderName}}'}, {'{{subject}}'}, {'{{emailBody}}'}, {'{{context}}'}
                  </small>
                </div>

                <div className="actions" style={{ marginTop: '16px' }}>
                  <button className="button button-primary" onClick={handleSaveTemplate}>
                    <Save size={18} />
                    Save Template
                  </button>
                  <button className="button" onClick={handleCancelTemplate} style={{ marginLeft: '8px' }}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {templates.length === 0 && !showTemplateForm && (
              <div className="empty-state">
                <FileText size={48} style={{ opacity: 0.3, marginBottom: '16px' }} />
                <p>No templates yet. Create your first template to get started.</p>
              </div>
            )}

            {templates.length > 0 && !showTemplateForm && (
              <div className="templates-list">
                {templates.map((template) => (
                  <div key={template.id} className="template-item">
                    <div className="template-header">
                      <div>
                        <h3>{template.name}</h3>
                        {template.description && <p className="template-description">{template.description}</p>}
                      </div>
                      <div className="template-badge">{template.tone}</div>
                    </div>
                    <div className="template-preview">
                      <pre>{template.template.substring(0, 150)}{template.template.length > 150 ? '...' : ''}</pre>
                    </div>
                    <div className="template-actions">
                      <button className="button button-small" onClick={() => handleEditTemplate(template)}>
                        <Edit2 size={16} />
                        Edit
                      </button>
                      <button className="button button-small button-danger" onClick={() => handleDeleteTemplate(template.id)}>
                        <Trash2 size={16} />
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'appearance':
        return (
          <>
            <section className="settings-section">
              <h2>
                <Palette size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                Accent Color
              </h2>
              <p className="section-description">
                Customize the look and feel of AgMail with your preferred accent color
              </p>
              
              <div className="color-presets-grid">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    className={`color-preset-button ${selectedColor === preset.color ? 'active' : ''}`}
                    onClick={() => handleColorChange(preset.color)}
                    style={{ 
                      '--preset-color': preset.color,
                      '--preset-color-hover': preset.color + '22',
                    } as React.CSSProperties}
                    title={preset.description}
                  >
                    <div 
                      className="color-preview" 
                      style={{ backgroundColor: preset.color }}
                    />
                    <span className="color-name">{preset.name}</span>
                    {selectedColor === preset.color && (
                      <CheckCircle size={16} className="color-check" />
                    )}
                  </button>
                ))}
              </div>
            </section>

            <section className="settings-section">
              <h2>
                <Moon size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                Theme Mode
              </h2>
              <p className="section-description">
                Choose between light, dark, or automatic theme based on your system preferences
              </p>
              
              <div className="form-group">
                <label>Theme Preference</label>
                <div className="theme-toggle-group">
                  <button
                    className={`theme-option-button ${themePreference === 'light' ? 'active' : ''}`}
                    onClick={() => {
                      const newPreference: ThemeMode = 'light';
                      setThemePreference(newPreference);
                      saveThemePreference(newPreference);
                      const mode = getEffectiveThemeMode(newPreference);
                      setThemeMode(mode);
                      const colors = generateThemeColors(mode, selectedColor);
                      applyTheme(colors, mode);
                    }}
                  >
                    <Sun size={20} />
                    <span>Light</span>
                  </button>
                  <button
                    className={`theme-option-button ${themePreference === 'dark' ? 'active' : ''}`}
                    onClick={() => {
                      const newPreference: ThemeMode = 'dark';
                      setThemePreference(newPreference);
                      saveThemePreference(newPreference);
                      const mode = getEffectiveThemeMode(newPreference);
                      setThemeMode(mode);
                      const colors = generateThemeColors(mode, selectedColor);
                      applyTheme(colors, mode);
                    }}
                  >
                    <Moon size={20} />
                    <span>Dark</span>
                  </button>
                  <button
                    className={`theme-option-button ${themePreference === 'auto' ? 'active' : ''}`}
                    onClick={() => {
                      const newPreference: ThemeMode = 'auto';
                      setThemePreference(newPreference);
                      saveThemePreference(newPreference);
                      const mode = getEffectiveThemeMode(newPreference);
                      setThemeMode(mode);
                      const colors = generateThemeColors(mode, selectedColor);
                      applyTheme(colors, mode);
                    }}
                  >
                    <Settings size={20} />
                    <span>Auto</span>
                  </button>
                </div>
              </div>
            </section>
          </>
        );

      case 'api':
        return (
          <>
            <section className="settings-section">
              <h2>API Configuration</h2>
              <p className="section-description">
                Leave this empty to use AgMail’s shared allowance for briefs, action items and drafts. A personal Anthropic key enables advanced automation and may incur charges.
              </p>
              

              <div className="form-group">
                <label htmlFor="anthropic-key">Personal Anthropic API key (optional)</label>
                <input
                  id="anthropic-key"
                  type="password"
                  placeholder="sk-ant-..."
                  value={apiKeys.anthropicApiKey}
                  onChange={(e) => setApiKeys({ ...apiKeys, anthropicApiKey: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label htmlFor="anthropic-base-url">Anthropic API Base URL (Optional)</label>
                <input
                  id="anthropic-base-url"
                  type="text"
                  placeholder="https://api.anthropic.com"
                  value={apiKeys.anthropicBaseUrl}
                  onChange={(e) => setApiKeys({ ...apiKeys, anthropicBaseUrl: e.target.value })}
                />
                <small style={{ display: 'block', marginTop: '4px', color: '#666' }}>
                  Leave empty to use the default Anthropic API. Change this if using an alternative API provider.
                </small>
              </div>

              <div className="form-group">
                <label htmlFor="claude-model">Claude Model</label>
                <select
                  id="claude-model"
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                >
                  {CONFIG.AVAILABLE_MODELS.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name} - {model.description}
                    </option>
                  ))}
                </select>
                <small style={{ display: 'block', marginTop: '4px', color: '#666' }}>
                  Select the Claude model to use for email processing and agent tasks.
                </small>
              </div>

              <div className="form-group">
                <label htmlFor="browser-use-key">Browser Use API Key (Optional)</label>
                <input
                  id="browser-use-key"
                  type="password"
                  placeholder="Optional for advanced features"
                  value={apiKeys.browserUseApiKey}
                  onChange={(e) => setApiKeys({ ...apiKeys, browserUseApiKey: e.target.value })}
                />
              </div>
            </section>

            <section className="settings-section">
              <h2>
                <Shield size={20} style={{ display: 'inline-block', marginRight: '8px', verticalAlign: 'middle' }} />
                Privacy Settings
              </h2>
              <p className="section-description">
                Control how AgMail handles your data and privacy
              </p>
              
              <div className="form-group checkbox">
                <label>
                  <input
                    type="checkbox"
                    checked={privacyMode}
                    onChange={(e) => setPrivacyMode(e.target.checked)}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {privacyMode ? <EyeOff size={18} /> : <Eye size={18} />}
                    <div>
                      <span style={{ fontWeight: 600 }}>Privacy Mode</span>
                      <p style={{ fontSize: '12px', margin: '4px 0 0 0', opacity: 0.7 }}>
                        Disable automatic inbox previews in the shared mailbox panel.
                      </p>
                    </div>
                  </div>
                </label>
              </div>
            </section>

            <section className="settings-section">
              <h2>Data Management</h2>
              
              <div className="actions">
                <button className="button button-primary" onClick={handleSave} disabled={saving}>
                  <Save size={18} />
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>

                <button className="button button-danger" onClick={handleClearData}>
                  <Trash2 size={18} />
                  Clear All Data
                </button>
              </div>
            </section>
          </>
        );

      default:
        return null;
    }
  };

  return (
    <div className="options-container">
      {/* Message */}
      {message && (
        <div className={`message message-${message.type}`}>
          {message.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Main Content with Sidebar */}
      <div className="options-layout">
        {/* Navigation Sidebar */}
        <nav className="settings-nav">
          <div className="nav-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
              <img 
                src={chrome.runtime.getURL('icons/icon48.png')} 
                alt="AgMail Logo" 
                style={{ width: '48px', height: '48px', filter: 'brightness(0) invert(1)', flexShrink: 0 }}
              />
              <h1>AgMail Settings</h1>
            </div>
          </div>
          <ul className="nav-list">
            {categories.map((category) => (
              <li key={category.id}>
                <button
                  className={`nav-item ${activeCategory === category.id ? 'active' : ''}`}
                  onClick={() => setActiveCategory(category.id)}
                >
                  {category.icon}
                  <span>{category.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Content Area */}
        <div className="options-content">
          {renderCategoryContent()}
        </div>
      </div>

      {/* Footer */}
      <div className="options-footer">
        <p>AgMail v{chrome.runtime.getManifest().version} · Your inbox, distilled.</p>
        <p>
          <a href="https://github.com/browser-use/browser-use" target="_blank" rel="noopener noreferrer">
            Powered by Browser-Use
          </a>
        </p>
      </div>
    </div>
  );
};

// Mount the app
const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<Options />);
}

