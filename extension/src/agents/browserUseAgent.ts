import type { Email } from '../types/email';
import type { BrowserUseTask, TaskExecution } from '../types/agent';
import { TaskHistoryService } from '../workflows/taskHistory';

/**
 * Browser-Use Agent for extracting and interacting with email content
 * This agent handles the low-level browser automation for email operations
 */
export class BrowserUseAgent {
  private isInitialized = false;

  constructor() {}

  /**
   * Initialize the Browser-Use agent
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    
    console.log('[BrowserUse] Initializing agent...');
    this.isInitialized = true;
  }

  /**
   * Extract emails from the current page
   */
  async extractEmails(maxCount: number = 50): Promise<Email[]> {
    console.log(`[BrowserUse] Extracting up to ${maxCount} emails...`);
    
    return new Promise((resolve) => {
      // Send message to content script to extract emails
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve([]);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'EXTRACT_EMAILS', maxCount },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              resolve([]);
              return;
            }
            resolve(response?.emails || []);
          }
        );
      });
    });
  }

  /**
   * Get detailed email content
   */
  async getEmailDetails(emailId: string): Promise<Email | null> {
    console.log(`[BrowserUse] Getting details for email ${emailId}...`);
    
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'GET_EMAIL_DETAILS', emailId },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              resolve(null);
              return;
            }
            resolve(response?.email || null);
          }
        );
      });
    });
  }

  /**
   * Mark email as read
   */
  async markAsRead(emailId: string): Promise<boolean> {
    console.log(`[BrowserUse] Marking email ${emailId} as read...`);
    
    return this.executeEmailAction({
      action: 'MARK_READ',
      parameters: { emailId },
    });
  }

  /**
   * Apply label to email with retry and alternative methods
   * Now integrates with ZypherAgent's fallback strategies when stuck
   */
  async applyLabel(emailId: string, label: string): Promise<boolean> {
    console.log(`[BrowserUse] Applying label "${label}" to email ${emailId}...`);
    
    const task = {
      action: 'APPLY_LABEL' as const,
      parameters: { emailId, label },
    };

    // Try primary method
    let success = await this.executeEmailAction(task);
    
    // If failed, search history and try alternatives
    if (!success) {
      console.log('[BrowserUse] Primary method failed, searching history for alternatives...');
      const alternatives = await TaskHistoryService.getAlternativeMethods(
        'APPLY_LABEL',
        'APPLY_LABEL',
        task.parameters
      );
      
      if (alternatives.length > 0) {
        console.log(`[BrowserUse] Found ${alternatives.length} alternative method(s) in history`);
        // Try alternatives (for now, just retry with same method but with delay)
        // In a full implementation, we'd parse alternatives and try different selectors/approaches
        await new Promise(resolve => setTimeout(resolve, 1000));
        success = await this.executeEmailAction(task);
      }
    }
    
    // Note: For even more robust fallback handling, the calling code (background.ts)
    // should wrap this in ZypherAgent.executeTaskWithFallback() which will use
    // webpage inspection, screenshot analysis, and DevTools inspection if still failing
    
    return success;
  }

  /**
   * Archive email
   */
  async archiveEmail(emailId: string): Promise<boolean> {
    console.log(`[BrowserUse] Archiving email ${emailId}...`);
    
    return this.executeEmailAction({
      action: 'ARCHIVE',
      parameters: { emailId },
    });
  }

  /**
   * Delete email
   */
  async deleteEmail(emailId: string): Promise<boolean> {
    console.log(`[BrowserUse] Deleting email ${emailId}...`);
    
    return this.executeEmailAction({
      action: 'DELETE',
      parameters: { emailId },
    });
  }

  /**
   * Execute email action via content script with task history recording
   */
  private async executeEmailAction(task: BrowserUseTask): Promise<boolean> {
    const startTime = Date.now();
    let success = false;
    let error: string | undefined = undefined;

    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
        if (!tabs[0]?.id) {
          error = 'No active tab found';
          await this.recordTaskExecution(task, false, Date.now() - startTime, error);
          resolve(false);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: task.action, ...task.parameters },
          async (response) => {
            const executionTime = Date.now() - startTime;
            
            if (chrome.runtime.lastError) {
              error = chrome.runtime.lastError.message;
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              success = false;
            } else {
              success = response?.success || false;
              if (!success && response?.error) {
                error = response.error;
              }
            }

            // Record task execution
            await this.recordTaskExecution(task, success, executionTime, error);
            
            resolve(success);
          }
        );
      });
    });
  }

  /**
   * Record task execution to history
   */
  private async recordTaskExecution(
    task: BrowserUseTask,
    success: boolean,
    executionTimeMs: number,
    error?: string
  ): Promise<void> {
    try {
      const provider = await this.detectEmailProvider();
      const taskType = this.mapActionToTaskType(task.action);
      
      const execution: TaskExecution = {
        id: `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        taskType,
        description: `${task.action} action`,
        action: task.action,
        parameters: task.parameters,
        context: {
          provider,
        },
        status: success ? 'SUCCESS' : 'FAILED',
        error,
        attempts: 1,
        timestamp: new Date(),
        executionTimeMs,
        steps: [{
          stepNumber: 1,
          action: task.action,
          status: success ? 'SUCCESS' : 'FAILED',
          error,
          timestamp: new Date(),
          durationMs: executionTimeMs,
        }],
      };

      await TaskHistoryService.recordTaskExecution(execution);
    } catch (err) {
      console.error('[BrowserUse] Error recording task execution:', err);
    }
  }

  /**
   * Map action to task type
   */
  private mapActionToTaskType(action: string): string {
    const actionMap: Record<string, string> = {
      'MARK_READ': 'MARK_READ',
      'APPLY_LABEL': 'APPLY_LABEL',
      'ARCHIVE': 'ARCHIVE_EMAIL',
      'DELETE': 'DELETE_EMAIL',
      'EXTRACT_EMAILS': 'EXTRACT_EMAILS',
    };
    return actionMap[action] || 'GENERIC_ACTION';
  }

  /**
   * Detect current email provider
   */
  async detectEmailProvider(): Promise<'GMAIL' | 'OUTLOOK' | 'UNKNOWN'> {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.url) {
          resolve('UNKNOWN');
          return;
        }

        const url = tabs[0].url;
        if (url.includes('mail.google.com')) {
          resolve('GMAIL');
        } else if (url.includes('outlook')) {
          resolve('OUTLOOK');
        } else {
          resolve('UNKNOWN');
        }
      });
    });
  }

  /**
   * Check if we're on a supported email page
   */
  async isOnEmailPage(): Promise<boolean> {
    const provider = await this.detectEmailProvider();
    return provider !== 'UNKNOWN';
  }

  /**
   * Process emails one by one sequentially with detailed information retrieval
   */
  async processEmailsSequentially(
    maxCount: number = 50,
    includeDetails: boolean = false
  ): Promise<Email[]> {
    console.log(`[BrowserUse] Processing ${maxCount} emails sequentially...`);
    
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve([]);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { 
            action: 'PROCESS_EMAILS_SEQUENTIALLY', 
            maxCount,
            includeDetails 
          },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              resolve([]);
              return;
            }
            resolve(response?.emails || []);
          }
        );
      });
    });
  }

  /**
   * Get all emails with full content
   */
  async getAllEmailsWithContent(maxCount: number = 20): Promise<Email[]> {
    console.log(`[BrowserUse] Retrieving ${maxCount} emails with full content...`);
    
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve([]);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'GET_ALL_EMAILS_WITH_CONTENT', maxCount },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              resolve([]);
              return;
            }
            resolve(response?.emails || []);
          }
        );
      });
    });
  }

  /**
   * Enable keyboard navigation in mailbox
   */
  async enableKeyboardNavigation(): Promise<boolean> {
    console.log('[BrowserUse] Enabling keyboard navigation...');
    
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(false);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'ENABLE_KEYBOARD_NAV' },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              resolve(false);
              return;
            }
            resolve(response?.success || false);
          }
        );
      });
    });
  }

  /**
   * Disable keyboard navigation in mailbox
   */
  async disableKeyboardNavigation(): Promise<boolean> {
    console.log('[BrowserUse] Disabling keyboard navigation...');
    
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(false);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'DISABLE_KEYBOARD_NAV' },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error('[BrowserUse] Error:', chrome.runtime.lastError);
              resolve(false);
              return;
            }
            resolve(response?.success || false);
          }
        );
      });
    });
  }

  /**
   * Apply label based on email category
   */
  async applyCategoryLabel(emailId: string, category: string): Promise<boolean> {
    const labelName = this.mapCategoryToLabel(category);
    return this.applyLabel(emailId, labelName);
  }

  /**
   * Map email category to label name
   */
  private mapCategoryToLabel(category: string): string {
    const categoryMap: { [key: string]: string } = {
      'ACTION_REQUIRED': 'Action Required',
      'FYI': 'FYI',
      'BILLING': 'Billing',
      'RECRUITING': 'Recruiting',
      'PERSONAL': 'Personal',
      'PROMOTIONAL': 'Promotional',
      'SPAM': 'Spam',
      'NEWSLETTER': 'Newsletter',
      'SOCIAL': 'Social',
      'UPDATES': 'Updates',
    };
    
    return categoryMap[category] || category.replace(/_/g, ' ');
  }
}

