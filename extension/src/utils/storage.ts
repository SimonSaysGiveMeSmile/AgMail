import { CONFIG, SpeedConfig, type SpeedMultiplier, type TimingConfig } from '../utils/config';
import type { UserPreferences, CategorizedEmail, DailyBrief, EmailTemplate, StoredEmailContext, EmailContext } from '../types/email';
import type { AgentMemory } from '../types/agent';
import type { Schedule, ScheduleExecution, NotificationSettings } from '../types/schedule';

/**
 * Execution speed settings interface
 */
export interface ExecutionSpeedSettings {
  speedMultiplier: SpeedMultiplier;
  updatedAt: Date;
}

export class StorageService {
  /**
   * Get user preferences from storage
   */
  static async getPreferences(): Promise<UserPreferences | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.PREFERENCES);
      return result[CONFIG.STORAGE_KEYS.PREFERENCES] || null;
    } catch (error) {
      console.error('Error getting preferences:', error);
      return null;
    }
  }

  /**
   * Save user preferences to storage
   */
  static async savePreferences(preferences: UserPreferences): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.PREFERENCES]: preferences,
      });
    } catch (error) {
      console.error('Error saving preferences:', error);
      throw error;
    }
  }

  /**
   * Get categorized emails from storage
   */
  static async getCategorizedEmails(): Promise<CategorizedEmail[]> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.CATEGORIZED_EMAILS);
      return result[CONFIG.STORAGE_KEYS.CATEGORIZED_EMAILS] || [];
    } catch (error) {
      console.error('Error getting categorized emails:', error);
      return [];
    }
  }

  /**
   * Save categorized emails to storage
   */
  static async saveCategorizedEmails(emails: CategorizedEmail[]): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.CATEGORIZED_EMAILS]: emails,
      });
    } catch (error) {
      console.error('Error saving categorized emails:', error);
      throw error;
    }
  }

  /**
   * Get daily brief from storage
   */
  static async getDailyBrief(): Promise<DailyBrief | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.DAILY_BRIEF);
      return result[CONFIG.STORAGE_KEYS.DAILY_BRIEF] || null;
    } catch (error) {
      console.error('Error getting daily brief:', error);
      return null;
    }
  }

  /**
   * Save daily brief to storage
   */
  static async saveDailyBrief(brief: DailyBrief): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.DAILY_BRIEF]: brief,
      });
    } catch (error) {
      console.error('Error saving daily brief:', error);
      throw error;
    }
  }

  /**
   * Get agent memory from storage
   */
  static async getAgentMemory(): Promise<AgentMemory | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.AGENT_MEMORY);
      const data = result[CONFIG.STORAGE_KEYS.AGENT_MEMORY];
      
      if (!data) return null;
      
      // Convert plain objects back to Maps
      return {
        conversations: new Map(Object.entries(data.conversations || {})),
        patterns: data.patterns || [],
        userFeedback: data.userFeedback || [],
      };
    } catch (error) {
      console.error('Error getting agent memory:', error);
      return null;
    }
  }

  /**
   * Save agent memory to storage
   */
  static async saveAgentMemory(memory: AgentMemory): Promise<void> {
    try {
      // Convert Maps to plain objects for storage
      const serializable = {
        conversations: Object.fromEntries(memory.conversations),
        patterns: memory.patterns,
        userFeedback: memory.userFeedback,
      };
      
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.AGENT_MEMORY]: serializable,
      });
    } catch (error) {
      console.error('Error saving agent memory:', error);
      throw error;
    }
  }

  /**
   * Get last sync timestamp
   */
  static async getLastSync(): Promise<Date | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.LAST_SYNC);
      const timestamp = result[CONFIG.STORAGE_KEYS.LAST_SYNC];
      return timestamp ? new Date(timestamp) : null;
    } catch (error) {
      console.error('Error getting last sync:', error);
      return null;
    }
  }

  /**
   * Update last sync timestamp
   */
  static async updateLastSync(): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.LAST_SYNC]: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Error updating last sync:', error);
      throw error;
    }
  }

  /**
   * Get API keys from storage
   */
  static async getApiKeys(): Promise<{ anthropicApiKey?: string; browserUseApiKey?: string; anthropicBaseUrl?: string } | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.API_KEYS);
      return result[CONFIG.STORAGE_KEYS.API_KEYS] || null;
    } catch (error) {
      console.error('Error getting API keys:', error);
      return null;
    }
  }

  /**
   * Save API keys to storage
   */
  static async saveApiKeys(apiKeys: { anthropicApiKey?: string; browserUseApiKey?: string; anthropicBaseUrl?: string }): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.API_KEYS]: apiKeys,
      });
    } catch (error) {
      console.error('Error saving API keys:', error);
      throw error;
    }
  }

  /**
   * Save mailbox scan results as JSON files
   * Stores emails both in categorized_emails and as individual JSON files in storage
   */
  static async saveMailboxScan(
    emails: CategorizedEmail[],
    scanMetadata?: {
      mailbox?: string;
      scanDate?: Date;
      totalEmails?: number;
    }
  ): Promise<{ savedCount: number; fileKeys: string[] }> {
    try {
      const scanDate = scanMetadata?.scanDate || new Date();
      const mailbox = scanMetadata?.mailbox || 'inbox';
      const timestamp = scanDate.toISOString().replace(/[:.]/g, '-');
      
      // Get existing scans
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.MAILBOX_SCANS);
      const scans = result[CONFIG.STORAGE_KEYS.MAILBOX_SCANS] || {};
      
      // Create scan entry
      const scanId = `scan_${timestamp}`;
      const scanData = {
        id: scanId,
        mailbox,
        scanDate: scanDate.toISOString(),
        totalEmails: emails.length,
        emails: emails.map(email => ({
          ...email,
          date: email.date instanceof Date ? email.date.toISOString() : email.date,
          deadline: email.deadline instanceof Date ? email.deadline.toISOString() : email.deadline,
          meetingDetails: email.meetingDetails ? {
            ...email.meetingDetails,
            suggestedTimes: email.meetingDetails.suggestedTimes?.map(d => 
              d instanceof Date ? d.toISOString() : d
            ),
            agreedTime: email.meetingDetails.agreedTime instanceof Date 
              ? email.meetingDetails.agreedTime.toISOString() 
              : email.meetingDetails.agreedTime,
          } : undefined,
        })),
      };
      
      // Store scan as JSON string in storage
      scans[scanId] = {
        metadata: {
          id: scanId,
          mailbox,
          scanDate: scanDate.toISOString(),
          totalEmails: emails.length,
        },
        jsonData: JSON.stringify(scanData, null, 2),
        fileName: `mailbox-scan-${mailbox}-${timestamp}.json`,
      };
      
      // Save all scans
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.MAILBOX_SCANS]: scans,
      });
      
      // Also update categorized emails (merge with existing)
      const existingCategorized = await this.getCategorizedEmails();
      const emailMap = new Map(existingCategorized.map(e => [e.id, e]));
      
      // Add/update emails from scan
      emails.forEach(email => {
        emailMap.set(email.id, email);
      });
      
      await this.saveCategorizedEmails(Array.from(emailMap.values()));
      
      const fileKeys = Object.keys(scans);
      console.log(`[StorageService] Saved mailbox scan: ${scanId} with ${emails.length} emails`);
      
      return {
        savedCount: emails.length,
        fileKeys,
      };
    } catch (error) {
      console.error('Error saving mailbox scan:', error);
      throw error;
    }
  }

  /**
   * Get mailbox scan by ID
   */
  static async getMailboxScan(scanId: string): Promise<{
    metadata: {
      id: string;
      mailbox: string;
      scanDate: string;
      totalEmails: number;
    };
    jsonData: string;
    fileName: string;
  } | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.MAILBOX_SCANS);
      const scans = result[CONFIG.STORAGE_KEYS.MAILBOX_SCANS] || {};
      return scans[scanId] || null;
    } catch (error) {
      console.error('Error getting mailbox scan:', error);
      return null;
    }
  }

  /**
   * Get all mailbox scans
   */
  static async getAllMailboxScans(): Promise<Array<{
    metadata: {
      id: string;
      mailbox: string;
      scanDate: string;
      totalEmails: number;
    };
    jsonData: string;
    fileName: string;
  }>> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.MAILBOX_SCANS);
      const scans = result[CONFIG.STORAGE_KEYS.MAILBOX_SCANS] || {};
      return Object.values(scans);
    } catch (error) {
      console.error('Error getting mailbox scans:', error);
      return [];
    }
  }

  /**
   * Download mailbox scan as JSON file
   */
  static async downloadMailboxScanAsFile(scanId: string): Promise<boolean> {
    try {
      const scan = await this.getMailboxScan(scanId);
      if (!scan) {
        console.error(`[StorageService] Scan not found: ${scanId}`);
        return false;
      }

      // Create blob and download
      const blob = new Blob([scan.jsonData], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      // Use chrome.downloads API if available, otherwise fallback to blob URL
      if (chrome.downloads) {
        try {
          await chrome.downloads.download({
            url: url,
            filename: scan.fileName,
            saveAs: false,
          });
          URL.revokeObjectURL(url);
          return true;
        } catch (downloadError) {
          console.warn('[StorageService] Downloads API failed, using blob URL:', downloadError);
        }
      }
      
      // Fallback: create download link (works in content scripts)
      const link = document.createElement('a');
      link.href = url;
      link.download = scan.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      return true;
    } catch (error) {
      console.error('Error downloading mailbox scan:', error);
      return false;
    }
  }

  /**
   * Get email templates from storage
   */
  static async getEmailTemplates(): Promise<EmailTemplate[]> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.EMAIL_TEMPLATES);
      const templates = result[CONFIG.STORAGE_KEYS.EMAIL_TEMPLATES] || [];
      // Convert date strings back to Date objects
      return templates.map((template: any) => ({
        ...template,
        createdAt: template.createdAt ? new Date(template.createdAt) : new Date(),
        updatedAt: template.updatedAt ? new Date(template.updatedAt) : new Date(),
      }));
    } catch (error) {
      console.error('Error getting email templates:', error);
      return [];
    }
  }

  /**
   * Save email templates to storage
   */
  static async saveEmailTemplates(templates: EmailTemplate[]): Promise<void> {
    try {
      // Convert Date objects to ISO strings for storage
      const serializable = templates.map(template => ({
        ...template,
        createdAt: template.createdAt instanceof Date ? template.createdAt.toISOString() : template.createdAt,
        updatedAt: template.updatedAt instanceof Date ? template.updatedAt.toISOString() : template.updatedAt,
      }));
      
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.EMAIL_TEMPLATES]: serializable,
      });
    } catch (error) {
      console.error('Error saving email templates:', error);
      throw error;
    }
  }

  /**
   * Add or update a single email template
   */
  static async saveEmailTemplate(template: EmailTemplate): Promise<void> {
    try {
      const templates = await this.getEmailTemplates();
      const existingIndex = templates.findIndex(t => t.id === template.id);
      
      if (existingIndex >= 0) {
        templates[existingIndex] = {
          ...template,
          updatedAt: new Date(),
        };
      } else {
        templates.push({
          ...template,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      
      await this.saveEmailTemplates(templates);
    } catch (error) {
      console.error('Error saving email template:', error);
      throw error;
    }
  }

  /**
   * Delete an email template
   */
  static async deleteEmailTemplate(templateId: string): Promise<void> {
    try {
      const templates = await this.getEmailTemplates();
      const filtered = templates.filter(t => t.id !== templateId);
      await this.saveEmailTemplates(filtered);
    } catch (error) {
      console.error('Error deleting email template:', error);
      throw error;
    }
  }

  /**
   * Get email context from storage
   */
  static async getEmailContext(): Promise<StoredEmailContext | null> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.EMAIL_CONTEXT);
      const stored = result[CONFIG.STORAGE_KEYS.EMAIL_CONTEXT];
      
      if (!stored) return null;
      
      // Check if context has expired (24 hours)
      const expiresAt = new Date(stored.expiresAt);
      if (expiresAt < new Date()) {
        console.log('[Storage] Email context expired, clearing...');
        await this.clearEmailContext();
        return null;
      }
      
      return stored;
    } catch (error) {
      console.error('Error getting email context:', error);
      return null;
    }
  }

  /**
   * Save email context to storage
   */
  static async saveEmailContext(context: EmailContext): Promise<void> {
    try {
      // Context expires in 24 hours
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + 24);
      
      const stored: StoredEmailContext = {
        context,
        expiresAt,
      };
      
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.EMAIL_CONTEXT]: stored,
      });
      
      console.log(`[Storage] Saved email context with ${context.emails.length} emails`);
    } catch (error) {
      console.error('Error saving email context:', error);
      throw error;
    }
  }

  /**
   * Update email context conversation round
   */
  static async incrementContextRounds(): Promise<void> {
    try {
      const stored = await this.getEmailContext();
      if (stored) {
        stored.context.conversationRounds++;
        await chrome.storage.local.set({
          [CONFIG.STORAGE_KEYS.EMAIL_CONTEXT]: stored,
        });
      }
    } catch (error) {
      console.error('Error incrementing context rounds:', error);
    }
  }

  /**
   * Clear email context
   */
  static async clearEmailContext(): Promise<void> {
    try {
      await chrome.storage.local.remove(CONFIG.STORAGE_KEYS.EMAIL_CONTEXT);
      console.log('[Storage] Email context cleared');
    } catch (error) {
      console.error('Error clearing email context:', error);
    }
  }

  /**
   * Get all schedules from storage
   */
  static async getSchedules(): Promise<Schedule[]> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.SCHEDULES);
      const schedules = result[CONFIG.STORAGE_KEYS.SCHEDULES] || [];
      // Convert date strings back to Date objects
      return schedules.map((schedule: any) => ({
        ...schedule,
        lastRun: schedule.lastRun ? new Date(schedule.lastRun) : undefined,
        nextRun: schedule.nextRun ? new Date(schedule.nextRun) : undefined,
        createdAt: schedule.createdAt ? new Date(schedule.createdAt) : new Date(),
        updatedAt: schedule.updatedAt ? new Date(schedule.updatedAt) : new Date(),
      }));
    } catch (error) {
      console.error('Error getting schedules:', error);
      return [];
    }
  }

  /**
   * Save all schedules to storage
   */
  static async saveSchedules(schedules: Schedule[]): Promise<void> {
    try {
      // Convert Date objects to ISO strings for storage
      const serializable = schedules.map(schedule => ({
        ...schedule,
        lastRun: schedule.lastRun instanceof Date ? schedule.lastRun.toISOString() : schedule.lastRun,
        nextRun: schedule.nextRun instanceof Date ? schedule.nextRun.toISOString() : schedule.nextRun,
        createdAt: schedule.createdAt instanceof Date ? schedule.createdAt.toISOString() : schedule.createdAt,
        updatedAt: schedule.updatedAt instanceof Date ? schedule.updatedAt.toISOString() : schedule.updatedAt,
      }));
      
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.SCHEDULES]: serializable,
      });
    } catch (error) {
      console.error('Error saving schedules:', error);
      throw error;
    }
  }

  /**
   * Add or update a single schedule
   */
  static async saveSchedule(schedule: Schedule): Promise<void> {
    try {
      const schedules = await this.getSchedules();
      const existingIndex = schedules.findIndex(s => s.id === schedule.id);
      
      if (existingIndex >= 0) {
        schedules[existingIndex] = {
          ...schedule,
          updatedAt: new Date(),
        };
      } else {
        schedules.push({
          ...schedule,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      
      await this.saveSchedules(schedules);
    } catch (error) {
      console.error('Error saving schedule:', error);
      throw error;
    }
  }

  /**
   * Delete a schedule
   */
  static async deleteSchedule(scheduleId: string): Promise<void> {
    try {
      const schedules = await this.getSchedules();
      const filtered = schedules.filter(s => s.id !== scheduleId);
      await this.saveSchedules(filtered);
    } catch (error) {
      console.error('Error deleting schedule:', error);
      throw error;
    }
  }

  /**
   * Get schedule by ID
   */
  static async getSchedule(scheduleId: string): Promise<Schedule | null> {
    try {
      const schedules = await this.getSchedules();
      return schedules.find(s => s.id === scheduleId) || null;
    } catch (error) {
      console.error('Error getting schedule:', error);
      return null;
    }
  }

  /**
   * Update schedule execution stats
   */
  static async updateScheduleStats(
    scheduleId: string,
    success: boolean,
    nextRunTime?: Date
  ): Promise<void> {
    try {
      const schedules = await this.getSchedules();
      const schedule = schedules.find(s => s.id === scheduleId);
      
      if (schedule) {
        schedule.lastRun = new Date();
        schedule.runCount++;
        if (success) {
          schedule.successCount++;
        } else {
          schedule.failureCount++;
        }
        if (nextRunTime) {
          schedule.nextRun = nextRunTime;
        }
        schedule.updatedAt = new Date();
        
        await this.saveSchedules(schedules);
      }
    } catch (error) {
      console.error('Error updating schedule stats:', error);
    }
  }

  /**
   * Get schedule executions history
   */
  static async getScheduleExecutions(limit: number = 50): Promise<ScheduleExecution[]> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.SCHEDULE_EXECUTIONS);
      const executions = result[CONFIG.STORAGE_KEYS.SCHEDULE_EXECUTIONS] || [];
      // Convert date strings back to Date objects
      return executions
        .map((execution: any) => ({
          ...execution,
          executionTime: execution.executionTime ? new Date(execution.executionTime) : new Date(),
        }))
        .slice(0, limit);
    } catch (error) {
      console.error('Error getting schedule executions:', error);
      return [];
    }
  }

  /**
   * Record a schedule execution
   */
  static async recordScheduleExecution(execution: ScheduleExecution): Promise<void> {
    try {
      const executions = await this.getScheduleExecutions(1000);
      
      // Add new execution at the beginning
      executions.unshift(execution);
      
      // Keep only last 100 executions
      const limited = executions.slice(0, 100);
      
      // Convert Date objects to ISO strings
      const serializable = limited.map(exec => ({
        ...exec,
        executionTime: exec.executionTime instanceof Date ? exec.executionTime.toISOString() : exec.executionTime,
      }));
      
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.SCHEDULE_EXECUTIONS]: serializable,
      });
    } catch (error) {
      console.error('Error recording schedule execution:', error);
    }
  }

  /**
   * Get notification settings
   */
  static async getNotificationSettings(): Promise<NotificationSettings> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.NOTIFICATION_SETTINGS);
      return result[CONFIG.STORAGE_KEYS.NOTIFICATION_SETTINGS] || {
        enabled: true,
        showOnSuccess: true,
        showOnFailure: true,
        showProgress: false,
        quietHoursEnabled: false,
      };
    } catch (error) {
      console.error('Error getting notification settings:', error);
      return {
        enabled: true,
        showOnSuccess: true,
        showOnFailure: true,
        showProgress: false,
        quietHoursEnabled: false,
      };
    }
  }

  /**
   * Save notification settings
   */
  static async saveNotificationSettings(settings: NotificationSettings): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.NOTIFICATION_SETTINGS]: settings,
      });
    } catch (error) {
      console.error('Error saving notification settings:', error);
      throw error;
    }
  }

  /**
   * Get execution speed settings
   */
  static async getExecutionSpeed(): Promise<SpeedMultiplier> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.EXECUTION_SPEED);
      const settings = result[CONFIG.STORAGE_KEYS.EXECUTION_SPEED];
      
      if (settings && SpeedConfig.isValidSpeed(settings.speedMultiplier)) {
        return settings.speedMultiplier;
      }
      
      return CONFIG.EXECUTION_SPEED.DEFAULT_MULTIPLIER;
    } catch (error) {
      console.error('Error getting execution speed:', error);
      return CONFIG.EXECUTION_SPEED.DEFAULT_MULTIPLIER;
    }
  }

  /**
   * Save execution speed settings
   */
  static async saveExecutionSpeed(speedMultiplier: SpeedMultiplier): Promise<void> {
    try {
      if (!SpeedConfig.isValidSpeed(speedMultiplier)) {
        throw new Error(`Invalid speed multiplier: ${speedMultiplier}`);
      }

      const settings: ExecutionSpeedSettings = {
        speedMultiplier,
        updatedAt: new Date(),
      };

      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.EXECUTION_SPEED]: {
          ...settings,
          updatedAt: settings.updatedAt.toISOString(),
        },
      });

      console.log(`[StorageService] Saved execution speed: ${speedMultiplier}x`);
    } catch (error) {
      console.error('Error saving execution speed:', error);
      throw error;
    }
  }

  /**
   * Get execution speed settings with full timing configuration
   */
  static async getExecutionSpeedWithTimings(): Promise<{
    speedMultiplier: SpeedMultiplier;
    timings: TimingConfig;
  }> {
    const speedMultiplier = await this.getExecutionSpeed();
    const timings = SpeedConfig.getTimings(speedMultiplier);

    return { speedMultiplier, timings };
  }

  /**
   * Get Claude model from storage
   */
  static async getClaudeModel(): Promise<string> {
    try {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.CLAUDE_MODEL);
      const model = result[CONFIG.STORAGE_KEYS.CLAUDE_MODEL];

      if (model && typeof model === 'string') {
        return model;
      }

      return CONFIG.CLAUDE_MODEL;
    } catch (error) {
      console.error('Error getting Claude model:', error);
      return CONFIG.CLAUDE_MODEL;
    }
  }

  /**
   * Save Claude model to storage
   */
  static async saveClaudeModel(model: string): Promise<void> {
    try {
      await chrome.storage.local.set({
        [CONFIG.STORAGE_KEYS.CLAUDE_MODEL]: model,
      });

      console.log(`[StorageService] Saved Claude model: ${model}`);
    } catch (error) {
      console.error('Error saving Claude model:', error);
      throw error;
    }
  }

  /**
   * Clear all storage (for debugging/reset)
   */
  static async clearAll(): Promise<void> {
    try {
      await chrome.storage.local.clear();
    } catch (error) {
      console.error('Error clearing storage:', error);
      throw error;
    }
  }
}

