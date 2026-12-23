/**
 * Gmail Tool Adapter
 * Bridges Python Gmail tool concepts (from CrewAI) with browser automation
 * Maps IMAP-based operations to browser UI interactions
 */

import { BrowserUseAgent } from './browserUseAgent';
import { AutomationAgent } from './automationAgent';

/**
 * Gmail Tool Operations - Maps Python tool operations to browser actions
 */
export interface GmailToolOperation {
  tool: 'get_unread_emails' | 'delete_email' | 'organize_email' | 'save_email_draft' | 'empty_gmail_trash';
  parameters: Record<string, any>;
}

/**
 * Gmail Tool Result
 */
export interface GmailToolResult {
  success: boolean;
  data?: any;
  error?: string;
  metadata?: {
    emailsProcessed?: number;
    labelsApplied?: string[];
    draftSaved?: boolean;
  };
}

/**
 * Adapter that translates Python Gmail tool operations to browser automation
 * This allows the Zypher agent to use Python tool concepts while executing via browser
 */
export class GmailToolAdapter {
  private browserUseAgent: BrowserUseAgent;
  private automationAgent: AutomationAgent;

  constructor(
    browserUseAgent: BrowserUseAgent,
    automationAgent: AutomationAgent
  ) {
    this.browserUseAgent = browserUseAgent;
    this.automationAgent = automationAgent;
  }

  /**
   * Execute a Gmail tool operation using browser automation
   */
  async executeTool(operation: GmailToolOperation): Promise<GmailToolResult> {
    console.log(`[GmailToolAdapter] Executing tool: ${operation.tool}`, operation.parameters);

    try {
      switch (operation.tool) {
        case 'get_unread_emails':
          return await this.getUnreadEmails(operation.parameters.limit || 5);

        case 'delete_email':
          return await this.deleteEmail(
            operation.parameters.email_id,
            operation.parameters.reason || 'Deleted by agent'
          );

        case 'organize_email':
          return await this.organizeEmail(
            operation.parameters.email_id,
            operation.parameters.category,
            operation.parameters.priority,
            operation.parameters.should_star || false,
            operation.parameters.labels || []
          );

        case 'save_email_draft':
          return await this.saveEmailDraft(
            operation.parameters.subject,
            operation.parameters.body,
            operation.parameters.recipient,
            operation.parameters.thread_info
          );

        case 'empty_gmail_trash':
          return await this.emptyGmailTrash();

        default:
          return {
            success: false,
            error: `Unknown tool: ${operation.tool}`,
          };
      }
    } catch (error) {
      console.error(`[GmailToolAdapter] Error executing ${operation.tool}:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Get unread emails - Browser equivalent of GetUnreadEmailsTool
   */
  private async getUnreadEmails(limit: number): Promise<GmailToolResult> {
    try {
      // Ensure we're on Gmail
      await this.ensureGmailLoaded();

      // Extract unread emails using browser automation
      const emails = await this.browserUseAgent.extractEmails(limit);

      // Filter for unread emails (emails that are marked as unread)
      const unreadEmails = emails.filter(email => !email.isRead);

      return {
        success: true,
        data: unreadEmails,
        metadata: {
          emailsProcessed: unreadEmails.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Delete email - Browser equivalent of GmailDeleteTool
   * Moves email to Trash (not permanent deletion)
   */
  private async deleteEmail(emailId: string, reason: string): Promise<GmailToolResult> {
    try {
      console.log(`[GmailToolAdapter] Deleting email ${emailId}: ${reason}`);

      // Ensure we're on Gmail
      await this.ensureGmailLoaded();

      // Use browser automation to delete
      const success = await this.browserUseAgent.deleteEmail(emailId);

      if (success) {
        return {
          success: true,
          data: { email_id: emailId, reason },
          metadata: {
            emailsProcessed: 1,
          },
        };
      } else {
        return {
          success: false,
          error: 'Failed to delete email via browser automation',
        };
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Organize email - Browser equivalent of GmailOrganizeTool
   * Applies labels, stars, and priority markers
   */
  private async organizeEmail(
    emailId: string,
    category: string,
    priority: string,
    shouldStar: boolean,
    labels: string[]
  ): Promise<GmailToolResult> {
    try {
      console.log(`[GmailToolAdapter] Organizing email ${emailId}:`, {
        category,
        priority,
        shouldStar,
        labels,
      });

      await this.ensureGmailLoaded();

      const appliedLabels: string[] = [];

      // Apply labels
      for (const label of labels) {
        const success = await this.browserUseAgent.applyLabel(emailId, label);
        if (success) {
          appliedLabels.push(label);
        }
      }

      // Apply category-based label
      if (category) {
        const categoryLabel = this.mapCategoryToLabel(category);
        const success = await this.browserUseAgent.applyLabel(emailId, categoryLabel);
        if (success) {
          appliedLabels.push(categoryLabel);
        }
      }

      // Apply priority-based label
      if (priority === 'HIGH') {
        const success = await this.browserUseAgent.applyLabel(emailId, 'URGENT');
        if (success) {
          appliedLabels.push('URGENT');
        }
      }

      // Star email if needed
      if (shouldStar) {
        // Note: BrowserUseAgent doesn't have a star method yet, but we can add it
        // For now, we'll use the label system
        const success = await this.browserUseAgent.applyLabel(emailId, 'STARRED');
        if (success) {
          appliedLabels.push('STARRED');
        }
      }

      return {
        success: true,
        data: {
          email_id: emailId,
          category,
          priority,
          starred: shouldStar,
          labels: appliedLabels,
        },
        metadata: {
          labelsApplied: appliedLabels,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Save email draft - Browser equivalent of SaveDraftTool
   * Opens compose window, fills in details, and saves as draft
   */
  private async saveEmailDraft(
    subject: string,
    body: string,
    recipient: string,
    threadInfo?: any
  ): Promise<GmailToolResult> {
    try {
      console.log(`[GmailToolAdapter] Saving draft: ${subject} to ${recipient}`);

      await this.ensureGmailLoaded();

      // Step 1: Click Compose button
      const composeClicked = await this.automationAgent.executeAction({
        type: 'click',
        selector: 'div[role="button"][gh="cm"], div[gh="cm"], [aria-label*="Compose"]',
        description: 'Click Compose button',
      });

      if (!composeClicked.success) {
        return {
          success: false,
          error: 'Failed to open compose window',
        };
      }

      // Wait for compose window to appear
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Step 2: Fill in recipient (To field)
      const toFieldFilled = await this.automationAgent.executeAction({
        type: 'type',
        selector: 'input[aria-label*="To"], textarea[aria-label*="To"]',
        text: recipient,
        description: 'Fill in recipient',
      });

      if (!toFieldFilled.success) {
        return {
          success: false,
          error: 'Failed to fill recipient field',
        };
      }

      // Step 3: Fill in subject
      const subjectFilled = await this.automationAgent.executeAction({
        type: 'type',
        selector: 'input[name="subjectbox"], input[aria-label*="Subject"]',
        text: threadInfo ? `Re: ${subject}` : subject,
        description: 'Fill in subject',
      });

      if (!subjectFilled.success) {
        return {
          success: false,
          error: 'Failed to fill subject field',
        };
      }

      // Step 4: Fill in body
      const bodyFilled = await this.automationAgent.executeAction({
        type: 'type',
        selector: 'div[contenteditable="true"][aria-label*="Message"], div[contenteditable="true"][role="textbox"]',
        text: body,
        description: 'Fill in email body',
      });

      if (!bodyFilled.success) {
        return {
          success: false,
          error: 'Failed to fill body field',
        };
      }

      // Step 5: Close compose window (Gmail auto-saves drafts)
      // Or we can click the X button to close
      await this.automationAgent.executeAction({
        type: 'click',
        selector: 'div[aria-label*="Close"], div[aria-label*="Discard"]',
        description: 'Close compose window (draft auto-saved)',
      });

      return {
        success: true,
        data: {
          subject,
          recipient,
          body,
          thread_info: threadInfo,
        },
        metadata: {
          draftSaved: true,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Empty Gmail trash - Browser equivalent of EmptyTrashTool
   * Navigates to Trash folder and empties it
   */
  private async emptyGmailTrash(): Promise<GmailToolResult> {
    try {
      console.log('[GmailToolAdapter] Emptying Gmail trash...');

      await this.ensureGmailLoaded();

      // Step 1: Navigate to Trash folder
      const trashNav = await this.automationAgent.executeAction({
        type: 'click',
        selector: 'div.TN.bzz.aHS-bnx, a[href*="#trash"], div[role="link"][aria-label*="Trash"]',
        description: 'Navigate to Trash folder',
      });

      if (!trashNav.success) {
        return {
          success: false,
          error: 'Failed to navigate to Trash folder',
        };
      }

      // Wait for trash folder to load
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Step 2: Select all emails in trash
      const selectAll = await this.automationAgent.executeAction({
        type: 'click',
        selector: 'span.T-Jo.J-J5-Ji, div[role="checkbox"][aria-label*="Select all"]',
        description: 'Select all emails in trash',
      });

      if (!selectAll.success) {
        return {
          success: false,
          error: 'Failed to select all emails',
        };
      }

      // Step 3: Click "Delete forever" or "Empty Trash" button
      // This button appears when emails are selected
      await new Promise(resolve => setTimeout(resolve, 500));

      const deleteForever = await this.automationAgent.executeAction({
        type: 'click',
        selector: 'div[role="button"][aria-label*="Delete forever"], div[role="button"][aria-label*="Empty"]',
        description: 'Delete forever',
      });

      if (!deleteForever.success) {
        return {
          success: false,
          error: 'Failed to delete forever',
        };
      }

      // Step 4: Confirm deletion if dialog appears
      await new Promise(resolve => setTimeout(resolve, 1000));

      await this.automationAgent.executeAction({
        type: 'click',
        selector: 'button[aria-label*="Delete"], div[role="button"][aria-label*="Delete"]',
        description: 'Confirm deletion',
      });

      return {
        success: true,
        data: { message: 'Trash emptied successfully' },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Ensure Gmail is loaded and ready
   */
  private async ensureGmailLoaded(): Promise<void> {
    // Check if we're on Gmail
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const currentUrl = tabs[0]?.url || '';

    if (!currentUrl.includes('mail.google.com')) {
      // Navigate to Gmail
      await this.automationAgent.navigate('https://mail.google.com');
      await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for Gmail to load
    }

    // Wait a bit more for Gmail to fully initialize
    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  /**
   * Map category to Gmail label name
   */
  private mapCategoryToLabel(category: string): string {
    const categoryMap: Record<string, string> = {
      NEWSLETTERS: 'NEWSLETTERS',
      PROMOTIONS: 'PROMOTIONS',
      PERSONAL: 'PERSONAL',
      GITHUB: 'GITHUB',
      YOUTUBE: 'YOUTUBE',
      RECEIPTS_INVOICES: 'RECEIPTS_INVOICES',
      OTHER: 'OTHER',
      ACTION_REQUIRED: 'ACTION_REQUIRED',
      FYI: 'FYI',
      BILLING: 'BILLING',
      RECRUITING: 'RECRUITING',
      SPAM: 'SPAM',
      SOCIAL: 'SOCIAL',
      UPDATES: 'UPDATES',
    };

    return categoryMap[category] || category.toUpperCase();
  }
}
