import { SpeedConfig, type SpeedMultiplier, type TimingConfig } from '../utils/config';
import { StorageService } from '../utils/storage';

/**
 * Browser Automation Agent
 * Executes browser actions like clicking, typing, scrolling, and navigating
 * Inspired by Nanobrowser's action-execution capabilities
 */

export interface BrowserAction {
  type:
    | 'click'
    | 'type'
    | 'scroll'
    | 'navigate'
    | 'wait'
    | 'extract'
    | 'screenshot'
    | 'select'
    | 'hover'
    | 'pressKey';
  selector?: string;
  text?: string;
  url?: string;
  duration?: number;
  xpath?: string;
  key?: string;
  description: string;
}

export interface ActionResult {
  success: boolean;
  data?: any;
  error?: string;
  screenshot?: string;
}

export class AutomationAgent {
  private currentTabId: number | null = null;
  private speedMultiplier: SpeedMultiplier = 1;
  private timings: TimingConfig;

  constructor() {
    this.timings = SpeedConfig.getTimings(1);
  }

  /**
   * Reload speed settings from storage
   */
  async reloadSpeedSettings(): Promise<void> {
    try {
      const { speedMultiplier, timings } = await StorageService.getExecutionSpeedWithTimings();
      this.speedMultiplier = speedMultiplier;
      this.timings = timings;
      console.log(`[AutomationAgent] Speed settings loaded: ${speedMultiplier}x`);
    } catch (error) {
      console.error('[AutomationAgent] Error loading speed settings:', error);
    }
  }

  /**
   * Set speed multiplier directly (for runtime updates)
   */
  setSpeedMultiplier(speed: SpeedMultiplier): void {
    this.speedMultiplier = speed;
    this.timings = SpeedConfig.getTimings(speed);
    console.log(`[AutomationAgent] Speed set to: ${speed}x`);
  }

  /**
   * Get current speed multiplier
   */
  getSpeedMultiplier(): SpeedMultiplier {
    return this.speedMultiplier;
  }

  /**
   * Get current timings (adjusted for speed)
   */
  getTimings(): TimingConfig {
    return this.timings;
  }

  /**
   * Initialize the automation agent
   */
  async initialize(): Promise<void> {
    console.log('[AutomationAgent] Initializing...');
    
    // Load speed settings
    await this.reloadSpeedSettings();
    
    // Get current active tab
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]?.id) {
      this.currentTabId = tabs[0].id;
    }
  }

  /**
   * Execute a single browser action
   */
  async executeAction(action: BrowserAction): Promise<ActionResult> {
    console.log('[AutomationAgent] Executing action:', action);

    try {
      switch (action.type) {
        case 'click':
          return await this.click(action.selector!, action.xpath);
        case 'type':
          return await this.type(action.selector!, action.text!, action.xpath);
        case 'scroll':
          return await this.scroll(action.selector, action.xpath);
        case 'navigate':
          return await this.navigateInternal(action.url!);
        case 'wait':
          return await this.wait(action.duration || 1000);
        case 'extract':
          return await this.extract(action.selector!, action.xpath);
        case 'screenshot':
          return await this.screenshot();
        case 'select':
          return await this.select(action.selector!, action.text!, action.xpath);
        case 'hover':
          return await this.hover(action.selector!, action.xpath);
        case 'pressKey':
          return await this.pressKey(action.key!, action.selector, action.xpath);
        default:
          return {
            success: false,
            error: `Unknown action type: ${action.type}`,
          };
      }
    } catch (error) {
      console.error('[AutomationAgent] Error executing action:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Execute multiple actions in sequence
   */
  async executeActions(
    actions: BrowserAction[],
    onProgress?: (index: number, result: ActionResult) => void
  ): Promise<ActionResult[]> {
    const results: ActionResult[] = [];

    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      const result = await this.executeAction(action);
      results.push(result);

      if (onProgress) {
        onProgress(i, result);
      }

      // Stop on error
      if (!result.success) {
        console.error('[AutomationAgent] Action failed, stopping sequence');
        break;
      }

      // Small delay between actions (adjusted for speed)
      await this.wait(this.timings.ACTION_DELAY);
    }

    return results;
  }

  /**
   * Click on an element
   */
  private async click(selector: string, xpath?: string): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_CLICK',
      selector,
      xpath,
    });
  }

  /**
   * Type text into an element
   */
  private async type(
    selector: string,
    text: string,
    xpath?: string
  ): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_TYPE',
      selector,
      text,
      xpath,
    });
  }

  /**
   * Scroll to an element or by amount
   */
  private async scroll(selector?: string, xpath?: string): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_SCROLL',
      selector,
      xpath,
    });
  }

  /**
   * Navigate to a URL (public method for external use)
   */
  async navigate(url: string): Promise<ActionResult> {
    return this.navigateInternal(url);
  }

  /**
   * Check if a tab still exists
   */
  private async tabExists(tabId: number): Promise<boolean> {
    try {
      await chrome.tabs.get(tabId);
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Navigate to a URL (internal implementation)
   */
  private async navigateInternal(url: string): Promise<ActionResult> {
    try {
      console.log(`[AutomationAgent] Navigating to: ${url}`);
      
      // Check if current tab still exists, if not reset it
      if (this.currentTabId && !(await this.tabExists(this.currentTabId))) {
        console.log('[AutomationAgent] Current tab no longer exists, resetting...');
        this.currentTabId = null;
      }
      
      // Check if navigating to Gmail
      const isGmailUrl = this.isGmailUrl(url);
      
      if (isGmailUrl) {
        const existingGmailTab = await this.findExistingGmailTab();

        if (existingGmailTab?.id) {
          console.log('[AutomationAgent] Gmail already open, refreshing tab before reusing it');
          const updatedTab = await chrome.tabs.update(existingGmailTab.id, {
            url,
            active: true,
          });
          this.currentTabId = updatedTab.id || existingGmailTab.id;

          await this.refreshMailboxTab();

          console.log('[AutomationAgent] Successfully switched to Gmail tab');
          return { success: true };
        }
      }

      // No existing Gmail tab found (or not navigating to Gmail), proceed with new navigation
      if (!this.currentTabId) {
        // Create new tab and activate it immediately
        console.log('[AutomationAgent] Creating new tab...');
        const tab = await chrome.tabs.create({ url, active: true });
        this.currentTabId = tab.id || null;
        
        // Ensure tab is active and focused
        if (this.currentTabId && tab.windowId) {
          console.log('[AutomationAgent] Activating and focusing new tab...');
          await chrome.tabs.update(this.currentTabId, { active: true });
          await this.focusWindow(tab.windowId);
        }
      } else {
        // Update current tab and ensure it's active and focused
        console.log('[AutomationAgent] Updating current tab...');
        try {
          await chrome.tabs.update(this.currentTabId, { url, active: true });
          
          // Get window ID and focus it
          const tab = await chrome.tabs.get(this.currentTabId);
          if (tab.windowId) {
            console.log('[AutomationAgent] Focusing window...');
            await this.focusWindow(tab.windowId);
          }
        } catch (error) {
          // Tab was closed, create a new one
          console.log('[AutomationAgent] Tab was closed, creating new tab...');
          const tab = await chrome.tabs.create({ url, active: true });
          this.currentTabId = tab.id || null;
          
          if (this.currentTabId && tab.windowId) {
            await chrome.tabs.update(this.currentTabId, { active: true });
            await this.focusWindow(tab.windowId);
          }
        }
      }

      // Wait for page to load
      console.log('[AutomationAgent] Waiting for page to fully load...');
      await this.waitForPageLoad();
      
      // Verify navigation succeeded
      if (this.currentTabId) {
        try {
          const currentTab = await chrome.tabs.get(this.currentTabId);
          console.log(`[AutomationAgent] Navigation completed. Current URL: ${currentTab.url}`);
        } catch (error) {
          console.warn('[AutomationAgent] Could not verify navigation (tab may have been closed)');
        }
      }

      return { success: true };
    } catch (error) {
      console.error('[AutomationAgent] Navigation error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Wait for specified duration
   * For 4x speed, skip all waits (duration becomes 0)
   */
  private async wait(duration: number): Promise<ActionResult> {
    // For 4x speed, skip all waits
    if (this.speedMultiplier === 4) {
      return { success: true };
    }
    // For other speeds, use the provided duration (which should already be adjusted)
    await new Promise((resolve) => setTimeout(resolve, duration));
    return { success: true };
  }

  /**
   * Extract data from element(s)
   */
  private async extract(selector: string, xpath?: string): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_EXTRACT',
      selector,
      xpath,
    });
  }

  /**
   * Take a screenshot of the current page
   */
  private async screenshot(): Promise<ActionResult> {
    try {
      if (!this.currentTabId) {
        return { success: false, error: 'No active tab' };
      }

      const dataUrl = await chrome.tabs.captureVisibleTab({
        format: 'png',
      });

      return {
        success: true,
        data: dataUrl,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Select an option from dropdown
   */
  private async select(
    selector: string,
    value: string,
    xpath?: string
  ): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_SELECT',
      selector,
      value,
      xpath,
    });
  }

  /**
   * Hover over an element
   */
  private async hover(selector: string, xpath?: string): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_HOVER',
      selector,
      xpath,
    });
  }

  /**
   * Press a keyboard key
   */
  private async pressKey(
    key: string,
    selector?: string,
    xpath?: string
  ): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'AUTOMATION_PRESS_KEY',
      key,
      selector,
      xpath,
    });
  }

  /**
   * Get current page information
   */
  async getPageInfo(): Promise<{
    url: string;
    title: string;
    html?: string;
  } | null> {
    if (!this.currentTabId) {
      return null;
    }

    return new Promise((resolve) => {
      chrome.tabs.sendMessage(
        this.currentTabId!,
        {
          action: 'GET_PAGE_INFO',
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  /**
   * Get detailed Gmail page state for planning
   */
  async getGmailPageState(): Promise<{
    isGmail: boolean;
    isSearchActive: boolean;
    searchQuery: string | null;
    areEmailsSelected: boolean;
    selectedEmailCount: number;
    isInboxView: boolean;
    isEmailThreadOpen: boolean;
  } | null> {
    if (!this.currentTabId) {
      return null;
    }

    return new Promise((resolve) => {
      chrome.tabs.sendMessage(
        this.currentTabId!,
        {
          action: 'GET_GMAIL_PAGE_STATE',
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
          } else {
            resolve(response?.state || null);
          }
        }
      );
    });
  }

  /**
   * Find elements on page
   */
  async findElements(
    selector: string,
    xpath?: string
  ): Promise<Array<{ text: string; value?: string; id?: string }>> {
    if (!this.currentTabId) {
      return [];
    }

    return new Promise((resolve) => {
      chrome.tabs.sendMessage(
        this.currentTabId!,
        {
          action: 'FIND_ELEMENTS',
          selector,
          xpath,
        },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve([]);
          } else {
            resolve(response?.elements || []);
          }
        }
      );
    });
  }

  /**
   * Wait for page to fully load
   */
  private async waitForPageLoad(): Promise<void> {
    if (!this.currentTabId) return;

    // Check if tab still exists
    if (!(await this.tabExists(this.currentTabId))) {
      console.warn('[AutomationAgent] Tab no longer exists, cannot wait for page load');
      return;
    }

    return new Promise((resolve) => {
      let checkCount = 0;
      // Adjust max checks based on speed (faster speed = fewer checks needed)
      const maxChecks = Math.max(20, Math.round(50 / this.speedMultiplier));
      const checkInterval = this.timings.PAGE_LOAD_CHECK_INTERVAL;
      const pageLoadWait = this.timings.PAGE_LOAD_WAIT;
      
      const checkComplete = () => {
        if (checkCount >= maxChecks) {
          console.log('[AutomationAgent] Page load timeout, continuing anyway...');
          resolve();
          return;
        }
        
        chrome.tabs.get(this.currentTabId!, (tab) => {
          if (chrome.runtime.lastError) {
            console.error('[AutomationAgent] Error checking tab:', chrome.runtime.lastError);
            resolve();
            return;
          }
          
          if (tab.status === 'complete') {
            // Page status is complete, give it a bit more time for JavaScript to initialize
            console.log(`[AutomationAgent] Page loaded, waiting ${pageLoadWait}ms for initialization...`);
            setTimeout(() => resolve(), pageLoadWait);
          } else {
            // Page still loading, check again
            checkCount++;
            setTimeout(checkComplete, checkInterval);
          }
        });
      };
      
      checkComplete();
    });
  }

  /**
   * Determine if URL points to Gmail
   */
  private isGmailUrl(url: string): boolean {
    const normalized = url.toLowerCase();
    return normalized.includes('mail.google.com') || normalized.includes('gmail.com');
  }

  /**
   * Find an existing Gmail tab across all windows
   */
  private async findExistingGmailTab(): Promise<chrome.tabs.Tab | undefined> {
    const tabs = await chrome.tabs.query({});
    return tabs.find((tab) => {
      if (!tab.url) return false;
      return this.isGmailUrl(tab.url);
    });
  }

  /**
   * Activate and focus a window by ID
   */
  private async focusWindow(windowId?: number): Promise<void> {
    if (windowId !== undefined) {
      try {
        await chrome.windows.update(windowId, { focused: true });
      } catch (error) {
        console.warn('[AutomationAgent] Could not focus window:', error);
      }
    }
  }

  private async getTabInfo(tabId: number): Promise<chrome.tabs.Tab | null> {
    return new Promise((resolve) => {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError) {
          console.warn('[AutomationAgent] Unable to fetch tab info:', chrome.runtime.lastError);
          resolve(null);
        } else {
          resolve(tab);
        }
      });
    });
  }

  private async reloadTab(tabId: number, options?: chrome.tabs.ReloadProperties): Promise<void> {
    return new Promise((resolve) => {
      chrome.tabs.reload(tabId, options, () => {
        if (chrome.runtime.lastError) {
          console.warn('[AutomationAgent] Tab reload warning:', chrome.runtime.lastError);
        }
        resolve();
      });
    });
  }

  async refreshMailboxTab(): Promise<boolean> {
    if (!this.currentTabId) {
      return false;
    }

    // Check if tab still exists
    if (!(await this.tabExists(this.currentTabId))) {
      console.warn('[AutomationAgent] Tab no longer exists, cannot refresh mailbox');
      this.currentTabId = null;
      return false;
    }

    const tab = await this.getTabInfo(this.currentTabId);
    if (!tab?.url || !this.isGmailUrl(tab.url)) {
      return false;
    }

    try {
      await chrome.tabs.update(this.currentTabId, { active: true });
      if (tab.windowId !== undefined) {
        await this.focusWindow(tab.windowId);
      }

      await this.reloadTab(this.currentTabId, { bypassCache: true });
      await this.injectContentScript(this.currentTabId);
      await this.waitForPageLoad();

      console.log('[AutomationAgent] Refreshed Gmail tab to ensure UI elements are available');
      return true;
    } catch (error) {
      console.error('[AutomationAgent] Error refreshing mailbox tab:', error);
      // Tab might have been closed during refresh
      if (error instanceof Error && error.message.includes('No tab with id')) {
        this.currentTabId = null;
      }
      return false;
    }
  }

  /**
   * Send automation message with retry + content-script injection
   */
  private async sendAutomationAction(message: {
    action: string;
    selector?: string;
    xpath?: string;
    text?: string;
    value?: string;
    key?: string;
    positions?: number[];
    count?: number;
  }): Promise<ActionResult> {
    if (!this.currentTabId) {
      return { success: false, error: 'No active tab' };
    }

    // Check if tab still exists
    if (!(await this.tabExists(this.currentTabId))) {
      console.warn('[AutomationAgent] Tab no longer exists, resetting currentTabId');
      this.currentTabId = null;
      return { success: false, error: 'Tab no longer exists' };
    }

    const MAX_SEND_ATTEMPTS = 3;
    let result: ActionResult = {
      success: false,
      error: 'Unable to send message',
    };

    const sendMessage = (): Promise<ActionResult> => {
      return new Promise((resolve) => {
        chrome.tabs.sendMessage(this.currentTabId!, message, (response) => {
          if (chrome.runtime.lastError) {
            const errorMsg = chrome.runtime.lastError.message || 'Unknown error';
            // Check if tab was closed
            if (errorMsg.includes('No tab with id')) {
              this.currentTabId = null;
            }
            resolve({
              success: false,
              error: errorMsg,
            });
          } else {
            resolve(response || { success: true });
          }
        });
      });
    };

    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
      // Re-check tab existence before each attempt
      if (this.currentTabId && !(await this.tabExists(this.currentTabId))) {
        this.currentTabId = null;
        return { success: false, error: 'Tab was closed during operation' };
      }

      result = await sendMessage();

      if (result.success) {
        return result;
      }

      const connectionIssue =
        result.error &&
        /(Receiving end does not exist|Could not establish connection)/i.test(
          result.error
        );

      if (!connectionIssue || attempt === MAX_SEND_ATTEMPTS) {
        break;
      }

      console.warn(
        '[AutomationAgent] Connection issue detected, reloading tab before retrying (attempt',
        attempt + 1,
        'of',
        MAX_SEND_ATTEMPTS,
        ')'
      );
      await this.reloadTabAndInjectContent();
    }

    return result;
  }

  /**
   * Inject the content script manually in case Gmail tab existed before extension load
   */
  private async injectContentScript(tabId: number): Promise<boolean> {
    try {
      // Check if content script is already injected by checking for the marker
      const checkResult = await chrome.tabs.sendMessage(tabId, { action: 'CHECK_INITIALIZED' }).catch(() => null);
      if (checkResult?.initialized) {
        console.log('[AutomationAgent] Content script already initialized, skipping injection');
        return true;
      }

      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js'],
      });
      console.log('[AutomationAgent] Injected content script into tab');
      return true;
    } catch (error) {
      // If error is about script already injected, that's okay
      const errorMsg = error instanceof Error ? error.message : String(error);
      if (errorMsg.includes('Cannot access') || errorMsg.includes('already been injected')) {
        console.log('[AutomationAgent] Content script already present, continuing...');
        return true;
      }
      console.warn('[AutomationAgent] Failed to inject content script:', error);
      return false;
    }
  }

  /**
   * Reload the current tab and re-inject the content script so mail web apps reconnect
   */
  private async reloadTabAndInjectContent(): Promise<void> {
    if (!this.currentTabId) {
      return;
    }

    // Check if tab still exists
    if (!(await this.tabExists(this.currentTabId))) {
      console.warn('[AutomationAgent] Tab no longer exists, cannot reload');
      this.currentTabId = null;
      return;
    }

    try {
      console.log('[AutomationAgent] Reloading tab to restore content script connection');
      await this.reloadTab(this.currentTabId, { bypassCache: true });
      await this.delay(this.timings.TAB_RELOAD_WAIT);
      await this.injectContentScript(this.currentTabId);
      await this.delay(this.timings.CONTENT_INJECT_WAIT);
    } catch (error) {
      console.error('[AutomationAgent] Error reloading tab:', error);
      // Tab might have been closed during reload
      if (error instanceof Error && error.message.includes('No tab with id')) {
        this.currentTabId = null;
      }
    }
  }

  private delay(duration: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, duration));
  }

  /**
   * Set the current active tab
   */
  setActiveTab(tabId: number): void {
    this.currentTabId = tabId;
  }

  /**
   * Get the current active tab ID
   */
  getCurrentTabId(): number | null {
    return this.currentTabId;
  }

  /**
   * Select specific emails by position (1-indexed)
   * @param positions Array of positions (e.g., [1] for first email, [1,2,3,4,5] for first 5 emails)
   */
  async selectEmailsByPosition(positions: number[]): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'SELECT_EMAILS_BY_POSITION',
      positions,
    });
  }

  /**
   * Select first N emails
   * @param count Number of emails to select
   */
  async selectFirstNEmails(count: number): Promise<ActionResult> {
    return this.sendAutomationAction({
      action: 'SELECT_FIRST_N_EMAILS',
      count,
    });
  }

  /**
   * Get count of email checkboxes in current view
   */
  async getEmailCheckboxesCount(): Promise<number> {
    const result = await this.sendAutomationAction({
      action: 'GET_EMAIL_CHECKBOXES_COUNT',
    });
    return result.success ? (result.data?.count || 0) : 0;
  }
}

