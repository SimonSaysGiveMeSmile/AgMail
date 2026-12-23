import { CONFIG } from '../utils/config';
import type { UserPreferences, CategorizedEmail, DailyBrief } from '../types/email';
import type { AgentMemory } from '../types/agent';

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
  static async getApiKeys(): Promise<{ anthropicApiKey?: string; browserUseApiKey?: string } | null> {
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
  static async saveApiKeys(apiKeys: { anthropicApiKey?: string; browserUseApiKey?: string }): Promise<void> {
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

