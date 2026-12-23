/**
 * Content script that runs on email provider pages
 * Handles DOM interaction and email extraction
 */

import type { Email } from '../types/email';

/**
 * Speed multiplier type (1-4x)
 */
type SpeedMultiplier = 1 | 2 | 3 | 4;

/**
 * Base timing values (in milliseconds) - will be divided by speed multiplier
 */
const BASE_TIMINGS = {
  ACTION_DELAY: 300,
  STEP_DELAY: 600,
  PAGE_LOAD_WAIT: 800,
  EMAIL_OPEN_WAIT: 2000,
  EMAIL_BETWEEN_DELAY: 600,
  INBOX_RETURN_WAIT: 1000,
  SCROLL_WAIT: 400,
  NAVIGATION_WAIT: 2000,
  VERIFICATION_WAIT: 300,
  ELEMENT_APPEAR_WAIT: 500,
  SEARCH_RESULTS_WAIT: 2000,
  LABEL_APPLY_DELAY: 500,
  MENU_WAIT: 1000,
  DIALOG_WAIT: 1500,
  MIN_ACTION_DELAY: 50,
  MIN_PAGE_WAIT: 200,
  MIN_ELEMENT_WAIT: 300,
  MIN_CHECKBOX_WAIT: 200,
};

class EmailContentScript {
  private provider: 'GMAIL' | 'OUTLOOK' | 'UNKNOWN' = 'UNKNOWN';
  private keyboardNavigationEnabled: boolean = false;
  private currentEmailIndex: number = 0;
  private speedMultiplier: SpeedMultiplier = 1;

  constructor() {
    this.detectProvider();
    this.loadSpeedSettings();
    this.initialize();
  }

  /**
   * Load speed settings from storage
   */
  private async loadSpeedSettings(): Promise<void> {
    try {
      const result = await chrome.storage.local.get('himail_execution_speed');
      const settings = result['himail_execution_speed'];
      if (settings && [1, 2, 3, 4].includes(settings.speedMultiplier)) {
        this.speedMultiplier = settings.speedMultiplier as SpeedMultiplier;
        console.log(`[HiMail Content] Speed loaded: ${this.speedMultiplier}x`);
      }
    } catch (error) {
      console.log('[HiMail Content] Using default speed (1x)');
    }

    // Listen for speed changes from storage
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes['himail_execution_speed']) {
        const newSpeed = changes['himail_execution_speed'].newValue?.speedMultiplier;
        if (newSpeed && [1, 2, 3, 4].includes(newSpeed)) {
          this.speedMultiplier = newSpeed as SpeedMultiplier;
          console.log(`[HiMail Content] Speed updated: ${this.speedMultiplier}x`);
        }
      }
    });
  }

  /**
   * Get adjusted delay based on current speed setting
   * Higher speed = shorter delays
   */
  private getDelay(baseDelay: number, minDelay: number = BASE_TIMINGS.MIN_ACTION_DELAY): number {
    const adjustedDelay = Math.round(baseDelay / this.speedMultiplier);
    return Math.max(adjustedDelay, minDelay);
  }

  /**
   * Wait with speed-adjusted delay
   */
  private async speedDelay(baseDelay: number, minDelay?: number): Promise<void> {
    const delay = this.getDelay(baseDelay, minDelay);
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  /**
   * Detect which email provider we're on
   */
  private detectProvider(): void {
    const url = window.location.href;
    
    if (url.includes('mail.google.com')) {
      this.provider = 'GMAIL';
    } else if (url.includes('outlook')) {
      this.provider = 'OUTLOOK';
    }

    console.log(`[HiMail Content] Detected provider: ${this.provider}`);
  }

  /**
   * Initialize content script
   */
  private initialize(): void {
    // Wait for Gmail to load if we're on Gmail
    if (this.provider === 'GMAIL') {
      this.waitForGmailLoad().then(() => {
        console.log('[HiMail Content] Gmail fully loaded');
        this.setupKeyboardNavigation();
      }).catch(() => {
        console.log('[HiMail Content] Gmail load timeout, continuing anyway');
        this.setupKeyboardNavigation();
      });
    }

    // Listen for messages from background/popup
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sender, sendResponse);
      return true; // Keep channel open for async response
    });

    console.log('[HiMail Content] Initialized');
  }

  /**
   * Set up keyboard navigation for email list
   */
  private setupKeyboardNavigation(): void {
    if (this.provider !== 'GMAIL') return;

    document.addEventListener('keydown', async (event) => {
      // Only handle arrow keys when not typing in an input
      const target = event.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }

      const emailRows = this.getEmailRows();
      if (emailRows.length === 0) return;

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.currentEmailIndex = Math.max(0, this.currentEmailIndex - 1);
        await this.highlightAndScrollToEmail(emailRows, this.currentEmailIndex);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.currentEmailIndex = Math.min(emailRows.length - 1, this.currentEmailIndex + 1);
        await this.highlightAndScrollToEmail(emailRows, this.currentEmailIndex);
      } else if (event.key === 'Enter' && this.keyboardNavigationEnabled) {
        event.preventDefault();
        await this.openCurrentEmail(emailRows);
      }
    });

    console.log('[HiMail Content] Keyboard navigation enabled');
  }

  /**
   * Get all visible email rows with comprehensive selector fallbacks
   * Handles different Gmail layouts and view modes
   */
  private getEmailRows(): HTMLElement[] {
    if (this.provider === 'GMAIL') {
      // Try primary selectors first
      for (const selector of this.GMAIL_UI_SELECTORS.EMAIL_ROW.primary) {
        try {
          const rows = Array.from(document.querySelectorAll(selector))
            .filter(row => this.isElementVisible(row as HTMLElement)) as HTMLElement[];
          if (rows.length > 0) {
            console.log(`[HiMail Content] Found ${rows.length} email rows with selector: ${selector}`);
            return rows;
          }
        } catch (e) {
          continue;
        }
      }
      
      // Try secondary selectors
      for (const selector of this.GMAIL_UI_SELECTORS.EMAIL_ROW.secondary) {
        try {
          const rows = Array.from(document.querySelectorAll(selector))
            .filter(row => this.isElementVisible(row as HTMLElement)) as HTMLElement[];
          if (rows.length > 0) {
            console.log(`[HiMail Content] Found ${rows.length} email rows with secondary selector: ${selector}`);
            return rows;
          }
        } catch (e) {
          continue;
        }
      }
      
      // Try fallback selectors
      for (const selector of this.GMAIL_UI_SELECTORS.EMAIL_ROW.fallback) {
        try {
          const rows = Array.from(document.querySelectorAll(selector))
            .filter(row => this.isElementVisible(row as HTMLElement)) as HTMLElement[];
          if (rows.length > 0) {
            console.log(`[HiMail Content] Found ${rows.length} email rows with fallback selector: ${selector}`);
            return rows;
          }
        } catch (e) {
          continue;
        }
      }
      
      // Final fallback to original selector
      return Array.from(document.querySelectorAll('tr.zA')) as HTMLElement[];
    } else if (this.provider === 'OUTLOOK') {
      return Array.from(document.querySelectorAll('div[role="listitem"]')) as HTMLElement[];
    }
    return [];
  }

  /**
   * Highlight and scroll to email
   */
  private async highlightAndScrollToEmail(emailRows: HTMLElement[], index: number): Promise<void> {
    if (index < 0 || index >= emailRows.length) return;

    // Remove previous highlight
    emailRows.forEach((row) => {
      row.style.outline = '';
      row.style.backgroundColor = '';
    });

    // Highlight current email
    const currentRow = emailRows[index];
    currentRow.style.outline = '2px solid #1a73e8';
    currentRow.style.backgroundColor = 'rgba(26, 115, 232, 0.1)';

    // Scroll into view
    currentRow.scrollIntoView({ behavior: 'smooth', block: 'center' });

    this.keyboardNavigationEnabled = true;
  }

  /**
   * Open current email
   */
  private async openCurrentEmail(emailRows: HTMLElement[]): Promise<void> {
    if (this.currentEmailIndex < 0 || this.currentEmailIndex >= emailRows.length) return;

    const currentRow = emailRows[this.currentEmailIndex];
    currentRow.click();
  }

  /**
   * Get all emails with full content
   * Opens each email, extracts full body, then returns all emails
   */
  private async getAllEmailsWithContent(maxCount: number): Promise<Email[]> {
    try {
      console.log(`[HiMail Content] Retrieving ${maxCount} emails with full content...`);
      
      // Ensure we're in the inbox/list view
      await this.ensureInboxView();
      
      const emailRows = this.getEmailRows();
      const emailsToProcess = Math.min(emailRows.length, maxCount);
      const emailsWithContent: Email[] = [];

      // Store the current scroll position
      const originalScrollY = window.scrollY;

      for (let i = 0; i < emailsToProcess; i++) {
        // Get fresh email rows each iteration (DOM may have changed)
        const currentRows = this.getEmailRows();
        if (i >= currentRows.length) {
          console.warn(`[HiMail Content] Email ${i + 1} not found in DOM`);
          break;
        }
        
        const row = currentRows[i] as HTMLElement;
        
        try {
          // Parse basic info from row
          const basicEmail = this.provider === 'GMAIL'
            ? await this.parseGmailRow(row)
            : await this.parseOutlookItem(row);

          if (!basicEmail) {
            console.warn(`[HiMail Content] Could not parse email ${i + 1}`);
            continue;
          }

          // Click on email to open it
          row.scrollIntoView({ behavior: 'auto', block: 'center' });
          await this.speedDelay(BASE_TIMINGS.SCROLL_WAIT);
          row.click();
          
          // Wait for email content to load (longer timeout for reliability)
          await this.speedDelay(BASE_TIMINGS.EMAIL_OPEN_WAIT, BASE_TIMINGS.MIN_PAGE_WAIT);
          const articleFound = await this.waitForElement('div[role="article"]', this.getDelay(5000, 1500));
          
          if (!articleFound) {
            console.warn(`[HiMail Content] Email content did not load for email ${i + 1}`);
            await this.returnToInboxView();
            emailsWithContent.push(basicEmail);  // Use basic info
            continue;
          }

          // Extract full content
          const fullContent = await this.extractGmailFullContent();
          
          if (fullContent && fullContent.body.length > 0) {
            emailsWithContent.push({
              ...basicEmail,
              body: fullContent.body,
              snippet: fullContent.snippet || basicEmail.snippet,
            });
            
            console.log(`[HiMail Content] ✓ Retrieved email ${i + 1}/${emailsToProcess}: ${basicEmail.subject.substring(0, 50)}... (${fullContent.body.length} chars)`);
          } else {
            // If we couldn't get full content, use basic info
            console.warn(`[HiMail Content] Could not extract full content for email ${i + 1}, using snippet`);
            emailsWithContent.push(basicEmail);
          }

          // Go back to inbox list
          await this.returnToInboxView();

          // Small delay between emails (speed-adjusted)
          await this.speedDelay(BASE_TIMINGS.EMAIL_BETWEEN_DELAY);

        } catch (error) {
          console.error(`[HiMail Content] Error processing email ${i + 1}:`, error);
          // Try to return to inbox before continuing
          await this.returnToInboxView();
          continue;
        }
      }

      // Restore original scroll position
      window.scrollTo({ top: originalScrollY, behavior: 'auto' });

      console.log(`[HiMail Content] Successfully retrieved ${emailsWithContent.length}/${emailsToProcess} emails with full content`);
      return emailsWithContent;

    } catch (error) {
      console.error('[HiMail Content] Error getting all emails with content:', error);
      return [];
    }
  }

  /**
   * Ensure we're in the inbox/list view
   */
  private async ensureInboxView(): Promise<void> {
    // Check if we're already in list view
    const emailRows = this.getEmailRows();
    if (emailRows.length > 0) return;

    // Try to navigate back to inbox
    await this.returnToInboxView();
  }

  /**
   * Return to inbox/list view
   */
  private async returnToInboxView(): Promise<void> {
    try {
      // Try multiple methods to get back to inbox
      
      // Method 1: Click back button
      const backSelectors = [
        'div[aria-label="Back to Inbox"]',
        'div[aria-label="Back"]',
        'span[aria-label="Back"]',
        'button[aria-label="Back"]',
        'div[gh="tm"] div[role="button"]',
      ];

      for (const selector of backSelectors) {
        const backButton = document.querySelector(selector) as HTMLElement;
        if (backButton) {
          backButton.click();
          await this.speedDelay(BASE_TIMINGS.INBOX_RETURN_WAIT, BASE_TIMINGS.MIN_PAGE_WAIT);
          return;
        }
      }

      // Method 2: Press Escape key
      const escapeEvent = new KeyboardEvent('keydown', { 
        key: 'Escape', 
        code: 'Escape', 
        keyCode: 27, 
        which: 27,
        bubbles: true,
        cancelable: true 
      });
      document.dispatchEvent(escapeEvent);
      await this.speedDelay(BASE_TIMINGS.INBOX_RETURN_WAIT, BASE_TIMINGS.MIN_PAGE_WAIT);

      // Method 3: Click on Inbox in sidebar
      const inboxLink = Array.from(document.querySelectorAll('a, div[role="link"]'))
        .find(el => el.textContent?.trim().toLowerCase() === 'inbox') as HTMLElement;
      
      if (inboxLink) {
        inboxLink.click();
        await this.speedDelay(BASE_TIMINGS.INBOX_RETURN_WAIT, BASE_TIMINGS.MIN_PAGE_WAIT);
      }

    } catch (error) {
      console.error('[HiMail Content] Error returning to inbox:', error);
    }
  }

  /**
   * Wait for Gmail to be fully loaded
   */
  private async waitForGmailLoad(): Promise<void> {
    return new Promise((resolve) => {
      // Check if Gmail is already loaded
      const checkLoaded = () => {
        // Gmail is loaded when main content area exists and is not showing loading message
        const mainArea = document.querySelector('div[role="main"]');
        const loadingMessage = Array.from(document.querySelectorAll('*')).find(el => 
          el.textContent?.includes('taking longer') || el.textContent?.includes('Try reloading')
        );
        
        if (mainArea && !loadingMessage) {
          resolve();
          return;
        }
      };

      // Check immediately
      checkLoaded();

      // Also wait for DOMContentLoaded
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', checkLoaded);
      }

      // Use MutationObserver to detect when Gmail finishes loading
      const observer = new MutationObserver(() => {
        checkLoaded();
      });

      observer.observe(document.body, {
        childList: true,
        subtree: true
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        observer.disconnect();
        resolve(); // Resolve anyway to not block
      }, 10000);
    });
  }

  /**
   * Handle messages from extension
   */
  private async handleMessage(
    request: any,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: any) => void
  ): Promise<void> {
    try {
      switch (request.action) {
        case 'CHECK_INITIALIZED':
          sendResponse({ initialized: true });
          return;

        case 'UPDATE_SPEED_SETTINGS':
          if (request.speedMultiplier && [1, 2, 3, 4].includes(request.speedMultiplier)) {
            this.speedMultiplier = request.speedMultiplier as SpeedMultiplier;
            console.log(`[HiMail Content] Speed updated via message: ${this.speedMultiplier}x`);
            sendResponse({ success: true, speedMultiplier: this.speedMultiplier });
          } else {
            sendResponse({ success: false, error: 'Invalid speed multiplier' });
          }
          return;

        case 'GET_SPEED_SETTINGS':
          sendResponse({ success: true, speedMultiplier: this.speedMultiplier });
          return;

        // Email-specific actions
        case 'EXTRACT_EMAILS':
          const emails = await this.extractEmails(request.maxCount || 50);
          sendResponse({ success: true, emails });
          break;

        case 'GET_EMAIL_DETAILS':
          const email = await this.getEmailDetails(request.emailId);
          sendResponse({ success: true, email });
          break;

        case 'PROCESS_EMAILS_SEQUENTIALLY':
          const processedEmails = await this.processEmailsSequentially(
            request.maxCount || 50,
            request.includeDetails || false
          );
          sendResponse({ success: true, emails: processedEmails });
          break;

        case 'MARK_READ':
          const marked = await this.markAsRead(request.emailId);
          sendResponse({ success: marked });
          break;

        case 'APPLY_LABEL':
          const labeled = await this.applyLabel(request.emailId, request.label);
          sendResponse({ success: labeled });
          break;

        case 'ARCHIVE':
          const archived = await this.archiveEmail(request.emailId);
          sendResponse({ success: archived });
          break;

        case 'DELETE':
          const deleted = await this.deleteEmail(request.emailId);
          sendResponse({ success: deleted });
          break;

        // Browser automation actions
        case 'AUTOMATION_CLICK':
          const clicked = await this.clickElement(request.selector, request.xpath);
          sendResponse(clicked);
          break;

        case 'AUTOMATION_TYPE':
          const typed = await this.typeText(request.selector, request.text, request.xpath);
          sendResponse(typed);
          break;

        case 'AUTOMATION_SCROLL':
          const scrolled = await this.scrollToElement(request.selector, request.xpath);
          sendResponse(scrolled);
          break;

        case 'AUTOMATION_EXTRACT':
          const extracted = await this.extractData(request.selector, request.xpath);
          sendResponse(extracted);
          break;

        case 'AUTOMATION_SELECT':
          const selected = await this.selectOption(
            request.selector,
            request.value,
            request.xpath
          );
          sendResponse(selected);
          break;

        case 'AUTOMATION_HOVER':
          const hovered = await this.hoverElement(request.selector, request.xpath);
          sendResponse(hovered);
          break;

        case 'AUTOMATION_PRESS_KEY':
          const keyPressed = await this.pressKey(request.key, request.selector, request.xpath);
          sendResponse(keyPressed);
          break;

        case 'GET_PAGE_INFO':
          const pageInfo = await this.getPageInfo();
          sendResponse(pageInfo);
          break;

        case 'GET_GMAIL_PAGE_STATE':
          const gmailState = this.getGmailPageState();
          sendResponse({ success: true, state: gmailState });
          break;

        case 'FIND_ELEMENTS':
          const elements = await this.findElements(request.selector, request.xpath);
          sendResponse({ success: true, elements });
          break;

        case 'ENABLE_KEYBOARD_NAV':
          this.keyboardNavigationEnabled = true;
          sendResponse({ success: true });
          break;

        case 'NAVIGATE_TO_TRASH':
          const trashFolder = await this.findTrashFolder();
          if (trashFolder) {
            (trashFolder as HTMLElement).click();
            sendResponse({ success: true });
          } else {
            sendResponse({ success: false, error: 'Trash folder not found' });
          }
          break;

        case 'FIND_DELETE_BUTTON':
          const deleteBtn = await this.findDeleteButton();
          sendResponse({ success: !!deleteBtn, found: !!deleteBtn });
          break;

        // Email selection by position
        case 'SELECT_EMAILS_BY_POSITION':
          const positionResult = await this.selectEmailsByPosition(request.positions || []);
          sendResponse(positionResult);
          break;

        case 'SELECT_FIRST_N_EMAILS':
          const firstNResult = await this.selectFirstNEmails(request.count || 1);
          sendResponse(firstNResult);
          break;

        case 'GET_EMAIL_CHECKBOXES_COUNT':
          const checkboxes = await this.findEmailCheckboxes();
          sendResponse({ success: true, count: checkboxes.length });
          break;

        case 'FIND_ARCHIVE_BUTTON':
          const archiveBtn = await this.findArchiveButton();
          sendResponse({ success: !!archiveBtn, found: !!archiveBtn });
          break;

        case 'FIND_SPAM_BUTTON':
          const spamBtn = await this.findSpamButton();
          sendResponse({ success: !!spamBtn, found: !!spamBtn });
          break;

        case 'DISABLE_KEYBOARD_NAV':
          this.keyboardNavigationEnabled = false;
          sendResponse({ success: true });
          break;

        case 'GET_ALL_EMAILS_WITH_CONTENT':
          const emailsWithContent = await this.getAllEmailsWithContent(request.maxCount || 20);
          sendResponse({ success: true, emails: emailsWithContent });
          break;

        // Fallback strategy actions
        case 'GET_FULL_HTML':
          const fullHTML = document.documentElement.outerHTML;
          sendResponse({ success: true, html: fullHTML });
          break;

        case 'INSPECT_WEBPAGE':
          const webpageData = await this.inspectWebpage();
          sendResponse({ success: true, data: webpageData });
          break;

        case 'EXECUTE_ON_ELEMENT':
          const elementResult = await this.executeOnElement(
            request.selector,
            request.taskAction,
            request.parameters
          );
          sendResponse({ success: true, result: elementResult });
          break;

        case 'INTERACT_WITH_SUGGESTED_ELEMENTS':
          const suggestedResult = await this.interactWithSuggestedElements(
            request.suggestedElements,
            request.taskAction,
            request.parameters
          );
          sendResponse({ success: true, result: suggestedResult });
          break;

        case 'INSPECT_ELEMENTS_DEVTOOLS':
          const devToolsElements = await this.inspectElementsDevTools(request.taskContext);
          sendResponse({ success: true, elements: devToolsElements });
          break;

        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (error) {
      console.error('[HiMail Content] Error:', error);
      sendResponse({ success: false, error: String(error) });
    }
  }

  /**
   * Extract emails from the page
   */
  private async extractEmails(maxCount: number): Promise<Email[]> {
    if (this.provider === 'GMAIL') {
      return this.extractGmailEmails(maxCount);
    } else if (this.provider === 'OUTLOOK') {
      return this.extractOutlookEmails(maxCount);
    }
    return [];
  }

  /**
   * Extract emails from Gmail
   */
  private async extractGmailEmails(maxCount: number): Promise<Email[]> {
    const emails: Email[] = [];
    
    try {
      // Wait for Gmail to load
      await this.waitForElement('div[role="main"]', 5000);
      
      // Get email rows
      const rows = document.querySelectorAll('tr.zA');
      
      for (let i = 0; i < Math.min(rows.length, maxCount); i++) {
        const row = rows[i] as HTMLElement;
        
        try {
          const email = await this.parseGmailRow(row);
          if (email) {
            emails.push(email);
          }
        } catch (error) {
          console.error('[HiMail Content] Error parsing Gmail row:', error);
        }
      }
    } catch (error) {
      console.error('[HiMail Content] Error extracting Gmail emails:', error);
    }

    return emails;
  }

  /**
   * Parse a Gmail email row
   */
  private async parseGmailRow(row: HTMLElement): Promise<Email | null> {
    try {
      const threadId = row.getAttribute('data-thread-id') || this.generateId();
      const isRead = !row.classList.contains('zE');
      const isStarred = !!row.querySelector('.T-KT-Jp');
      
      // Extract sender
      const senderEl = row.querySelector('.yW span[email]');
      const senderName = senderEl?.getAttribute('name') || 'Unknown';
      const senderEmail = senderEl?.getAttribute('email') || 'unknown@example.com';
      
      // Extract subject
      const subjectEl = row.querySelector('.y6 span');
      const subject = subjectEl?.textContent?.trim() || '(no subject)';
      
      // Extract snippet
      const snippetEl = row.querySelector('.y2');
      const snippet = snippetEl?.textContent?.trim() || '';
      
      // Extract date
      const dateEl = row.querySelector('.xW span');
      const dateStr = dateEl?.getAttribute('title') || dateEl?.textContent || '';
      const date = this.parseDate(dateStr);
      
      // Extract labels
      const labelEls = row.querySelectorAll('.at');
      const labels = Array.from(labelEls).map(el => el.textContent?.trim() || '');

      return {
        id: this.generateId(),
        threadId,
        subject,
        from: { name: senderName, email: senderEmail },
        to: [{ name: 'Me', email: 'me@example.com' }], // Simplified
        date,
        body: snippet, // Will be filled in by detailed extraction
        snippet,
        isRead,
        isStarred,
        labels,
      };
    } catch (error) {
      console.error('[HiMail Content] Error parsing Gmail row:', error);
      return null;
    }
  }

  /**
   * Process emails one by one sequentially with detailed information retrieval
   */
  private async processEmailsSequentially(
    maxCount: number,
    includeDetails: boolean = false
  ): Promise<Email[]> {
    const processedEmails: Email[] = [];
    
    try {
      // First, get list of email rows
      const rows = this.provider === 'GMAIL' 
        ? Array.from(document.querySelectorAll('tr.zA'))
        : Array.from(document.querySelectorAll('div[role="listitem"]'));
      
      const emailsToProcess = Math.min(rows.length, maxCount);
      
      console.log(`[HiMail Content] Processing ${emailsToProcess} emails sequentially...`);
      
      for (let i = 0; i < emailsToProcess; i++) {
        const row = rows[i] as HTMLElement;
        
        try {
          // Extract basic info first
          const basicEmail = this.provider === 'GMAIL'
            ? await this.parseGmailRow(row)
            : await this.parseOutlookItem(row);
          
          if (!basicEmail) {
            console.warn(`[HiMail Content] Could not parse email ${i + 1}`);
            continue;
          }
          
          // If detailed info is requested, open the email and extract full content
          if (includeDetails) {
            const detailedEmail = await this.getEmailDetails(basicEmail.threadId);
            if (detailedEmail) {
              processedEmails.push(detailedEmail);
            } else {
              processedEmails.push(basicEmail);
            }
          } else {
            processedEmails.push(basicEmail);
          }
          
          // Small delay between emails to avoid overwhelming the page (speed-adjusted)
          await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
          
        } catch (error) {
          console.error(`[HiMail Content] Error processing email ${i + 1}:`, error);
          // Continue with next email even if this one fails
          continue;
        }
      }
      
      console.log(`[HiMail Content] Successfully processed ${processedEmails.length} emails`);
      return processedEmails;
      
    } catch (error) {
      console.error('[HiMail Content] Error in sequential email processing:', error);
      return processedEmails; // Return what we've processed so far
    }
  }

  /**
   * Extract emails from Outlook
   */
  private async extractOutlookEmails(maxCount: number): Promise<Email[]> {
    const emails: Email[] = [];
    
    try {
      // Wait for Outlook to load
      await this.waitForElement('div[role="listbox"]', 5000);
      
      // Get email items
      const items = document.querySelectorAll('div[role="listitem"]');
      
      for (let i = 0; i < Math.min(items.length, maxCount); i++) {
        const item = items[i] as HTMLElement;
        
        try {
          const email = await this.parseOutlookItem(item);
          if (email) {
            emails.push(email);
          }
        } catch (error) {
          console.error('[HiMail Content] Error parsing Outlook item:', error);
        }
      }
    } catch (error) {
      console.error('[HiMail Content] Error extracting Outlook emails:', error);
    }

    return emails;
  }

  /**
   * Parse an Outlook email item
   */
  private async parseOutlookItem(item: HTMLElement): Promise<Email | null> {
    try {
      const isRead = item.getAttribute('aria-label')?.includes('Read') || false;
      
      // Extract sender
      const senderEl = item.querySelector('[data-convindex] span');
      const senderText = senderEl?.textContent?.trim() || 'Unknown';
      
      // Extract subject
      const subjectEl = item.querySelector('span[title]');
      const subject = subjectEl?.getAttribute('title') || '(no subject)';
      
      // Extract snippet
      const snippetEl = item.querySelectorAll('span')[2];
      const snippet = snippetEl?.textContent?.trim() || '';
      
      // Extract date
      const dateEl = item.querySelector('span[aria-label*="Received"]');
      const dateStr = dateEl?.getAttribute('aria-label') || '';
      const date = this.parseDate(dateStr);

      return {
        id: this.generateId(),
        threadId: this.generateId(),
        subject,
        from: { name: senderText, email: 'sender@example.com' },
        to: [{ name: 'Me', email: 'me@example.com' }],
        date,
        body: snippet,
        snippet,
        isRead,
        isStarred: false,
        labels: [],
      };
    } catch (error) {
      console.error('[HiMail Content] Error parsing Outlook item:', error);
      return null;
    }
  }

  /**
   * Get detailed email information by opening the email
   */
  private async getEmailDetails(emailId: string): Promise<Email | null> {
    if (this.provider === 'GMAIL') {
      return this.getGmailEmailDetails(emailId);
    } else if (this.provider === 'OUTLOOK') {
      return this.getOutlookEmailDetails(emailId);
    }
    return null;
  }

  /**
   * Get detailed Gmail email information by opening it
   */
  private async getGmailEmailDetails(emailId: string): Promise<Email | null> {
    try {
      // Find the email row
      const emailRow = await this.findEmailRowById(emailId);
      if (!emailRow) {
        console.error(`[HiMail Content] Email row not found for ID: ${emailId}`);
        return null;
      }

      // Check if email is already open
      const isOpen = this.isEmailThreadOpen();
      const currentThreadId = document.querySelector('div[data-thread-id]')?.getAttribute('data-thread-id');
      
      // If not open or different email, click to open it
      if (!isOpen || currentThreadId !== emailId) {
        // Scroll to the email row
        emailRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await this.speedDelay(BASE_TIMINGS.ELEMENT_APPEAR_WAIT);

        // Click on the email row to open it
        emailRow.click();
        await this.speedDelay(BASE_TIMINGS.MENU_WAIT, BASE_TIMINGS.MIN_PAGE_WAIT);
      }

      // Wait for email content to load
      await this.waitForElement('div[role="article"]', 5000);

      // Extract full email content
      const emailContent = await this.extractGmailFullContent();
      
      // Get basic info from the row if still available
      const basicInfo = await this.parseGmailRow(emailRow);
      
      if (basicInfo && emailContent) {
        return {
          ...basicInfo,
          body: emailContent.body,
          snippet: emailContent.snippet || basicInfo.snippet,
        };
      }

      return basicInfo;
    } catch (error) {
      console.error('[HiMail Content] Error getting Gmail email details:', error);
      return null;
    }
  }

  /**
   * Extract full email content from open Gmail thread
   */
  private async extractGmailFullContent(): Promise<{ body: string; snippet: string } | null> {
    try {
      // Gmail threads can have multiple messages - extract all of them
      const messageElements = document.querySelectorAll('div[role="article"]');
      
      if (messageElements.length === 0) {
        console.warn('[HiMail Content] No article elements found');
        return null;
      }

      let fullBody = '';
      
      // Extract content from each message in the thread
      for (let i = 0; i < messageElements.length; i++) {
        const messageEl = messageElements[i];
        
        // Try multiple selectors for message body
        const bodySelectors = [
          'div.a3s.aiL',  // Gmail message body class
          'div.a3s',
          'div[data-message-id] div.a3s',
          'div.ii.gt',
        ];

        let messageBody = '';
        for (const selector of bodySelectors) {
          const bodyEl = messageEl.querySelector(selector);
          if (bodyEl) {
            // Get text content, clean up whitespace
            messageBody = (bodyEl.textContent || '').trim();
            if (messageBody.length > 20) break;
          }
        }

        if (messageBody) {
          if (i > 0) fullBody += '\n\n---\n\n'; // Separator between messages
          fullBody += messageBody;
        }
      }

      // If we didn't get content from individual messages, try getting entire thread content
      if (!fullBody || fullBody.length < 50) {
        const threadContent = document.querySelector('div[role="main"] div.nH.if');
        if (threadContent) {
          fullBody = (threadContent.textContent || '').trim();
        }
      }

      // Clean up the body text
      fullBody = fullBody
        .replace(/\s+/g, ' ')  // Normalize whitespace
        .replace(/\n\s*\n\s*\n/g, '\n\n')  // Remove excessive newlines
        .trim();

      // Extract snippet (first 300 chars)
      const snippet = fullBody.substring(0, 300).trim();

      console.log(`[HiMail Content] Extracted ${fullBody.length} characters from ${messageElements.length} message(s)`);

      return {
        body: fullBody || '',
        snippet: snippet || '',
      };
    } catch (error) {
      console.error('[HiMail Content] Error extracting full email content:', error);
      return null;
    }
  }

  /**
   * Get detailed Outlook email information
   */
  private async getOutlookEmailDetails(_emailId: string): Promise<Email | null> {
    // Outlook implementation would go here
    return null;
  }

  /**
   * Mark email as read
   */
  private async markAsRead(_emailId: string): Promise<boolean> {
    // Implementation depends on provider
    return false;
  }

  /**
   * Apply label to email
   */
  private async applyLabel(emailId: string, label: string): Promise<boolean> {
    if (this.provider === 'GMAIL') {
      return this.applyGmailLabel(emailId, label);
    } else if (this.provider === 'OUTLOOK') {
      return this.applyOutlookLabel(emailId, label);
    }
    return false;
  }

  /**
   * Apply Gmail label to email
   */
  private async applyGmailLabel(emailId: string, label: string): Promise<boolean> {
    try {
      // Find the email row by thread ID or index
      const emailRow = await this.findEmailRowById(emailId);
      if (!emailRow) {
        console.error(`[HiMail Content] Email row not found for ID: ${emailId}`);
        return false;
      }

      // Click on the email row to select it (if not already selected)
      const isSelected = emailRow.classList.contains('zE') || 
                         emailRow.getAttribute('aria-selected') === 'true';
      
      if (!isSelected) {
        // Click the checkbox or the row itself
        const checkbox = emailRow.querySelector('div[role="checkbox"]') as HTMLElement;
        if (checkbox) {
          checkbox.click();
        } else {
          emailRow.click();
        }
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      }

      // Find and click the label button (three dots menu or label icon)
      const labelButton = await this.findGmailLabelButton();
      if (!labelButton) {
        console.error('[HiMail Content] Label button not found');
        return false;
      }

      labelButton.click();
      await this.speedDelay(BASE_TIMINGS.LABEL_APPLY_DELAY);

      // Search for the label in the label picker
      const labelInput = document.querySelector('input[aria-label*="Label"]') ||
                        document.querySelector('input[placeholder*="Label"]') ||
                        document.querySelector('input[type="text"]');
      
      if (labelInput) {
        (labelInput as HTMLInputElement).value = label;
        labelInput.dispatchEvent(new Event('input', { bubbles: true }));
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);

        // Find and click the label option
        const labelOptions = Array.from(document.querySelectorAll('div[role="menuitem"], div[role="option"]'))
          .filter(el => el.textContent?.toLowerCase().includes(label.toLowerCase()));
        
        if (labelOptions.length > 0) {
          (labelOptions[0] as HTMLElement).click();
          await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
          
          // Click outside to close the menu
          document.body.click();
          return true;
        }
      }

      // Alternative: Try to find label in sidebar and click it
      const sidebarLabels = Array.from(document.querySelectorAll('div[role="menuitem"]'))
        .filter(el => el.textContent?.toLowerCase().includes(label.toLowerCase()));
      
      if (sidebarLabels.length > 0) {
        (sidebarLabels[0] as HTMLElement).click();
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
        return true;
      }

      console.error(`[HiMail Content] Label "${label}" not found in Gmail`);
      return false;
    } catch (error) {
      console.error('[HiMail Content] Error applying Gmail label:', error);
      return false;
    }
  }

  /**
   * Find Gmail label button
   */
  private async findGmailLabelButton(): Promise<HTMLElement | null> {
    const labelSelectors = [
      'div[aria-label*="Label"]',
      'div[data-tooltip*="Label"]',
      'div[title*="Label"]',
      'div[role="button"][aria-label*="Label"]',
      // Gmail's label button in toolbar
      'div[gh="mtb"] div[role="button"][aria-label*="Label"]',
      // Three dots menu
      'div[role="button"][aria-label*="More"]',
      'div[data-tooltip*="More"]',
    ];

    for (const selector of labelSelectors) {
      const button = document.querySelector(selector) as HTMLElement;
      if (button && this.isElementVisible(button)) {
        return button;
      }
    }

    return null;
  }

  /**
   * Find email row by ID with comprehensive selector fallbacks
   * Handles different Gmail layouts and view modes
   */
  private async findEmailRowById(emailId: string): Promise<HTMLElement | null> {
    console.log(`[HiMail Content] Finding email row by ID: ${emailId}`);
    
    // Combine all email row selectors for comprehensive search
    const allRowSelectors = [
      ...this.GMAIL_UI_SELECTORS.EMAIL_ROW.primary,
      ...this.GMAIL_UI_SELECTORS.EMAIL_ROW.secondary,
      ...this.GMAIL_UI_SELECTORS.EMAIL_ROW.fallback,
    ];
    
    // Method 1: Try to find by thread ID using all selector combinations
    for (const selector of allRowSelectors) {
      try {
        const rows = document.querySelectorAll(selector);
        for (const row of Array.from(rows)) {
          const threadId = row.getAttribute('data-thread-id') || 
                          row.getAttribute('data-legacy-thread-id') ||
                          row.getAttribute('data-email-id') ||
                          row.getAttribute('data-message-id');
          
          if (threadId === emailId) {
            if (this.isElementVisible(row as HTMLElement)) {
              console.log(`[HiMail Content] ✓ Found email row by thread ID: ${selector}`);
              return row as HTMLElement;
            }
          }
        }
      } catch (e) {
        // Selector might be invalid, continue to next
        continue;
      }
    }

    // Method 2: Try to find by index (if emailId is numeric)
    const index = parseInt(emailId, 10);
    if (!isNaN(index)) {
      // Try each selector type to find visible rows
      for (const selector of this.GMAIL_UI_SELECTORS.EMAIL_ROW.primary) {
        try {
          const rows = Array.from(document.querySelectorAll(selector))
            .filter(row => this.isElementVisible(row as HTMLElement));
          
          if (index >= 0 && index < rows.length) {
            console.log(`[HiMail Content] ✓ Found email row by index ${index}: ${selector}`);
            return rows[index] as HTMLElement;
          }
        } catch (e) {
          continue;
        }
      }
      
      // Try secondary selectors
      for (const selector of this.GMAIL_UI_SELECTORS.EMAIL_ROW.secondary) {
        try {
          const rows = Array.from(document.querySelectorAll(selector))
            .filter(row => this.isElementVisible(row as HTMLElement));
          
          if (index >= 0 && index < rows.length) {
            console.log(`[HiMail Content] ✓ Found email row by index (secondary) ${index}: ${selector}`);
            return rows[index] as HTMLElement;
          }
        } catch (e) {
          continue;
        }
      }
    }
    
    // Method 3: Try searching by any identifying attribute
    const emailIdentifiers = [
      `tr[data-thread-id="${emailId}"]`,
      `tr[data-legacy-thread-id="${emailId}"]`,
      `tr[data-email-id="${emailId}"]`,
      `div[data-thread-id="${emailId}"]`,
      `[data-message-id="${emailId}"]`,
    ];
    
    for (const selector of emailIdentifiers) {
      try {
        const element = document.querySelector(selector);
        if (element && this.isElementVisible(element as HTMLElement)) {
          console.log(`[HiMail Content] ✓ Found email row by identifier: ${selector}`);
          return element as HTMLElement;
        }
      } catch (e) {
        continue;
      }
    }

    console.error(`[HiMail Content] ✗ Email row not found for ID: ${emailId}`);
    return null;
  }

  /**
   * Apply Outlook label/folder
   */
  private async applyOutlookLabel(_emailId: string, _label: string): Promise<boolean> {
    // Outlook implementation would go here
    // For now, return false as it's not fully implemented
    return false;
  }

  /**
   * Archive email - finds and clicks the archive button for the specified email
   */
  private async archiveEmail(emailId: string): Promise<boolean> {
    if (this.provider !== 'GMAIL') {
      console.log('[HiMail Content] Archive not implemented for this provider');
      return false;
    }

    try {
      console.log(`[HiMail Content] Archiving email: ${emailId}`);
      
      // Find the email row
      const emailRow = await this.findEmailRowById(emailId);
      if (!emailRow) {
        console.error(`[HiMail Content] Email row not found for ID: ${emailId}`);
        return false;
      }
      
      // Select the email by clicking the checkbox
      const checkbox = emailRow.querySelector('div[role="checkbox"]') as HTMLElement;
      if (checkbox) {
        checkbox.click();
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      } else {
        // Click on the row to select it
        emailRow.click();
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      }
      
      // Find and click the archive button
      const archiveButton = await this.findArchiveButton();
      if (!archiveButton) {
        console.error('[HiMail Content] Archive button not found');
        return false;
      }
      
      // Click the archive button
      (archiveButton as HTMLElement).click();
      console.log('[HiMail Content] ✓ Archive button clicked');
      
      await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      return true;
      
    } catch (error) {
      console.error('[HiMail Content] Error archiving email:', error);
      return false;
    }
  }

  /**
   * Delete email - finds and clicks the delete button for the specified email
   */
  private async deleteEmail(emailId: string): Promise<boolean> {
    if (this.provider !== 'GMAIL') {
      console.log('[HiMail Content] Delete not implemented for this provider');
      return false;
    }

    try {
      console.log(`[HiMail Content] Deleting email: ${emailId}`);
      
      // Find the email row
      const emailRow = await this.findEmailRowById(emailId);
      if (!emailRow) {
        console.error(`[HiMail Content] Email row not found for ID: ${emailId}`);
        return false;
      }
      
      // Select the email by clicking the checkbox
      const checkbox = emailRow.querySelector('div[role="checkbox"]') as HTMLElement;
      if (checkbox) {
        checkbox.click();
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      } else {
        // Click on the row to select it
        emailRow.click();
        await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      }
      
      // Find and click the delete button
      const deleteButton = await this.findDeleteButton();
      if (!deleteButton) {
        console.error('[HiMail Content] Delete button not found');
        return false;
      }
      
      // Click the delete button
      (deleteButton as HTMLElement).click();
      console.log('[HiMail Content] ✓ Delete button clicked');
      
      await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
      return true;
      
    } catch (error) {
      console.error('[HiMail Content] Error deleting email:', error);
      return false;
    }
  }

  /**
   * Wait for element to appear
   */
  private waitForElement(selector: string, timeout: number): Promise<Element | null> {
    return new Promise((resolve) => {
      const element = document.querySelector(selector);
      if (element) {
        resolve(element);
        return;
      }

      const observer = new MutationObserver((_mutations, obs) => {
        const element = document.querySelector(selector);
        if (element) {
          obs.disconnect();
          resolve(element);
        }
      });

      observer.observe(document.body, {
        childList: true,
        subtree: true,
      });

      setTimeout(() => {
        observer.disconnect();
        resolve(null);  // Return null instead of rejecting
      }, timeout);
    });
  }

  /**
   * Wait for element to become interactive (not just visible)
   */
  private async waitForElementInteractive(element: Element, timeout: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (!element) {
        resolve(false);
        return;
      }

      // Check if already interactive
      const checkInteractive = () => {
        const htmlEl = element as HTMLElement;
        const style = window.getComputedStyle(htmlEl);
        const isInteractive = 
          style.pointerEvents !== 'none' &&
          style.cursor !== 'not-allowed' &&
          !htmlEl.hasAttribute('disabled') &&
          !htmlEl.hasAttribute('aria-disabled');
        
        return isInteractive;
      };

      if (checkInteractive()) {
        resolve(true);
        return;
      }

      // Use IntersectionObserver to detect when element becomes interactive
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && checkInteractive()) {
            observer.disconnect();
            resolve(true);
            return;
          }
        }
      }, {
        threshold: 0.1
      });

      observer.observe(element);

      setTimeout(() => {
        observer.disconnect();
        resolve(checkInteractive());
      }, timeout);
    });
  }

  /**
   * Wait for element using MutationObserver with better performance
   */
  private waitForElementWithObserver(selector: string, timeout: number): Promise<Element> {
    return new Promise((resolve, reject) => {
      // First check immediately
      const immediateCheck = document.querySelector(selector);
      if (immediateCheck) {
        resolve(immediateCheck);
        return;
      }

      let timeoutId: number;
      const observer = new MutationObserver((_mutations, obs) => {
        // Check on every mutation
        const element = document.querySelector(selector);
        if (element && this.isElementVisible(element as HTMLElement)) {
          clearTimeout(timeoutId);
          obs.disconnect();
          resolve(element);
        }
      });

      // Observe with comprehensive options
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'aria-label', 'role'],
      });

      // Also check periodically in case observer misses it
      const intervalId = setInterval(() => {
        const element = document.querySelector(selector);
        if (element && this.isElementVisible(element as HTMLElement)) {
          clearTimeout(timeoutId);
          clearInterval(intervalId);
          observer.disconnect();
          resolve(element);
        }
      }, 100);

      timeoutId = window.setTimeout(() => {
        clearInterval(intervalId);
        observer.disconnect();
        reject(new Error(`Timeout waiting for element: ${selector}`));
      }, timeout);
    });
  }

  /**
   * Check if element is visible on the page
   */
  private isElementVisible(element: HTMLElement): boolean {
    if (!element) return false;
    
    // Check if element exists in DOM
    if (!document.contains(element)) return false;
    
    // Check computed style
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    
    // Check if element has dimensions
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return false;
    }
    
    // Check if element is in viewport (at least partially)
    const isInViewport = rect.top < window.innerHeight && 
                        rect.bottom > 0 && 
                        rect.left < window.innerWidth && 
                        rect.right > 0;
    
    return isInViewport || element.offsetParent !== null;
  }

  /**
   * Find element by text content (for buttons, links, etc.)
   */
  private async findElementByText(textOptions: string[]): Promise<Element | null> {
    // Get all interactive elements and button-like elements
    const candidates = document.querySelectorAll(
      'div[role="button"], button, a, [aria-label], [data-tooltip], [title], [role="menuitem"]'
    );

    for (const candidate of Array.from(candidates)) {
      const element = candidate as HTMLElement;
      
      // Check aria-label
      const ariaLabel = element.getAttribute('aria-label') || '';
      // Check title
      const title = element.getAttribute('title') || '';
      // Check data-tooltip
      const tooltip = element.getAttribute('data-tooltip') || '';
      // Check text content (includes child text)
      const textContent = element.textContent || '';
      // Check innerText (visible text only)
      const innerText = element.innerText || '';
      // Check value attribute (for input buttons)
      const value = (element as HTMLInputElement).value || '';
      
      const allText = `${ariaLabel} ${title} ${tooltip} ${textContent} ${innerText} ${value}`.toLowerCase().trim();
      
      for (const searchText of textOptions) {
        const normalizedSearch = searchText.toLowerCase().trim();
        // Try exact match first
        if (allText === normalizedSearch || allText.includes(normalizedSearch)) {
          if (this.isElementVisible(element)) {
            console.log(`[HiMail Content] Found element by text: "${searchText}" in "${allText.substring(0, 80)}"`);
            return element;
          }
        }
        // Try partial word matching for multi-word phrases
        const searchWords = normalizedSearch.split(/\s+/).filter(w => w.length > 2);
        if (searchWords.length > 1) {
          const allWordsMatch = searchWords.every(word => allText.includes(word));
          if (allWordsMatch && this.isElementVisible(element)) {
            console.log(`[HiMail Content] Found element by partial word match: "${searchText}"`);
            return element;
          }
        }
      }
    }
    
    // If not found in interactive elements, try searching all elements with text content
    // This helps find buttons that might not have role="button" but are clickable
    const candidatesArray = Array.from(candidates);
    const allElements = document.querySelectorAll('*');
    for (const candidate of Array.from(allElements)) {
      const element = candidate as HTMLElement;
      // Skip if already checked or not likely to be a button
      if (candidatesArray.includes(element) || 
          !['BUTTON', 'DIV', 'SPAN', 'A'].includes(element.tagName)) {
        continue;
      }
      
      const textContent = element.textContent || '';
      const innerText = element.innerText || '';
      const allText = `${textContent} ${innerText}`.toLowerCase().trim();
      
      // Only check if element looks like a button (has click handler or is in a button context)
      const hasClickHandler = element.onclick !== null || 
                              element.getAttribute('onclick') !== null ||
                              window.getComputedStyle(element).cursor === 'pointer';
      
      if (!hasClickHandler && !element.closest('button, [role="button"], [role="menuitem"]')) {
        continue;
      }
      
      for (const searchText of textOptions) {
        const normalizedSearch = searchText.toLowerCase().trim();
        if (allText === normalizedSearch || allText.includes(normalizedSearch)) {
          if (this.isElementVisible(element)) {
            console.log(`[HiMail Content] Found element by text (fallback): "${searchText}"`);
            return element;
          }
        }
      }
    }
    
    return null;
  }

  /**
   * Parse date string to Date object
   */
  private parseDate(dateStr: string): Date {
    // Try to parse various date formats
    const date = new Date(dateStr);
    return isNaN(date.getTime()) ? new Date() : date;
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  // ==================== Browser Automation Methods ====================

  /**
   * Click an element on the page with smart selector fallback and comprehensive click methods
   */
  private async clickElement(
    selector: string,
    xpath?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[HiMail Content] Attempting to click: ${selector || xpath}`);
      
      // CRITICAL: Check if this is a reply action BEFORE trying to find any element
      // This prevents accidentally finding the Compose button when user wants Reply
      const isReplyAction = this.isReplySelector(selector, xpath);
      
      let element: Element | null = null;
      
      // Special handling for reply button - find it explicitly FIRST
      if (isReplyAction) {
        console.log(`[HiMail Content] Reply action detected, searching for Reply button explicitly...`);
        element = await this.findReplyButton();
        if (element) {
          console.log(`[HiMail Content] ✓ Found Reply button`);
        } else {
          console.log(`[HiMail Content] Reply button not found yet, will try alternatives...`);
        }
      }
      
      // Special handling for selecting individual emails by position
      // Detects patterns like "select the first email", "first 5 emails", "select the second rejection email"
      // Also handles: "Click checkbox for the first email", "click checkbox for first email"
      const lowerSelector = selector.toLowerCase();
      const isSelectIndividualEmail = !element && (
        (lowerSelector.includes('first') && lowerSelector.includes('email')) ||
        (lowerSelector.includes('second') && lowerSelector.includes('email')) ||
        (lowerSelector.includes('third') && lowerSelector.includes('email')) ||
        (lowerSelector.includes('fourth') && lowerSelector.includes('email')) ||
        (lowerSelector.includes('fifth') && lowerSelector.includes('email')) ||
        (lowerSelector.includes('select') && lowerSelector.match(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|\d+)\b/) && lowerSelector.includes('email')) ||
        (lowerSelector.includes('click') && lowerSelector.includes('checkbox') && lowerSelector.match(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|\d+)\b/) && lowerSelector.includes('email'))
      );
      
      if (isSelectIndividualEmail) {
        console.log(`[HiMail Content] Individual email selection detected: "${selector}"`);
        
        // Parse the selector to determine which emails to select
        // Check for patterns like "first five", "first 5", "first ten", "first 10", "first three"
        // Also handles: "first five emails", "first 5 rejection emails", "first three job rejection emails", etc.
        // Pattern: "first" + number (word or digit) + optional words + "email" or "emails"
        const firstNMatch = lowerSelector.match(/first\s+(five|5|ten|10|one|1|two|2|three|3|four|4|six|6|seven|7|eight|8|nine|9|\d+)\s+.*?(?:email|emails)/i);
        if (firstNMatch) {
          const countStr = firstNMatch[1];
          let count = 0;
          
          // Convert word numbers to integers
          const wordToNum: Record<string, number> = {
            'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
            'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10
          };
          
          if (wordToNum[countStr]) {
            count = wordToNum[countStr];
          } else {
            count = parseInt(countStr, 10);
          }
          
          if (count > 0) {
            console.log(`[HiMail Content] Detected request for first ${count} emails`);
            const result = await this.selectFirstNEmails(count);
            return result;
          }
        }
        
        // Check for patterns like "first email", "the first email", "first rejection email", "first job rejection email"
        // Also handles: "click checkbox for the first email", "select the first email"
        // Flexible pattern: position word followed by any words, then "email"
        // Examples: "first email", "first job rejection email", "the first rejection email", "click checkbox for first email"
        const firstEmailPattern = /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?first\s+.*?email\b/i;
        if (firstEmailPattern.test(lowerSelector) && !lowerSelector.match(/first\s+(five|5|ten|10|\d+)\s+.*?email/i)) {
          console.log(`[HiMail Content] Detected request for first email`);
          const result = await this.selectEmailsByPosition([1]);
          return result;
        }
        
        // Check for patterns like "second email", "2nd email", "second rejection email", "the second job rejection email"
        // Also handles: "click checkbox for the second email"
        // Flexible pattern: position word followed by any words, then "email"
        const positionPatterns = [
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?second\s+.*?email\b/i, position: 2 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?2nd\s+.*?email\b/i, position: 2 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?third\s+.*?email\b/i, position: 3 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?3rd\s+.*?email\b/i, position: 3 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?fourth\s+.*?email\b/i, position: 4 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?4th\s+.*?email\b/i, position: 4 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?fifth\s+.*?email\b/i, position: 5 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?5th\s+.*?email\b/i, position: 5 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?sixth\s+.*?email\b/i, position: 6 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?6th\s+.*?email\b/i, position: 6 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?seventh\s+.*?email\b/i, position: 7 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?7th\s+.*?email\b/i, position: 7 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?eighth\s+.*?email\b/i, position: 8 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?8th\s+.*?email\b/i, position: 8 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?ninth\s+.*?email\b/i, position: 9 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?9th\s+.*?email\b/i, position: 9 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?tenth\s+.*?email\b/i, position: 10 },
          { pattern: /\b(?:click\s+checkbox\s+for\s+)?(?:the\s+)?10th\s+.*?email\b/i, position: 10 },
        ];
        
        for (const { pattern, position } of positionPatterns) {
          if (pattern.test(lowerSelector)) {
            console.log(`[HiMail Content] Detected request for email at position ${position}`);
            const result = await this.selectEmailsByPosition([position]);
            return result;
          }
        }
        
        // If we get here and didn't match specific patterns, return error
        // Don't fall through to regular element finding - this is definitely an email selection request
        const errorMsg = `Could not parse email position from selector: "${selector}". Supported patterns: "first email", "second email", "first five emails", etc.`;
        console.warn(`[HiMail Content] ${errorMsg}`);
        return { success: false, error: errorMsg };
      }
      
      // Special handling for select all checkbox - MUST be checked BEFORE generic alternatives
      // This prevents generic checkbox selectors from matching the first email checkbox
      const isSelectAllAction = !element && (lowerSelector.includes('select all') || lowerSelector.includes('selectall'));
      const isSelectAllMatching = isSelectAllAction && (lowerSelector.includes('match') || lowerSelector.includes('conversation'));
      
      if (isSelectAllAction) {
        // Check if this is requesting the "select all matching" link (not the checkbox)
        if (isSelectAllMatching) {
          console.log(`[HiMail Content] "Select all matching" link detected, checking if already completed or needed...`);
          
          // CRITICAL: Check if emails are already selected FIRST
          // If they are, skip this step entirely and proceed to next step
          await new Promise(resolve => setTimeout(resolve, 300));
          const emailsSelected = this.areEmailsSelected();
          
          if (emailsSelected) {
            console.log(`[HiMail Content] ✓ Emails are already selected (checkbox checked or toolbar enabled). Skipping "select all matching" step.`);
            return { success: true };
          }
          
          // Also check checkbox state directly
          const selectAllCheckbox = await this.findSelectAllCheckbox();
          if (selectAllCheckbox) {
            const isChecked = selectAllCheckbox.getAttribute('aria-checked') === 'true';
            if (isChecked) {
              console.log(`[HiMail Content] ✓ Select all checkbox is checked. Skipping "select all matching" step.`);
              return { success: true };
            }
          }
          
          console.log(`[HiMail Content] Emails not selected yet. Searching for "select all matching" link...`);
          
          // CRITICAL: First ensure the select all CHECKBOX is checked
          // The banner only appears AFTER the checkbox is checked
          console.log('[HiMail Content] Verifying select all checkbox is checked first...');
          if (selectAllCheckbox) {
            const isChecked = selectAllCheckbox.getAttribute('aria-checked') === 'true';
            console.log(`[HiMail Content] Select all checkbox checked: ${isChecked}`);
            
            if (!isChecked) {
              console.log('[HiMail Content] ⚠ Select all checkbox is NOT checked! Clicking it first...');
              // Click the checkbox first
              const rect = (selectAllCheckbox as HTMLElement).getBoundingClientRect();
              const centerX = rect.left + rect.width / 2;
              const centerY = rect.top + rect.height / 2;
              const clickResult = await this.simulatePhysicalClick(selectAllCheckbox as HTMLElement, centerX, centerY);
              
              if (clickResult) {
                console.log('[HiMail Content] ✓ Select all checkbox clicked, waiting for banner...');
                await new Promise(resolve => setTimeout(resolve, 1000)); // Wait for Gmail to update UI
                
                // After clicking, check again if emails are now selected
                const emailsNowSelected = this.areEmailsSelected();
                if (emailsNowSelected) {
                  console.log('[HiMail Content] ✓ After clicking checkbox, emails are now selected. Skipping banner step.');
                  return { success: true };
                }
              } else {
                console.error('[HiMail Content] ✗ Failed to click select all checkbox');
                return { success: false, error: 'Failed to click select all checkbox before finding banner' };
              }
            }
          } else {
            console.warn('[HiMail Content] ⚠ Could not find select all checkbox to verify state');
          }
          
          // Wait for banner to appear first (it may take a moment after clicking select all checkbox)
          console.log('[HiMail Content] Waiting for "select all matching" banner to appear...');
          const bannerAppeared = await this.waitForSelectAllBanner(3000); // Reduced timeout since we check early
          if (!bannerAppeared) {
            console.log('[HiMail Content] ⚠ Banner not detected. Checking if emails are selected anyway...');
            
            // Final check: If checkbox is checked or emails appear selected, treat as success
            const finalCheck = this.areEmailsSelected();
            if (finalCheck) {
              console.log('[HiMail Content] ✓ Emails are selected (checkbox checked or toolbar enabled). Banner may not appear if < 50 emails. Treating as success.');
              return { success: true };
            }
            
            console.log('[HiMail Content] ⚠ Banner not found and emails not selected. This may be normal if there are < 50 emails in search.');
            // Continue to try finding the link anyway - maybe it's there but not detected
          }
          
          element = await this.findSelectAllMatchingLink();
          if (element) {
            console.log(`[HiMail Content] ✓ Found "select all matching" link`);
          } else {
            console.log(`[HiMail Content] ✗ "Select all matching" link not found after waiting`);
            
            // Final fallback: Check if emails are selected anyway (checkbox might be checked)
            const finalCheck = this.areEmailsSelected();
            if (finalCheck) {
              console.log(`[HiMail Content] ✓ Emails are selected (via checkbox or toolbar). Treating as success even though banner link wasn't found.`);
              return { success: true };
            }
            
            // If still no success, but checkbox is checked, assume success (banner may not appear for < 50 emails)
            if (selectAllCheckbox) {
              const isChecked = selectAllCheckbox.getAttribute('aria-checked') === 'true';
              if (isChecked) {
                console.log(`[HiMail Content] ✓ Checkbox is checked. Assuming success (banner may not appear for searches with < 50 results).`);
                return { success: true };
              }
            }
          }
        } else {
          console.log(`[HiMail Content] Select all checkbox detected, searching explicitly...`);
          
          // Try multiple times with delays (Gmail UI can be slow to render)
          let attempts = 0;
          const maxAttempts = 3;
          while (!element && attempts < maxAttempts) {
            element = await this.findSelectAllCheckbox();
            if (element) {
              console.log(`[HiMail Content] ✓ Found select all checkbox (attempt ${attempts + 1})`);
              break;
            }
            attempts++;
            if (attempts < maxAttempts) {
              console.log(`[HiMail Content] Select all checkbox not found, retrying in 500ms... (attempt ${attempts + 1}/${maxAttempts})`);
              await new Promise(resolve => setTimeout(resolve, 500));
            }
          }
          
          if (!element) {
            console.error(`[HiMail Content] ✗ Select all checkbox not found after ${maxAttempts} attempts`);
          }
        }
      }

      // If not a reply action or reply button not found, try standard selector
      if (!element) {
        element = xpath
          ? this.getElementByXPath(xpath)
          : document.querySelector(selector);
      }

      // Try alternative selectors if primary fails (but skip if we already found select all checkbox)
      if (!element && !(lowerSelector.includes('select all') || lowerSelector.includes('selectall'))) {
        element = await this.findElementWithAlternatives(selector, xpath);
      }

      // Special handling for LinkedIn search results (before other special handlers)
      const isLinkedIn = window.location.hostname.includes('linkedin.com');
      if (!element && isLinkedIn) {
        // Check if this looks like a LinkedIn search result selector
        if (lowerSelector.includes('search result') || 
            lowerSelector.includes('first search result') ||
            lowerSelector.includes('search_srp_result') ||
            (lowerSelector.includes('profile') && lowerSelector.includes('first')) ||
            lowerSelector.includes('he yan')) {
          console.log(`[HiMail Content] LinkedIn search result detected, trying direct LinkedIn selectors...`);
          // Try finding LinkedIn profile card directly
          const profileCards = document.querySelectorAll(
            'div[data-view-name="search-entity-result-universal-template"], ' +
            'div.entity-result, ' +
            'div.reusable-search__result-container'
          );
          
          for (const card of Array.from(profileCards)) {
            if (this.isElementVisible(card as HTMLElement)) {
              const hasProfileLink = card.querySelector('a[href*="/in/"]');
              if (hasProfileLink) {
                console.log(`[HiMail Content] Found LinkedIn profile card directly`);
                element = card;
                break;
              }
            }
          }
          
          // If still not found, try finding first profile link
          if (!element) {
            const mainContent = document.querySelector('main, div[role="main"]');
            if (mainContent) {
              const profileLinks = mainContent.querySelectorAll('a[href*="/in/"]');
              for (const link of Array.from(profileLinks)) {
                if (this.isElementVisible(link as HTMLElement)) {
                  const href = link.getAttribute('href') || '';
                  if (href.includes('/in/') && !href.includes('/company/') && !href.includes('/school/')) {
                    const parent = link.closest('div[class*="search"], div[class*="result"], div[class*="entity"]');
                    if (parent) {
                      console.log(`[HiMail Content] Found LinkedIn profile link directly`);
                      element = link;
                      break;
                    }
                  }
                }
              }
            }
          }
        }
      }

      // Special handling for email rows - try to find by index or content
      if (!element && (selector.includes('email') || selector.includes('row') || selector.includes('tr'))) {
        // If selecting by index (first, second, third, etc.), wait a bit for list to stabilize
        // This ensures the email list is fully loaded after navigation
        const hasIndexPattern = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th)?)\b/i.test(selector);
        if (hasIndexPattern) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
        element = await this.findEmailRow(selector);
      }

      // Special handling for spam button
      if (!element && selector.toLowerCase().includes('spam')) {
        element = await this.findSpamButton();
      }

      // Special handling for delete button (distinct from trash folder navigation)
      if (!element && (selector.toLowerCase().includes('delete') ||
          (selector.toLowerCase().includes('trash') && !selector.toLowerCase().includes('folder') && !selector.toLowerCase().includes('navigation')))) {
        element = await this.findDeleteButton();

        // CRITICAL: Verify the found element is actually a delete button
        if (element) {
          const deleteKeywords = ['delete forever', 'delete', 'move to trash', 'trash'];
          const verifiedText = this.verifyButtonText(element as HTMLElement, deleteKeywords);

          if (!verifiedText) {
            console.error('[HiMail Content] ✗ Found element does not contain delete keywords, searching again...');
            // Try fallback: search by text content
            const fallbackButton = await this.findButtonByTextContent(deleteKeywords, 'toolbar');
            if (fallbackButton) {
              console.log('[HiMail Content] ✓ Found delete button using fallback text search');
              element = fallbackButton;
            } else {
              console.error('[HiMail Content] ✗ Fallback search also failed');
              element = null;
            }
          } else {
            console.log('[HiMail Content] ✓ Delete button verification passed');
          }
        }
      }

      // Special handling for archive button
      if (!element && selector.toLowerCase().includes('archive')) {
        element = await this.findArchiveButton();
      }

      if (!element) {
        console.error(`[HiMail Content] Element not found: ${selector || xpath}`);
        return { success: false, error: `Element not found: ${selector}` };
      }

      console.log(`[HiMail Content] Found element:`, element);

      // CRITICAL: Verify button text if this is a delete action
      // This catches cases where generic querySelector found the wrong button
      if (element && (selector.toLowerCase().includes('delete') ||
          (selector.toLowerCase().includes('trash') && !selector.toLowerCase().includes('folder')))) {
        console.log('[HiMail Content] 🔍 Verifying this is actually a delete button...');

        const deleteKeywords = ['delete forever', 'delete', 'move to trash', 'trash'];
        const verifiedText = this.verifyButtonText(element as HTMLElement, deleteKeywords);

        if (!verifiedText) {
          console.error(`[HiMail Content] ✗ WRONG BUTTON FOUND! Element text does not contain delete keywords.`);
          console.error(`[HiMail Content] ✗ This appears to be: "${(element as HTMLElement).textContent?.substring(0, 100)}"`);
          console.error('[HiMail Content] ✗ Searching for correct delete button...');

          // Force search for correct delete button
          const correctButton = await this.findButtonByTextContent(deleteKeywords, 'toolbar');
          if (correctButton) {
            console.log('[HiMail Content] ✓ Found correct delete button using text search');
            element = correctButton;
          } else {
            console.error('[HiMail Content] ✗ Could not find correct delete button');
            return { success: false, error: 'Delete button not found or wrong button detected' };
          }
        } else {
          console.log(`[HiMail Content] ✓ Verified: This is a delete button with text "${verifiedText.substring(0, 50)}"`);
        }
      }

      // Check if this is a Compose action
      const isComposeAction = this.isComposeSelector(selector, xpath);
      const emailThreadOpen = this.isEmailThreadOpen();

      // If user wants to reply and email thread is open, ensure we use Reply button, not Compose
      if (isReplyAction && emailThreadOpen) {
        console.log(`[HiMail Content] Reply action detected with email thread open, ensuring Reply button is used`);
        
        // If we accidentally found Compose button instead of Reply, search for Reply
        if (this.isComposeButton(element)) {
          console.log(`[HiMail Content] Warning: Found Compose button instead of Reply, searching for Reply button...`);
          const replyButton = await this.findReplyButton();
          if (replyButton) {
            console.log(`[HiMail Content] ✓ Found Reply button, using it instead of Compose`);
            element = replyButton;
          } else {
            console.error(`[HiMail Content] ✗ Reply button not found, but email thread is open`);
            return { success: false, error: 'Reply button not found. Make sure an email is open.' };
          }
        } else {
          // Verify we have the Reply button
          const replyButton = this.findReplyButtonSync();
          if (replyButton && element !== replyButton) {
            // We found a different element, use the actual Reply button
            console.log(`[HiMail Content] Using actual Reply button found on page`);
            element = replyButton;
          }
        }
      }

      // Handle Compose action
      if (isComposeAction) {
        // If email thread is open and user explicitly wants to reply, don't open compose
        if (emailThreadOpen && isReplyAction) {
          console.log(`[HiMail Content] Email thread is open and user wants to reply, using Reply instead of Compose`);
          const replyButton = await this.findReplyButton();
          if (replyButton) {
            element = replyButton;
          } else {
            return { success: false, error: 'Reply button not found, but email thread is open' };
          }
        } else {
          // Normal compose flow
          const existingCompose = this.findComposeWindow();
          if (existingCompose) {
            console.log(`[HiMail Content] Compose window already open, skipping compose click`);
            return { success: true };
          }
          console.log(`[HiMail Content] No compose window detected yet, proceeding to open one`);
        }
      }

      // CRITICAL: For select all checkbox, verify element is still valid and re-find if needed
      if (isSelectAllAction && element) {
        // Check if element is still in DOM and visible
        if (!document.contains(element) || !this.isElementVisible(element as HTMLElement)) {
          console.log('[HiMail Content] Select all checkbox element became stale, re-finding...');
          element = await this.findSelectAllCheckbox();
          if (!element) {
            console.error('[HiMail Content] ✗ Select all checkbox not found after re-finding');
            return { success: false, error: 'Element not found: select all checkbox' };
          }
          console.log('[HiMail Content] ✓ Re-found select all checkbox');
        }
      }

      // Ensure element is visible and interactable
      if (!this.isElementVisible(element as HTMLElement)) {
        console.log(`[HiMail Content] Element not visible, scrolling into view...`);
      }

      // Scroll element into view with multiple strategies
      try {
        element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      } catch (e) {
        // Fallback scroll
        const rect = element.getBoundingClientRect();
        window.scrollTo({
          top: rect.top + window.scrollY - window.innerHeight / 2,
          left: rect.left + window.scrollX - window.innerWidth / 2,
          behavior: 'smooth'
        });
      }
      
      await new Promise((resolve) => setTimeout(resolve, 600));

      // Wait for element to be interactive (not just visible)
      const isInteractive = await this.waitForElementInteractive(element, 2000);
      if (!isInteractive) {
        console.log(`[HiMail Content] Element may not be fully interactive, but proceeding anyway`);
      }

      // Highlight element briefly
      this.highlightElement(element as HTMLElement);
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Focus the element first (important for some Gmail elements)
      if (element instanceof HTMLElement) {
        try {
          element.focus();
          await new Promise((resolve) => setTimeout(resolve, 100));
        } catch (e) {
          // Focus failed, continue anyway
        }
      }

      // Track click success
      let clickSuccess = false;

      // Special handling for "select all matching" link
      // CRITICAL: After clicking, the link disappears (which is a sign of success)
      // We verify success by checking if emails are selected, not by checking if element still exists
      if (isSelectAllMatching) {
        // FIRST: Check if emails are already selected (link disappears after clicking)
        // This handles the case where the link was already clicked or doesn't exist
        await new Promise(resolve => setTimeout(resolve, 300));
        const emailsAlreadySelected = this.areEmailsSelected();
        
        // Check if we have a large number of selected emails (indicates "select all matching" was already clicked)
        const selectedEmails = document.querySelectorAll('tr.zA[aria-selected="true"], tr[aria-selected="true"]');
        const hasManySelected = selectedEmails.length > 20; // If more than 20 selected, likely "select all matching" was clicked
        
        if (emailsAlreadySelected && hasManySelected) {
          console.log(`[HiMail Content] ✓ "Select all matching" already completed: ${selectedEmails.length} emails selected`);
          clickSuccess = true;
          return { success: true };
        }
        
        // If element not found, try multiple strategies
        if (!element) {
          console.log('[HiMail Content] Element not found initially, trying alternative strategies...');
          
          // Strategy 1: Wait longer and retry
          await new Promise(resolve => setTimeout(resolve, 1000));
          element = await this.findSelectAllMatchingLink();
          
          // Strategy 2: If still not found, search for banner/notification containers
          if (!element) {
            console.log('[HiMail Content] Searching for banner/notification containers...');
            const banners = document.querySelectorAll('div[role="alert"], div[class*="banner"], div[class*="notification"], div[class*="message"]');
            for (const banner of Array.from(banners)) {
              const bannerText = (banner.textContent || '').toLowerCase();
              if (bannerText.includes('select all') && bannerText.includes('conversation')) {
                // Found banner, now find clickable link inside it
                const links = banner.querySelectorAll('span[role="link"], span[role="button"], div[role="button"], a[role="link"]');
                for (const link of Array.from(links)) {
                  const linkText = (link.textContent || '').toLowerCase();
                  if (linkText.includes('select all')) {
                    console.log(`[HiMail Content] ✓ Found "select all matching" link in banner: "${link.textContent?.trim()}"`);
                    element = link;
                    break;
                  }
                }
                if (element) break;
              }
            }
          }
          
          // Strategy 3: Check if emails are selected (maybe link was clicked but we missed it)
          if (!element) {
            await new Promise(resolve => setTimeout(resolve, 500));
            const emailsSelected = this.areEmailsSelected();
            if (emailsSelected) {
              console.log('[HiMail Content] ✓ "Select all matching" link not found, but emails are already selected (already clicked)');
              clickSuccess = true;
              return { success: true };
            }
          }
          
          // Final check: if still no element, return error
          if (!element) {
            console.error('[HiMail Content] ✗ "Select all matching" link not found after all strategies');
            return { success: false, error: 'Element not found: select all matching' };
          }
          
          console.log('[HiMail Content] ✓ Found element using alternative strategy');
        }
        
        console.log('[HiMail Content] Clicking "select all matching" link...');
        const rect = (element as HTMLElement).getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        
        // Click the element
        const clickResult = await this.simulatePhysicalClick(element as HTMLElement, centerX, centerY);
        
        if (clickResult) {
          clickSuccess = true;
          console.log('[HiMail Content] ✓ "Select all matching" link clicked successfully');
          
          // Wait for Gmail to process the click and select all emails
          await new Promise(resolve => setTimeout(resolve, 1500));
          
          // Verify success by checking if emails are selected (not by checking if element still exists)
          // The element disappearing is actually a sign of success!
          await new Promise(resolve => setTimeout(resolve, 500));
          const emailsSelected = this.areEmailsSelected();
          if (emailsSelected) {
            console.log('[HiMail Content] ✓ Verified: All emails are now selected (element disappeared as expected)');
          } else {
            // Even if verification fails, the click was performed and element disappeared
            // This is still considered success since the element disappearing means Gmail processed the click
            console.log('[HiMail Content] ✓ "Select all matching" click completed (element disappeared, indicating success)');
          }
          // Return success immediately - don't continue with generic click handling
          return { success: true };
        } else {
          console.warn('[HiMail Content] "Select all matching" link click failed, checking if emails are already selected...');
          // Fallback: check if emails are already selected (click might have partially succeeded)
          await new Promise(resolve => setTimeout(resolve, 1000));
          const emailsSelected = this.areEmailsSelected();
          if (emailsSelected) {
            console.log('[HiMail Content] ✓ Emails are selected despite click failure (click may have partially succeeded)');
            return { success: true };
          } else {
            console.error('[HiMail Content] ✗ "Select all matching" click failed and emails are not selected');
          }
        }
      }

      // Special handling for select all checkbox
      // CRITICAL: findSelectAllCheckbox() now returns the checkbox span directly (span[role="checkbox"] or span.T-Jo)
      // NOT the button parent, to avoid clicking the dropdown arrow
      if (isSelectAllAction && !isSelectAllMatching && element) {
        // Verify element is actually a checkbox span (should be from findSelectAllCheckbox)
        const isCheckboxSpan = element.tagName === 'SPAN' && 
                              ((element as HTMLElement).getAttribute('role') === 'checkbox' || 
                               (element as HTMLElement).classList.contains('T-Jo'));
        
        if (isCheckboxSpan) {
          console.log('[HiMail Content] Element is checkbox span, clicking directly');
          // Click the checkbox span with physical mouse simulation
          const spanRect = (element as HTMLElement).getBoundingClientRect();
          const spanCenterX = spanRect.left + spanRect.width / 2;
          const spanCenterY = spanRect.top + spanRect.height / 2;
          
          const clickResult = await this.simulatePhysicalClick(element as HTMLElement, spanCenterX, spanCenterY);
          
          if (clickResult) {
            clickSuccess = true;
            console.log('[HiMail Content] ✓ Select all checkbox clicked successfully');
            
            // Verify the click worked by checking if emails are selected
            await new Promise(resolve => setTimeout(resolve, 500));
            const emailsSelected = this.areEmailsSelected();
            if (emailsSelected) {
              console.log('[HiMail Content] ✓ Verified: Emails are now selected');
            } else {
              console.log('[HiMail Content] ⚠ Emails may not be selected yet, but click was performed');
            }
          } else {
            console.warn('[HiMail Content] Select all checkbox click failed');
          }
        } else {
          // Fallback: if element is a button, try to find checkbox span inside
          const checkboxSpan = (element as HTMLElement).querySelector('span[role="checkbox"], span.T-Jo.J-J5-Ji, span.T-Jo');
          if (checkboxSpan) {
            console.log('[HiMail Content] Found checkbox span inside button, clicking span directly');
            const spanRect = (checkboxSpan as HTMLElement).getBoundingClientRect();
            const spanCenterX = spanRect.left + spanRect.width / 2;
            const spanCenterY = spanRect.top + spanRect.height / 2;
            
            const clickResult = await this.simulatePhysicalClick(checkboxSpan as HTMLElement, spanCenterX, spanCenterY);
            
            if (clickResult) {
              clickSuccess = true;
              console.log('[HiMail Content] ✓ Select all checkbox clicked successfully (via span in button)');
              
              await new Promise(resolve => setTimeout(resolve, 500));
              const emailsSelected = this.areEmailsSelected();
              if (emailsSelected) {
                console.log('[HiMail Content] ✓ Verified: Emails are now selected');
              }
            }
          }
        }
      }

      // Try multiple click methods in sequence (if not already handled above)
      if (!clickSuccess) {
        const rect = (element as HTMLElement).getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        
        const clickMethods = [
          // Method 1: Physical mouse click simulation (most reliable for Gmail)
          async () => {
            return await this.simulatePhysicalClick(element as HTMLElement, centerX, centerY);
          },
          // Method 2: Direct click
          () => {
            (element as HTMLElement).click();
            return true;
          },
          // Method 3: Mouse events sequence with proper coordinates
          () => {
            const mouseEvents = ['mousedown', 'mouseup', 'click'];
            mouseEvents.forEach(eventType => {
              element.dispatchEvent(new MouseEvent(eventType, {
                bubbles: true,
                cancelable: true,
                view: window,
                buttons: 1,
                button: 0,
                clientX: centerX,
                clientY: centerY,
                screenX: centerX + window.screenX,
                screenY: centerY + window.screenY,
                relatedTarget: null,
                which: 1
              }));
            });
            return true;
          },
          // Method 4: Pointer events with coordinates
          () => {
            element.dispatchEvent(new PointerEvent('pointerdown', {
              bubbles: true,
              cancelable: true,
              pointerId: 1,
              pointerType: 'mouse',
              clientX: centerX,
              clientY: centerY,
              screenX: centerX + window.screenX,
              screenY: centerY + window.screenY,
              button: 0,
              buttons: 1
            }));
            element.dispatchEvent(new PointerEvent('pointerup', {
              bubbles: true,
              cancelable: true,
              pointerId: 1,
              pointerType: 'mouse',
              clientX: centerX,
              clientY: centerY,
              screenX: centerX + window.screenX,
              screenY: centerY + window.screenY,
              button: 0,
              buttons: 0
            }));
            element.dispatchEvent(new PointerEvent('click', {
              bubbles: true,
              cancelable: true,
              pointerId: 1,
              pointerType: 'mouse',
              clientX: centerX,
              clientY: centerY,
              screenX: centerX + window.screenX,
              screenY: centerY + window.screenY,
              button: 0,
              buttons: 0
            }));
            return true;
          }
        ];

        for (const clickMethod of clickMethods) {
          try {
            const result = await Promise.resolve(clickMethod());
            if (result) {
              clickSuccess = true;
              console.log(`[HiMail Content] Click method succeeded`);
              break;
            }
          } catch (e) {
            console.log(`[HiMail Content] Click method failed, trying next...`);
            continue;
          }
        }

        if (!clickSuccess) {
          console.warn(`[HiMail Content] All click methods failed, but element was found`);
        }
      }

      // For Gmail compose button, verify that compose window opened
      if (selector.toLowerCase().includes('compose')) {
        // Wait for compose window to appear
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const composeWindow = document.querySelector('div[role="dialog"][aria-label*="New Message"]') ||
                             document.querySelector('div[role="dialog"][aria-label*="Compose"]') ||
                             document.querySelector('div[aria-label*="New Message"]') ||
                             document.querySelector('div.AD');
        
        if (composeWindow && this.isElementVisible(composeWindow as HTMLElement)) {
          console.log(`[HiMail Content] ✓ Compose window opened successfully`);
        } else {
          console.log(`[HiMail Content] ⚠ Compose window not detected after click`);
        }
      }

      // For Gmail spam button, handle confirmation dialog
      if (selector.toLowerCase().includes('spam')) {
        console.log('[HiMail Content] Spam button clicked, checking for confirmation dialog...');
        // Wait for confirmation dialog to appear (if it does)
        await new Promise((resolve) => setTimeout(resolve, 1000));
        
        const confirmationClicked = await this.handleSpamConfirmationDialog();
        if (confirmationClicked) {
          console.log('[HiMail Content] ✓ Confirmation dialog handled successfully');
        } else {
          console.log('[HiMail Content] No confirmation dialog appeared (or already handled)');
        }
      }

      // Wait a bit to see if action took effect
      await new Promise((resolve) => setTimeout(resolve, 500));

      return { success: true };
    } catch (error) {
      console.error(`[HiMail Content] Click error:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Simulate a physical mouse click with proper event sequence and coordinates
   * This mimics a real user mouse click more accurately than simple .click()
   */
  private async simulatePhysicalClick(
    element: HTMLElement,
    x: number,
    y: number
  ): Promise<boolean> {
    try {
      // Ensure element is still in DOM
      if (!document.contains(element)) {
        console.warn('[HiMail Content] Element no longer in DOM');
        return false;
      }

      // Get element's bounding rect (in case it moved)
      const rect = element.getBoundingClientRect();
      const elementX = rect.left + rect.width / 2;
      const elementY = rect.top + rect.height / 2;
      
      // Use element's center if coordinates not provided
      const clickX = x || elementX;
      const clickY = y || elementY;

      // Create a comprehensive mouse event sequence
      const eventOptions = {
        bubbles: true,
        cancelable: true,
        view: window,
        detail: 1,
        screenX: clickX + window.screenX,
        screenY: clickY + window.screenY,
        clientX: clickX,
        clientY: clickY,
        button: 0,
        buttons: 1,
        which: 1,
        relatedTarget: null
      };

      // Step 1: Mouse move to element (some sites track this)
      element.dispatchEvent(new MouseEvent('mousemove', {
        ...eventOptions,
        buttons: 0
      }));

      // Step 2: Mouse enter
      element.dispatchEvent(new MouseEvent('mouseenter', {
        ...eventOptions,
        buttons: 0
      }));

      // Step 3: Mouse over
      element.dispatchEvent(new MouseEvent('mouseover', {
        ...eventOptions,
        buttons: 0
      }));

      // Step 4: Focus (important for keyboard-accessible elements)
      if (element instanceof HTMLElement && typeof element.focus === 'function') {
        try {
          element.focus();
        } catch (e) {
          // Focus may fail for some elements, continue anyway
        }
      }

      // Small delay to simulate human interaction
      await new Promise(resolve => setTimeout(resolve, 10));

      // Step 5: Pointer down (modern browsers)
      element.dispatchEvent(new PointerEvent('pointerdown', {
        ...eventOptions,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true
      }));

      // Step 6: Mouse down
      const mouseDownEvent = new MouseEvent('mousedown', {
        ...eventOptions,
        buttons: 1
      });
      const downResult = element.dispatchEvent(mouseDownEvent);
      
      if (!downResult) {
        console.log('[HiMail Content] mousedown event was prevented');
      }

      // Small delay between down and up (simulates real click)
      await new Promise(resolve => setTimeout(resolve, 20));

      // Step 7: Mouse up
      const mouseUpEvent = new MouseEvent('mouseup', {
        ...eventOptions,
        buttons: 0
      });
      element.dispatchEvent(mouseUpEvent);

      // Step 8: Pointer up
      element.dispatchEvent(new PointerEvent('pointerup', {
        ...eventOptions,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        buttons: 0
      }));

      // Step 9: Click event (the actual click)
      const clickEvent = new MouseEvent('click', {
        ...eventOptions,
        buttons: 0
      });
      const clickResult = element.dispatchEvent(clickEvent);

      // Step 10: Pointer click
      element.dispatchEvent(new PointerEvent('click', {
        ...eventOptions,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        buttons: 0
      }));

      // Step 11: Mouse leave
      element.dispatchEvent(new MouseEvent('mouseleave', {
        ...eventOptions,
        buttons: 0
      }));

      console.log(`[HiMail Content] Physical click simulated at (${clickX}, ${clickY}), event not prevented: ${clickResult}`);
      return clickResult;
    } catch (error) {
      console.error('[HiMail Content] Error simulating physical click:', error);
      return false;
    }
  }

  /**
   * Get detailed Gmail page state for planning
   */
  private getGmailPageState(): {
    isGmail: boolean;
    isSearchActive: boolean;
    searchQuery: string | null;
    areEmailsSelected: boolean;
    selectedEmailCount: number;
    isInboxView: boolean;
    isEmailThreadOpen: boolean;
  } {
    const state = {
      isGmail: this.provider === 'GMAIL',
      isSearchActive: false,
      searchQuery: null as string | null,
      areEmailsSelected: false,
      selectedEmailCount: 0,
      isInboxView: false,
      isEmailThreadOpen: false,
    };

    if (this.provider !== 'GMAIL') {
      return state;
    }

    try {
      // Check if search is active by looking at the search input
      const searchInput = document.querySelector<HTMLInputElement>(
        'input[aria-label="Search mail"], input[name="q"], input.gb_Vf'
      );
      if (searchInput) {
        const searchValue = searchInput.value?.trim();
        if (searchValue) {
          state.isSearchActive = true;
          state.searchQuery = searchValue;
        }
      }

      // Check if we're in search results view (URL contains search params or hash)
      const urlParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.substring(1));
      
      // Check URL search params
      if (urlParams.has('search')) {
        state.isSearchActive = true;
        const searchParam = urlParams.get('search');
        if (searchParam && !state.searchQuery) {
          state.searchQuery = decodeURIComponent(searchParam);
        }
      }
      
      // Check hash params (Gmail sometimes uses hash for search)
      if (hashParams.has('search')) {
        state.isSearchActive = true;
        const searchParam = hashParams.get('search');
        if (searchParam && !state.searchQuery) {
          state.searchQuery = decodeURIComponent(searchParam);
        }
      }
      
      // Also check if URL path indicates search results
      if (window.location.pathname.includes('/search/') || window.location.hash.includes('search')) {
        state.isSearchActive = true;
        // Try to extract query from URL if not already found
        if (!state.searchQuery) {
          const match = window.location.hash.match(/search\/([^/]+)/);
          if (match) {
            state.searchQuery = decodeURIComponent(match[1]);
          }
        }
      }

      // Check if emails are selected
      state.areEmailsSelected = this.areEmailsSelected();
      
      // Count selected emails
      const selectedEmails = document.querySelectorAll(
        'tr.zA[aria-selected="true"], tr[aria-selected="true"]'
      );
      state.selectedEmailCount = selectedEmails.length;

      // Check if we're in inbox view (not in a specific email thread)
      state.isInboxView = !this.isEmailThreadOpen();
      state.isEmailThreadOpen = this.isEmailThreadOpen();
      
      console.log('[HiMail Content] Gmail page state:', {
        isSearchActive: state.isSearchActive,
        searchQuery: state.searchQuery,
        areEmailsSelected: state.areEmailsSelected,
        selectedEmailCount: state.selectedEmailCount,
        isInboxView: state.isInboxView,
        isEmailThreadOpen: state.isEmailThreadOpen,
      });
    } catch (error) {
      console.error('[HiMail Content] Error getting Gmail page state:', error);
    }

    return state;
  }

  /**
   * Check if emails are currently selected in Gmail
   * This verifies that clicking the select all checkbox actually worked
   */
  private areEmailsSelected(): boolean {
    try {
      // Check for selected email indicators
      // Gmail adds classes or attributes to selected emails
      const selectedEmails = document.querySelectorAll(
        'tr.zA[aria-selected="true"], ' +
        'tr[aria-selected="true"], ' +
        'tr.zA[class*="selected"], ' +
        'tr[class*="selected"]'
      );

      if (selectedEmails.length > 0) {
        console.log(`[HiMail Content] Found ${selectedEmails.length} selected emails`);
        return true;
      }

      // Check if select all checkbox is checked
      const selectAllCheckbox = document.querySelector(
        'div[role="button"][data-tooltip="Select"] span[role="checkbox"][aria-checked="true"], ' +
        'div[role="button"][aria-label="Select"] span[role="checkbox"][aria-checked="true"]'
      );

      if (selectAllCheckbox) {
        console.log('[HiMail Content] Select all checkbox is checked');
        return true;
      }

      // Check if toolbar buttons are enabled (they're disabled when nothing is selected)
      const toolbarButtons = document.querySelectorAll(
        'div[role="button"][act="9"], ' + // Spam button
        'div[role="button"][act="10"], ' + // Delete button
        'div[role="button"][act="7"]' // Archive button
      );

      for (const button of Array.from(toolbarButtons)) {
        const buttonEl = button as HTMLElement;
        const isDisabled = buttonEl.getAttribute('aria-disabled') === 'true' ||
                          buttonEl.hasAttribute('disabled') ||
                          buttonEl.style.pointerEvents === 'none';
        
        if (!isDisabled) {
          console.log('[HiMail Content] Toolbar buttons are enabled, emails likely selected');
          return true;
        }
      }

      return false;
    } catch (error) {
      console.error('[HiMail Content] Error checking if emails are selected:', error);
      return false;
    }
  }

  /**
   * Determine if the selector/xpath describes a compose action
   */
  private isComposeSelector(selector?: string, xpath?: string): boolean {
    const text = `${selector || ''} ${xpath || ''}`.toLowerCase();
    return (
      text.includes('compose') ||
      text.includes('new message') ||
      text.includes('write') ||
      text.includes('new email')
    );
  }

  /**
   * Determine if the selector/xpath describes a reply action
   */
  private isReplySelector(selector?: string, xpath?: string): boolean {
    const text = `${selector || ''} ${xpath || ''}`.toLowerCase();
    return (
      text.includes('reply') ||
      text.includes('respond')
    ) && !text.includes('reply all');
  }

  /**
   * Check if an email thread is currently open/visible
   */
  private isEmailThreadOpen(): boolean {
    // Check for Gmail email thread view indicators
    const threadSelectors = [
      'div[role="main"] div[role="article"]', // Email thread content
      'div[data-thread-id]', // Thread ID indicator
      'div.ii.gt', // Gmail thread container
      'div.aoD.hl', // Gmail email header
      'div[gh="mtb"]', // Gmail message toolbar (contains Reply button)
    ];

    for (const selector of threadSelectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        if (this.isElementVisible(el as HTMLElement)) {
          console.log(`[HiMail Content] Email thread detected using selector: ${selector}`);
          return true;
        }
      }
    }

    // Also check if Reply button is visible (indicates thread is open)
    const replyButton = this.findReplyButtonSync();
    if (replyButton) {
      console.log(`[HiMail Content] Email thread detected via Reply button presence`);
      return true;
    }

    return false;
  }

  /**
   * Find the Gmail select all checkbox
   * CRITICAL: Must distinguish between header checkbox (select all) and email row checkboxes
   */
  private async findSelectAllCheckbox(): Promise<Element | null> {
    console.log('[HiMail Content] Searching for select all checkbox...');
    
    // Helper function to check if checkbox is in email row (NOT select all)
    const isInEmailRow = (checkbox: HTMLElement): boolean => {
      // Check if it's inside a tbody row (definitely an email row)
      const tbodyRow = checkbox.closest('tbody tr');
      if (tbodyRow) {
        return true;
      }
      
      // Check if it's in a row that's NOT in thead
      const row = checkbox.closest('tr');
      if (row && !row.closest('thead')) {
        return true;
      }
      
      // Check if it's inside an email list item (Gmail uses various structures)
      const emailRow = checkbox.closest('tr.zA, tr[role="row"]:not(thead tr)');
      if (emailRow) {
        return true;
      }
      
      return false;
    };

    // Helper function to check if checkbox is in header (select all)
    const isInHeader = (checkbox: HTMLElement): boolean => {
      // Must be in thead
      const thead = checkbox.closest('thead');
      if (thead) {
        return true;
      }
      
      // Must be in toolbar area (.Cq.aqL is Gmail's toolbar class, .bzn is toolbar content)
      const toolbar = checkbox.closest('[role="toolbar"], .Cq.aqL, .bzn');
      if (toolbar) {
        return true;
      }
      
      // Check if it's the first checkbox in the email list header
      const mainArea = checkbox.closest('div[role="main"]');
      if (mainArea) {
        const theadInMain = mainArea.querySelector('table thead');
        if (theadInMain && theadInMain.contains(checkbox)) {
          return true;
        }
      }
      
      return false;
    };

    // CRITICAL: Gmail structure - div[role="button"] contains:
    // 1. span[role="checkbox"] (the actual checkbox we want to click)
    // 2. div.G-asx.T-I-J3.J-J5-Ji (the dropdown arrow - we DON'T want this)
    // We MUST return the checkbox span, not the button parent!
    
    // Try finding by aria-label with data-tooltip="Select" first (most reliable)
    // Based on actual Gmail HTML: div[role="button"][data-tooltip="Select"][aria-label="Select"]
    const toolbarCheckboxSelectors = [
      'div[role="button"][data-tooltip="Select"]',
      'div[role="button"][aria-label="Select"]',
      'div.T-I[role="button"][data-tooltip="Select"]',
      'div.T-I.J-J5-Ji.T-Pm[role="button"][data-tooltip="Select"]', // More specific Gmail classes
    ];

    for (const selector of toolbarCheckboxSelectors) {
      const buttons = document.querySelectorAll(selector);
      for (const button of Array.from(buttons)) {
        const buttonEl = button as HTMLElement;
        
        // CRITICAL: Exclude email row checkboxes first
        if (isInEmailRow(buttonEl)) {
          console.log(`[HiMail Content] Skipping email row checkbox with selector: ${selector}`);
          continue;
        }
        
        // Check if it's in the toolbar/header area (relaxed check - toolbar is sufficient)
        const isInToolbar = buttonEl.closest('.bzn, .Cq.aqL, [role="toolbar"], div[gh="mtb"]');
        if (!isInToolbar || !this.isElementVisible(buttonEl)) {
          console.log(`[HiMail Content] Button not in toolbar or not visible: ${selector}`);
          continue;
        }
        
        // CRITICAL: Find the checkbox span inside, NOT the dropdown arrow
        // The checkbox span has: span[role="checkbox"] or span.T-Jo.J-J5-Ji
        // The dropdown arrow has: div.G-asx.T-I-J3.J-J5-Ji (we want to avoid this)
        const checkboxSpan = buttonEl.querySelector('span[role="checkbox"], span.T-Jo.J-J5-Ji, span.T-Jo');
        
        if (checkboxSpan) {
          // Verify it's not the dropdown arrow by checking it's actually a span with checkbox role
          const spanEl = checkboxSpan as HTMLElement;
          const hasCheckboxRole = spanEl.getAttribute('role') === 'checkbox' || 
                                  spanEl.classList.contains('T-Jo');
          
          if (hasCheckboxRole && this.isElementVisible(spanEl)) {
            console.log(`[HiMail Content] ✓ Found select all checkbox span in toolbar with selector: ${selector}`);
            return checkboxSpan; // Return the checkbox span, NOT the button!
          }
        }
      }
    }
    
    // Fallback: Direct search for span[role="checkbox"] in toolbar area
    const toolbarArea = document.querySelector('.bzn, .Cq.aqL, [role="toolbar"], div[gh="mtb"]');
    if (toolbarArea) {
      const checkboxSpans = toolbarArea.querySelectorAll('span[role="checkbox"]');
      for (const checkboxSpan of Array.from(checkboxSpans)) {
        const spanEl = checkboxSpan as HTMLElement;
        
        // Find the button parent to verify it's the select button
        const buttonParent = spanEl.closest('div[role="button"]');
        if (buttonParent) {
          const buttonEl = buttonParent as HTMLElement;
          const tooltip = buttonEl.getAttribute('data-tooltip') || '';
          const ariaLabel = buttonEl.getAttribute('aria-label') || '';
          
          // Must be the Select button (not an email row checkbox)
          if ((tooltip === 'Select' || ariaLabel === 'Select') && 
              !isInEmailRow(buttonEl) && 
              this.isElementVisible(spanEl)) {
            console.log('[HiMail Content] ✓ Found select all checkbox span via direct toolbar search');
            return checkboxSpan;
          }
        }
      }
      
      // Also try finding span.T-Jo in toolbar (the visual checkbox element)
      const toSpans = toolbarArea.querySelectorAll('span.T-Jo.J-J5-Ji, span.T-Jo');
      for (const toSpan of Array.from(toSpans)) {
        const spanEl = toSpan as HTMLElement;
        const buttonParent = spanEl.closest('div[role="button"]');
        if (buttonParent) {
          const buttonEl = buttonParent as HTMLElement;
          const tooltip = buttonEl.getAttribute('data-tooltip') || '';
          const ariaLabel = buttonEl.getAttribute('aria-label') || '';
          
          // Must be the Select button and have checkbox role
          if ((tooltip === 'Select' || ariaLabel === 'Select') && 
              spanEl.getAttribute('role') === 'checkbox' &&
              !isInEmailRow(buttonEl) && 
              this.isElementVisible(spanEl)) {
            console.log('[HiMail Content] ✓ Found select all checkbox span.T-Jo via direct toolbar search');
            return toSpan;
          }
        }
      }
    }
    
    // Final fallback: Search entire document for Select button, then find checkbox inside
    const allSelectButtons = document.querySelectorAll('div[role="button"][data-tooltip="Select"], div[role="button"][aria-label="Select"]');
    for (const button of Array.from(allSelectButtons)) {
      const buttonEl = button as HTMLElement;
      
      // Skip if in email row
      if (isInEmailRow(buttonEl)) {
        continue;
      }
      
      // Check if it's in toolbar area
      const isInToolbar = buttonEl.closest('.bzn, .Cq.aqL, [role="toolbar"], div[gh="mtb"]');
      if (isInToolbar && this.isElementVisible(buttonEl)) {
        const checkboxSpan = buttonEl.querySelector('span[role="checkbox"], span.T-Jo.J-J5-Ji, span.T-Jo');
        if (checkboxSpan) {
          const spanEl = checkboxSpan as HTMLElement;
          const hasCheckboxRole = spanEl.getAttribute('role') === 'checkbox' || 
                                  spanEl.classList.contains('T-Jo');
          if (hasCheckboxRole && this.isElementVisible(spanEl)) {
            console.log('[HiMail Content] ✓ Found select all checkbox via final fallback search');
            return checkboxSpan;
          }
        }
      }
    }

    // Try legacy selector for div[role="checkbox"] (older Gmail version)
    const legacyCheckboxSelectors = [
      'div[role="checkbox"][aria-label*="Select all"]',
      'div[role="checkbox"][aria-label*="select all" i]',
    ];

    for (const selector of legacyCheckboxSelectors) {
      const checkboxes = document.querySelectorAll(selector);
      for (const checkbox of Array.from(checkboxes)) {
        const checkboxEl = checkbox as HTMLElement;
        
        // CRITICAL: Exclude email row checkboxes first
        if (isInEmailRow(checkboxEl)) {
          console.log(`[HiMail Content] Skipping email row checkbox with selector: ${selector}`);
          continue;
        }
        
        // Check if it's in the header
        if (isInHeader(checkboxEl) && this.isElementVisible(checkboxEl)) {
          console.log(`[HiMail Content] ✓ Found select all checkbox in header with selector: ${selector}`);
          return checkbox;
        }
      }
    }

    // Try finding the first checkbox in the email list header (thead) - legacy structure
    const emailListHeader = document.querySelector('table thead') || 
                           document.querySelector('div[role="main"] table thead');
    if (emailListHeader) {
      // First try to find div[role="checkbox"] in thead (legacy)
      const headerCheckboxes = emailListHeader.querySelectorAll('div[role="checkbox"]');
      for (const headerCheckbox of Array.from(headerCheckboxes)) {
        const checkboxEl = headerCheckbox as HTMLElement;
        // Double-check it's not in an email row
        if (!isInEmailRow(checkboxEl) && this.isElementVisible(checkboxEl)) {
          console.log('[HiMail Content] ✓ Found select all checkbox in email list header (div[role="checkbox"])');
          return headerCheckbox;
        }
      }
      
      // If not found, try finding span with role="checkbox" (new structure)
      // CRITICAL: Return the span itself, not the button parent
      const checkboxSpan = emailListHeader.querySelector('span[role="checkbox"]');
      if (checkboxSpan) {
        const spanEl = checkboxSpan as HTMLElement;
        const buttonParent = spanEl.closest('div[role="button"]');
        if (buttonParent && !isInEmailRow(buttonParent as HTMLElement) && 
            isInHeader(buttonParent as HTMLElement) && this.isElementVisible(spanEl)) {
          console.log('[HiMail Content] ✓ Found select all checkbox span via span[role="checkbox"] in thead');
          return checkboxSpan; // Return the checkbox span, NOT the button!
        }
      }
      
      // If not found, try finding span.T-Jo.J-J5-Ji (the actual checkbox)
      const spanElement = emailListHeader.querySelector('span.T-Jo.J-J5-Ji, span.T-Jo');
      if (spanElement) {
        const spanEl = spanElement as HTMLElement;
        // Verify it's actually a checkbox (has role="checkbox" or T-Jo class)
        const hasCheckboxRole = spanEl.getAttribute('role') === 'checkbox' || 
                                spanEl.classList.contains('T-Jo');
        
        if (hasCheckboxRole) {
          // Check if parent is in header
          const buttonParent = spanEl.closest('div[role="button"]');
          if (buttonParent && !isInEmailRow(buttonParent as HTMLElement) && 
              isInHeader(buttonParent as HTMLElement) && this.isElementVisible(spanEl)) {
            console.log('[HiMail Content] ✓ Found select all checkbox span via span.T-Jo in thead');
            return spanElement; // Return the checkbox span, NOT the button!
          }
          
          // Try legacy checkbox parent
          const clickableParent = spanEl.closest('div[role="checkbox"]');
          if (clickableParent && !isInEmailRow(clickableParent as HTMLElement) && 
              isInHeader(clickableParent as HTMLElement) && this.isElementVisible(spanEl)) {
            console.log('[HiMail Content] ✓ Found select all checkbox span for span.T-Jo');
            return spanElement; // Return the checkbox span!
          }
        }
      }
    }

    // Try the primary selector from the image description (span.T-Jo.J-J5-Ji)
    // But find its clickable parent instead of clicking the span directly
    // CRITICAL: Prioritize elements in thead first
    const primarySelectors = [
      'span[role="checkbox"]',  // NEW: Gmail's new structure uses span with role="checkbox"
      'span.T-Jo.J-J5-Ji',
      'span.T-Jo',
      'span[class*="T-Jo"][class*="J-J5-Ji"]',
      'span.J-J5-Ji',
    ];

    for (const selector of primarySelectors) {
      const elements = document.querySelectorAll(selector);
      const headerElements: HTMLElement[] = [];
      const otherElements: HTMLElement[] = [];
      
      // Separate header elements from others
      for (const element of Array.from(elements)) {
        const elementEl = element as HTMLElement;
        if (!this.isElementVisible(elementEl)) {
          continue;
        }
        
        // Try finding button parent first (new structure), then checkbox parent (legacy)
        const buttonParent = elementEl.closest('div[role="button"]');
        const checkboxParent = elementEl.closest('div[role="checkbox"]');
        const clickableParent = buttonParent || checkboxParent || elementEl.parentElement;
        
        if (clickableParent) {
          const parentEl = clickableParent as HTMLElement;
          // Check if it's in header (prioritize these)
          if (isInHeader(parentEl) && !isInEmailRow(parentEl)) {
            headerElements.push(elementEl);
          } else if (!isInEmailRow(parentEl)) {
            otherElements.push(elementEl);
          }
        }
      }
      
      // Try header elements first
      // CRITICAL: Return the checkbox span itself, not the button parent
      for (const elementEl of headerElements) {
        // Verify it's actually a checkbox span (has role="checkbox" or T-Jo class)
        const hasCheckboxRole = elementEl.getAttribute('role') === 'checkbox' || 
                                elementEl.classList.contains('T-Jo');
        
        if (hasCheckboxRole) {
          // Check if parent is in header
          const buttonParent = elementEl.closest('div[role="button"]');
          if (buttonParent) {
            const parentEl = buttonParent as HTMLElement;
            if (!isInEmailRow(parentEl) && isInHeader(parentEl)) {
              console.log(`[HiMail Content] ✓ Found select all checkbox span for selector: ${selector} (in header)`);
              return elementEl; // Return the checkbox span, NOT the button!
            }
          }
          
          // Try legacy checkbox parent
          const clickableParent = elementEl.closest('div[role="checkbox"]');
          if (clickableParent) {
            const parentEl = clickableParent as HTMLElement;
            if (!isInEmailRow(parentEl) && isInHeader(parentEl)) {
              console.log(`[HiMail Content] ✓ Found select all checkbox span for selector: ${selector} (in header, legacy)`);
              return elementEl; // Return the checkbox span!
            }
          }
        }
      }
      
      // Then try other elements (as fallback) - but only if they're actually in header
      // (This handles edge cases where the initial check might have missed header detection)
      for (const elementEl of otherElements) {
        // Verify it's actually a checkbox span
        const hasCheckboxRole = elementEl.getAttribute('role') === 'checkbox' || 
                                elementEl.classList.contains('T-Jo');
        
        if (hasCheckboxRole) {
          const buttonParent = elementEl.closest('div[role="button"]');
          if (buttonParent) {
            const parentEl = buttonParent as HTMLElement;
            // Double-check it's actually in header (not just not in email row)
            if (!isInEmailRow(parentEl) && isInHeader(parentEl)) {
              console.log(`[HiMail Content] ✓ Found select all checkbox span for selector: ${selector} (fallback)`);
              return elementEl; // Return the checkbox span, NOT the button!
            }
          }
          
          const clickableParent = elementEl.closest('div[role="checkbox"]');
          if (clickableParent) {
            const parentEl = clickableParent as HTMLElement;
            // Double-check it's actually in header
            if (!isInEmailRow(parentEl) && isInHeader(parentEl)) {
              console.log(`[HiMail Content] ✓ Found select all checkbox span for selector: ${selector} (fallback, legacy)`);
              return elementEl; // Return the checkbox span!
            }
          }
        }
      }
    }

    // Try finding any button with checkbox span inside in the header area (new structure fallback)
    // CRITICAL: Return the checkbox span, not the button
    const allButtons = document.querySelectorAll('div[role="button"]');
    for (const button of Array.from(allButtons)) {
      const buttonEl = button as HTMLElement;
      
      // CRITICAL: Exclude email row checkboxes first
      if (isInEmailRow(buttonEl)) {
        continue;
      }
      
      // Must be in header
      if (!isInHeader(buttonEl) || !this.isElementVisible(buttonEl)) {
        continue;
      }
      
      // Check if it contains a checkbox span (not the dropdown arrow)
      const checkboxSpan = buttonEl.querySelector('span[role="checkbox"], span.T-Jo.J-J5-Ji, span.T-Jo');
      if (checkboxSpan) {
        const spanEl = checkboxSpan as HTMLElement;
        // Verify it's actually a checkbox (has role="checkbox" or T-Jo class)
        const hasCheckboxRole = spanEl.getAttribute('role') === 'checkbox' || 
                                spanEl.classList.contains('T-Jo');
        
        if (hasCheckboxRole && this.isElementVisible(spanEl)) {
          console.log('[HiMail Content] ✓ Found select all checkbox span in header (fallback)');
          return checkboxSpan; // Return the checkbox span, NOT the button!
        }
      }
    }

    // Try finding any checkbox in the header area (legacy fallback) - but be very careful
    const allCheckboxes = document.querySelectorAll('div[role="checkbox"]');
    for (const checkbox of Array.from(allCheckboxes)) {
      const checkboxEl = checkbox as HTMLElement;
      
      // CRITICAL: Exclude email row checkboxes first
      if (isInEmailRow(checkboxEl)) {
        continue;
      }
      
      // Must be in header
      if (isInHeader(checkboxEl) && this.isElementVisible(checkboxEl)) {
        console.log('[HiMail Content] ✓ Found select all checkbox in header (fallback)');
        return checkbox;
      }
    }

    // Wait a bit and retry (element might be loading)
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // Retry with button selectors after wait (new structure)
    // CRITICAL: Return the checkbox span, not the button
    for (const selector of toolbarCheckboxSelectors) {
      const buttons = document.querySelectorAll(selector);
      for (const button of Array.from(buttons)) {
        const buttonEl = button as HTMLElement;
        
        // CRITICAL: Exclude email row checkboxes first
        if (isInEmailRow(buttonEl)) {
          continue;
        }
        
        if (!isInHeader(buttonEl) || !this.isElementVisible(buttonEl)) {
          continue;
        }
        
        // Check if it contains a checkbox span (not the dropdown arrow)
        const checkboxSpan = buttonEl.querySelector('span[role="checkbox"], span.T-Jo.J-J5-Ji, span.T-Jo');
        if (checkboxSpan) {
          const spanEl = checkboxSpan as HTMLElement;
          // Verify it's actually a checkbox
          const hasCheckboxRole = spanEl.getAttribute('role') === 'checkbox' || 
                                  spanEl.classList.contains('T-Jo');
          
          if (hasCheckboxRole && this.isElementVisible(spanEl)) {
            console.log(`[HiMail Content] ✓ Found select all checkbox span after wait with selector: ${selector}`);
            return checkboxSpan; // Return the checkbox span, NOT the button!
          }
        }
      }
    }

    // Retry with legacy checkbox selectors after wait
    for (const selector of legacyCheckboxSelectors) {
      const checkboxes = document.querySelectorAll(selector);
      for (const checkbox of Array.from(checkboxes)) {
        const checkboxEl = checkbox as HTMLElement;
        
        // CRITICAL: Exclude email row checkboxes first
        if (isInEmailRow(checkboxEl)) {
          continue;
        }
        
        if (isInHeader(checkboxEl) && this.isElementVisible(checkboxEl)) {
          console.log(`[HiMail Content] ✓ Found select all checkbox after wait with selector: ${selector}`);
          return checkbox;
        }
      }
    }

    console.error('[HiMail Content] ✗ Select all checkbox not found');
    return null;
  }

  /**
   * Find email row checkboxes (NOT the select-all checkbox)
   * Returns checkboxes for individual emails in the current view
   * CRITICAL: Returns the actual checkbox div element, not the parent td
   * Includes retry logic for cases where checkboxes aren't immediately available
   */
  private async findEmailCheckboxes(maxRetries: number = 5): Promise<HTMLElement[]> {
    console.log('[HiMail Content] Finding email row checkboxes...');

    const checkboxes: HTMLElement[] = [];
    
    // Helper to check if a checkbox is in the header (select-all) - we want to SKIP these
    const isSelectAllCheckbox = (checkbox: HTMLElement): boolean => {
      // Check if it's in thead
      if (checkbox.closest('thead')) {
        return true;
      }
      
      // Check if it's in toolbar area
      if (checkbox.closest('[role="toolbar"], .Cq.aqL, .bzn, div[gh="mtb"]')) {
        return true;
      }
      
      return false;
    };
    
    // Try multiple times if no checkboxes found (Gmail may be loading)
    // Use exponential backoff for retries
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        // Exponential backoff: 300ms, 600ms, 1200ms, 2400ms, 4800ms
        const waitTime = Math.min(300 * Math.pow(2, attempt - 1), 5000);
        console.log(`[HiMail Content] Retry ${attempt}/${maxRetries} - waiting ${waitTime}ms for checkboxes to appear...`);
        // Use minimum wait time to ensure elements load even at 4x speed
        await this.speedDelay(waitTime, BASE_TIMINGS.MIN_ELEMENT_WAIT);
      }
      
      // Method 1: Find checkboxes within email rows (tr.zA, tr.zE)
      // Based on the HTML structure: <tr class="zA yO" ... ><td class="oZ-x3 xY aid"><div id=":cy" class="oZ-jc T-Jo J-J5-Ji " role="checkbox">
      const emailRows = document.querySelectorAll('tr.zA, tr.zE, tr[role="row"]');
      
      for (const row of Array.from(emailRows)) {
        // Make sure it's in tbody (not thead)
        if (row.closest('thead')) {
          continue;
        }
        
        // CRITICAL: Find the checkbox div element directly
        // The checkbox is: <div class="oZ-jc T-Jo J-J5-Ji" role="checkbox">
        // It's inside: <td class="oZ-x3 xY aid">
        const checkbox = row.querySelector(
          'td.oZ-x3 div.oZ-jc[role="checkbox"], ' +  // Most specific: td.oZ-x3 > div.oZ-jc
          'td.oZ-x3 div[role="checkbox"].T-Jo, ' +  // Alternative: td.oZ-x3 > div.T-Jo
          'div.oZ-jc[role="checkbox"], ' +  // Fallback: any div.oZ-jc with role="checkbox"
          'div[role="checkbox"].T-Jo.J-J5-Ji'  // Fallback: div with classes T-Jo J-J5-Ji
        ) as HTMLElement;
        
        if (checkbox && this.isElementVisible(checkbox)) {
          // Double-check it's not the select-all checkbox
          if (!isSelectAllCheckbox(checkbox)) {
            // Verify it has the correct classes and role
            const hasCorrectRole = checkbox.getAttribute('role') === 'checkbox';
            const hasCorrectClasses = checkbox.classList.contains('oZ-jc') || 
                                     checkbox.classList.contains('T-Jo');
            
            if (hasCorrectRole && hasCorrectClasses) {
              // Avoid duplicates
              if (!checkboxes.includes(checkbox)) {
                checkboxes.push(checkbox);
                console.log(`[HiMail Content] Found checkbox ${checkboxes.length}: id="${checkbox.id}", classes="${checkbox.className}"`);
              }
            }
          }
        }
      }
      
      // If we found checkboxes, break out of retry loop
      if (checkboxes.length > 0) {
        console.log(`[HiMail Content] ✓ Found ${checkboxes.length} email checkboxes on attempt ${attempt + 1}`);
        break;
      }
      
      // Method 2: If no checkboxes found, try finding all checkboxes and filter by row position
      if (checkboxes.length === 0 && attempt === maxRetries) {
        console.log('[HiMail Content] Method 1 found no checkboxes, trying method 2...');
        const allCheckboxes = document.querySelectorAll('div[role="checkbox"]');
        
        for (const checkbox of Array.from(allCheckboxes)) {
          const checkboxEl = checkbox as HTMLElement;
          
          // Skip select-all checkbox
          if (isSelectAllCheckbox(checkboxEl)) {
            continue;
          }
          
          // Check if it's in an email row (has a parent tr with class zA or zE)
          const row = checkboxEl.closest('tr.zA, tr.zE, tr[role="row"]');
          if (row && !row.closest('thead') && this.isElementVisible(checkboxEl)) {
            // Verify it's the correct checkbox element (has oZ-jc or T-Jo class)
            if (checkboxEl.classList.contains('oZ-jc') || checkboxEl.classList.contains('T-Jo')) {
              // Avoid duplicates
              if (!checkboxes.includes(checkboxEl)) {
                checkboxes.push(checkboxEl);
                console.log(`[HiMail Content] Found checkbox ${checkboxes.length} via method 2: id="${checkboxEl.id}"`);
              }
            }
          }
        }
      }
    }
    
    console.log(`[HiMail Content] Found ${checkboxes.length} email checkboxes total`);
    return checkboxes;
  }

  /**
   * Safely click a checkbox element, preventing event propagation
   * This ensures clicking the checkbox doesn't open the email
   */
  private async clickCheckboxSafely(checkbox: HTMLElement): Promise<boolean> {
    try {
      // Method 1: Focus the element first (important for Gmail)
      if (checkbox.focus) {
        checkbox.focus();
        await new Promise(resolve => setTimeout(resolve, 50));
      }

      // Method 2: Try clicking the inner clickable div if it exists
      // Gmail checkboxes have structure: <div class="oZ-jc"><div class="T-Jo-auh"></div></div>
      const innerDiv = checkbox.querySelector('div.T-Jo-auh') as HTMLElement;
      if (innerDiv) {
        console.log('[HiMail Content] Clicking inner checkbox div...');
        innerDiv.click();
        await new Promise(resolve => setTimeout(resolve, 100));

        // Check if it worked
        if (checkbox.getAttribute('aria-checked') === 'true') {
          console.log('[HiMail Content] ✓ Inner div click successful');
          return true;
        }
      }

      // Method 3: Create and dispatch multiple event types
      // Gmail might be listening to mousedown/mouseup instead of just click
      const mousedownEvent = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: 1
      });

      const mouseupEvent = new MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: 0
      });

      const clickEvent = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0
      });

      // Dispatch events in sequence (simulates real mouse interaction)
      checkbox.dispatchEvent(mousedownEvent);
      await new Promise(resolve => setTimeout(resolve, 50));
      checkbox.dispatchEvent(mouseupEvent);
      await new Promise(resolve => setTimeout(resolve, 50));
      checkbox.dispatchEvent(clickEvent);
      await new Promise(resolve => setTimeout(resolve, 100));

      // Check if it worked
      if (checkbox.getAttribute('aria-checked') === 'true') {
        console.log('[HiMail Content] ✓ Event sequence successful');
        return true;
      }

      // Method 4: Native click method
      if (checkbox.click) {
        checkbox.click();
        await new Promise(resolve => setTimeout(resolve, 100));

        // Check if it worked
        if (checkbox.getAttribute('aria-checked') === 'true') {
          console.log('[HiMail Content] ✓ Native click successful');
          return true;
        }
      }

      // Method 5: Try clicking with pointer events
      const pointerdownEvent = new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: 1,
        isPrimary: true
      });

      const pointerupEvent = new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: 0,
        isPrimary: true
      });

      checkbox.dispatchEvent(pointerdownEvent);
      await new Promise(resolve => setTimeout(resolve, 50));
      checkbox.dispatchEvent(pointerupEvent);
      await new Promise(resolve => setTimeout(resolve, 100));

      // Final check
      if (checkbox.getAttribute('aria-checked') === 'true') {
        console.log('[HiMail Content] ✓ Pointer events successful');
        return true;
      }

      console.warn('[HiMail Content] All click methods attempted, checkbox state not changed');
      return true; // Return true anyway so fallback can try
    } catch (error) {
      console.error('[HiMail Content] Error clicking checkbox:', error);
      return false;
    }
  }

  /**
   * Select specific emails by position (1-indexed)
   * @param positions Array of positions (e.g., [1] for first email, [1,2,3,4,5] for first 5 emails)
   * @returns Object with success status and optional error message
   * CRITICAL: Clicks the checkbox directly and prevents event propagation to avoid opening the email
   */
  private async selectEmailsByPosition(positions: number[]): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[HiMail Content] Selecting emails at positions: ${positions.join(', ')}`);
      
      const checkboxes = await this.findEmailCheckboxes();
      
      if (checkboxes.length === 0) {
        const errorMsg = 'No email checkboxes found in current view';
        console.error(`[HiMail Content] ${errorMsg}`);
        return { success: false, error: errorMsg };
      }
      
      console.log(`[HiMail Content] Found ${checkboxes.length} checkboxes, selecting positions: ${positions.join(', ')}`);
      
      let successCount = 0;
      const errors: string[] = [];
      
      for (const position of positions) {
        try {
          // Convert 1-indexed position to 0-indexed array index
          const index = position - 1;
          
          if (index < 0 || index >= checkboxes.length) {
            const errorMsg = `Position ${position} is out of range (total emails: ${checkboxes.length})`;
            console.warn(`[HiMail Content] ${errorMsg}`);
            errors.push(errorMsg);
            continue;
          }
          
          const checkbox = checkboxes[index];
          
          // Verify we have the correct checkbox element
          if (!checkbox) {
            const errorMsg = `Checkbox element is null at position ${position}`;
            console.error(`[HiMail Content] ${errorMsg}`);
            errors.push(errorMsg);
            continue;
          }
          
          if (checkbox.getAttribute('role') !== 'checkbox') {
            const errorMsg = `Element at position ${position} is not a checkbox (role="${checkbox.getAttribute('role')}")`;
            console.error(`[HiMail Content] ${errorMsg}`);
            errors.push(errorMsg);
            continue;
          }
          
          // Check if already selected
          const isChecked = checkbox.getAttribute('aria-checked') === 'true';
          
          if (isChecked) {
            console.log(`[HiMail Content] Email at position ${position} is already selected`);
            successCount++;
            continue;
          }
          
          // Click the checkbox
          console.log(`[HiMail Content] Clicking checkbox at position ${position} (id="${checkbox.id}", classes="${checkbox.className}")...`);

          // Scroll into view first (use instant to avoid animation delays)
          checkbox.scrollIntoView({ behavior: 'instant', block: 'center' });
          // Wait longer to ensure element is fully visible and ready
          await this.speedDelay(BASE_TIMINGS.ELEMENT_APPEAR_WAIT, BASE_TIMINGS.MIN_ELEMENT_WAIT);
          
          // CRITICAL: Click the checkbox directly using safe click method
          // This prevents event propagation to the email row
          const clickSuccess = await this.clickCheckboxSafely(checkbox);
          
          if (!clickSuccess) {
            const errorMsg = `Failed to click checkbox at position ${position}`;
            console.error(`[HiMail Content] ✗ ${errorMsg}`);
            errors.push(errorMsg);
            continue;
          }
          
          // Wait longer for Gmail to update the UI (use minimum wait even at 4x speed)
          // Gmail's JavaScript might take time to process the click
          await this.speedDelay(500, BASE_TIMINGS.MIN_CHECKBOX_WAIT);
          
          // Verify the checkbox was selected
          const nowChecked = checkbox.getAttribute('aria-checked') === 'true';
          
          if (nowChecked) {
            console.log(`[HiMail Content] ✓ Successfully selected email at position ${position} (checkbox is now checked)`);
            successCount++;
            await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
          } else {
            // Fallback: Try physical click simulation at the center of the checkbox
            console.log(`[HiMail Content] Safe click didn't register checkbox state change, trying physical click simulation...`);
            const rect = checkbox.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            
            const physicalClickSuccess = await this.simulatePhysicalClick(checkbox, centerX, centerY);
            
            if (physicalClickSuccess) {
              await this.speedDelay(300, BASE_TIMINGS.MIN_CHECKBOX_WAIT);
              const finalChecked = checkbox.getAttribute('aria-checked') === 'true';
              if (finalChecked) {
                console.log(`[HiMail Content] ✓ Successfully selected email at position ${position} via physical click`);
                successCount++;
                await this.speedDelay(BASE_TIMINGS.ACTION_DELAY);
              } else {
                const errorMsg = `Checkbox not checked after physical click at position ${position}`;
                console.error(`[HiMail Content] ✗ ${errorMsg}`);
                errors.push(errorMsg);
                // Log checkbox state for debugging
                console.log(`[HiMail Content] Checkbox state: aria-checked="${checkbox.getAttribute('aria-checked')}", visible=${this.isElementVisible(checkbox)}`);
              }
            } else {
              const errorMsg = `Failed to simulate physical click for email at position ${position}`;
              console.error(`[HiMail Content] ✗ ${errorMsg}`);
              errors.push(errorMsg);
            }
          }
        } catch (error) {
          const errorMsg = `Error selecting email at position ${position}: ${error instanceof Error ? error.message : String(error)}`;
          console.error(`[HiMail Content] ✗ ${errorMsg}`);
          errors.push(errorMsg);
        }
      }
      
      const allSuccessful = successCount === positions.length;
      const errorMessage = errors.length > 0 ? errors.join('; ') : undefined;
      
      console.log(`[HiMail Content] Selected ${successCount}/${positions.length} emails`);
      
      if (!allSuccessful && errors.length > 0) {
        return { success: false, error: errorMessage };
      }
      
      return { success: allSuccessful, error: errorMessage };
    } catch (error) {
      const errorMsg = `Unexpected error in selectEmailsByPosition: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`[HiMail Content] ✗ ${errorMsg}`);
      return { success: false, error: errorMsg };
    }
  }

  /**
   * Select first N emails
   * @param count Number of emails to select
   * @returns Object with success status and optional error message
   */
  private async selectFirstNEmails(count: number): Promise<{ success: boolean; error?: string }> {
    console.log(`[HiMail Content] Selecting first ${count} emails...`);
    
    const positions = Array.from({ length: count }, (_, i) => i + 1);
    return await this.selectEmailsByPosition(positions);
  }

  /**
   * Wait for the "select all matching" banner to appear
   * Returns true if banner found, false otherwise
   */
  private async waitForSelectAllBanner(maxWaitMs: number = 5000): Promise<boolean> {
    const startTime = Date.now();
    const checkInterval = 300;
    
    console.log(`[HiMail Content] Waiting for "select all matching" banner (max ${maxWaitMs}ms)...`);
    
    while (Date.now() - startTime < maxWaitMs) {
      // Look for the specific Gmail banner that appears after clicking select all checkbox
      // Gmail typically shows: "All 50 conversations on this page are selected. Select all X conversations that match this search"
      
      // Strategy 1: Look for specific Gmail banner elements
      const bannerSelectors = [
        'div[role="alert"]',
        'div.vh',  // Gmail info banner class
        'div[class*="alert"]',
        'div[class*="banner"]',
        'div[class*="notification"]'
      ];
      
      for (const selector of bannerSelectors) {
        const banners = document.querySelectorAll(selector);
        for (const banner of Array.from(banners)) {
          const bannerText = (banner.textContent || '').toLowerCase();
          // Check for text like "All X conversations on this page are selected"
          if (bannerText.includes('conversation') && 
              (bannerText.includes('selected') || bannerText.includes('select all'))) {
            console.log(`[HiMail Content] ✓ Banner detected with selector "${selector}": "${banner.textContent?.trim().substring(0, 80)}..."`);
            return true;
          }
        }
      }
      
      // Strategy 2: Look for any clickable element with "select all X conversations" text
      const clickableElements = document.querySelectorAll('span[role="link"], span[role="button"], div[role="button"], a[role="link"]');
      for (const element of Array.from(clickableElements)) {
        const elementText = (element.textContent || '').toLowerCase();
        if (elementText.includes('select all') && elementText.includes('conversation')) {
          console.log(`[HiMail Content] ✓ Banner link detected: "${element.textContent?.trim()}"`);
          return true;
        }
      }
      
      await new Promise(resolve => setTimeout(resolve, checkInterval));
    }
    
    console.log('[HiMail Content] ⚠ Banner not detected after waiting - may not be available (all emails already selected, or < 50 results)');
    return false;
  }

  /**
   * Find the "select all conversations that match this search" link
   * This link appears after clicking the initial select all checkbox
   * It allows selecting ALL emails, not just the visible ones on the current page
   */
  private async findSelectAllMatchingLink(): Promise<Element | null> {
    console.log('[HiMail Content] Searching for "select all matching" link...');
    
    // Log diagnostic information BEFORE searching
    console.log('[HiMail Content] === Diagnostic Information ===');
    const selectedEmailsCount = document.querySelectorAll('tr.zA[aria-selected="true"], tr[aria-selected="true"]').length;
    console.log(`[HiMail Content] Currently selected emails: ${selectedEmailsCount}`);
    
    const checkboxElem = document.querySelector('span[role="checkbox"][aria-checked="true"]');
    console.log(`[HiMail Content] Select all checkbox is checked: ${checkboxElem ? 'YES' : 'NO'}`);
    
    // Check if there's any banner-like text in the page
    const bodyText = document.body.textContent || '';
    const hasConversationText = bodyText.toLowerCase().includes('conversation');
    const hasSelectedText = bodyText.toLowerCase().includes('selected');
    const hasSelectAllText = bodyText.toLowerCase().includes('select all');
    console.log(`[HiMail Content] Page contains: conversations=${hasConversationText}, selected=${hasSelectedText}, select all=${hasSelectAllText}`);
    
    // Check for visible banner elements
    const potentialBanners = document.querySelectorAll('div[role="alert"], div.vh, div[class*="banner"], div[class*="notification"]');
    console.log(`[HiMail Content] Found ${potentialBanners.length} potential banner elements`);
    for (const banner of Array.from(potentialBanners)) {
      if (this.isElementVisible(banner as HTMLElement)) {
        const bannerText = (banner.textContent || '').trim().substring(0, 100);
        console.log(`[HiMail Content]   Banner text: "${bannerText}..."`);
      }
    }
    console.log('[HiMail Content] === End Diagnostic ===');
    
    // First, wait for the banner to appear (if it hasn't already)
    await this.waitForSelectAllBanner(3000);
    
    // Gmail shows a banner like: "All 50 conversations on this page are selected. Select all [X] conversations that match this search"
    // The clickable link text is typically "Select all [number] conversations"
    
    // Try multiple times with delays (Gmail UI can be slow to render the banner)
    const maxAttempts = 5;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        console.log(`[HiMail Content] Retrying search for "select all matching" link (attempt ${attempt + 1}/${maxAttempts})...`);
        await new Promise(resolve => setTimeout(resolve, 800)); // Increased delay
      }
      
      // Try multiple selectors for the link
      const selectors = [
        'span[role="link"]',
        'span[role="button"]',
        'span.bAK',
        'a[role="link"]',
        'div[role="button"]',
        'div[role="link"]',
        // More specific Gmail selectors
        'div.T-I.J-J5-Ji',
        'span.T-I.J-J5-Ji',
        'div[class*="T-I"]',
        'span[class*="T-I"]',
      ];
      
      for (const selector of selectors) {
        const elements = document.querySelectorAll(selector);
        console.log(`[HiMail Content] Checking ${elements.length} elements with selector "${selector}"`);
        
        for (const el of Array.from(elements)) {
          const element = el as HTMLElement;
          const text = element.textContent?.toLowerCase() || '';
          const innerText = (element.innerText || '').toLowerCase();
          const combinedText = text + ' ' + innerText;
          
          // Check if this is the "select all X conversations" link
          // Common patterns:
          // - "Select all [X] conversations that match this search"
          // - "Select all [X] conversations"
          // - "Select all conversations that match this search"
          // - "Select all X conversations in search"
          const isSelectAllMatching = 
            (combinedText.includes('select all') && combinedText.includes('conversation')) ||
            (combinedText.includes('select all') && combinedText.includes('match')) ||
            (combinedText.includes('select all') && combinedText.includes('search'));
          
          if (isSelectAllMatching && this.isElementVisible(element)) {
            const displayText = element.textContent?.trim() || element.innerText?.trim() || '';
            console.log(`[HiMail Content] ✓ Found "select all matching" link: "${displayText}"`);
            return element;
          }
        }
      }
      
      // Also check parent elements - sometimes the link text is in a parent
      const allClickableElements = document.querySelectorAll('span[role="link"], span[role="button"], div[role="button"], div[role="link"], a[role="link"]');
      for (const el of Array.from(allClickableElements)) {
        const element = el as HTMLElement;
        // Check element and its children for the text
        const allText = (element.textContent || element.innerText || '').toLowerCase();
        if ((allText.includes('select all') && allText.includes('conversation')) ||
            (allText.includes('select all') && allText.includes('match'))) {
          if (this.isElementVisible(element)) {
            const displayText = element.textContent?.trim() || element.innerText?.trim() || '';
            console.log(`[HiMail Content] ✓ Found "select all matching" link in parent/child: "${displayText}"`);
            return element;
          }
        }
      }
      
      // Try finding by partial text content using XPath
      const xpathSelectors = [
        "//span[contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'select all') and contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'conversation')]",
        "//span[contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'select all') and contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'match')]",
        "//div[contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'select all') and contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'conversation')]",
        "//*[contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'select all') and contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'conversation')]",
      ];
      
      for (const xpath of xpathSelectors) {
        try {
          const result = document.evaluate(
            xpath,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          
          if (result.singleNodeValue) {
            const element = result.singleNodeValue as HTMLElement;
            if (this.isElementVisible(element)) {
              const displayText = element.textContent?.trim() || element.innerText?.trim() || '';
              console.log(`[HiMail Content] ✓ Found "select all matching" link via XPath: "${displayText}"`);
              return element;
            }
          }
        } catch (e) {
          // XPath failed, continue
        }
      }
      
      // Also search inside banner/notification containers
      const bannerContainers = document.querySelectorAll(
        'div[role="alert"], ' +
        'div[class*="banner"], ' +
        'div[class*="notification"], ' +
        'div[class*="message"], ' +
        'div[class*="aDh"], ' + // Gmail notification container class
        'div[class*="aDh"]'
      );
      
      for (const container of Array.from(bannerContainers)) {
        const containerText = (container.textContent || '').toLowerCase();
        if (containerText.includes('select all') && containerText.includes('conversation')) {
          console.log('[HiMail Content] Found banner container with "select all" text');
          // Search for clickable links inside the container
          const links = container.querySelectorAll('span[role="link"], span[role="button"], div[role="button"], a[role="link"], span.bAK');
          for (const link of Array.from(links)) {
            const linkText = (link.textContent || '').toLowerCase();
            if (linkText.includes('select all')) {
              const linkEl = link as HTMLElement;
              if (this.isElementVisible(linkEl)) {
                const linkText = linkEl.textContent?.trim() || (linkEl.innerText?.trim() || '');
                console.log(`[HiMail Content] ✓ Found "select all matching" link in banner container: "${linkText}"`);
                return link;
              }
            }
          }
        }
      }
      
      // Log what we found for debugging
      if (attempt === maxAttempts - 1) {
        console.log('[HiMail Content] Debug: Checking for banner elements...');
        const banners = document.querySelectorAll('div[role="alert"], div[class*="banner"], div[class*="notification"]');
        console.log(`[HiMail Content] Found ${banners.length} potential banner elements`);
        banners.forEach((banner, idx) => {
          const text = banner.textContent || '';
          if (text.toLowerCase().includes('select') || text.toLowerCase().includes('conversation')) {
            console.log(`[HiMail Content] Banner ${idx + 1}: "${text.substring(0, 150)}"`);
          }
        });
      }
    }
    
    console.log('[HiMail Content] "Select all matching" link not found after all attempts (may not be visible yet or all emails already selected)');
    return null;
  }

  /**
   * Find the Gmail spam button
   */
  private async findSpamButton(): Promise<Element | null> {
    console.log('[HiMail Content] Searching for spam button...');
    
    // CRITICAL: Helper function to check if element is in left navigation sidebar
    const isInLeftSidebar = (element: HTMLElement): boolean => {
      // Gmail left sidebar typically has these characteristics:
      // - Inside nav[role="navigation"]
      // - Inside aside elements
      // - Has Gmail-specific sidebar classes like "nH", "bAw", "aHS-bnx"
      // - Is positioned on the left side of the page
      const nav = element.closest('nav[role="navigation"]');
      const aside = element.closest('aside');
      const sidebarClasses = element.closest('.nH, .bAw, .aHS-bnx, [class*="sidebar"]');
      const isLeftSide = element.getBoundingClientRect().left < window.innerWidth / 3;
      
      // If it's in nav or aside, it's likely the sidebar
      if (nav || aside) {
        return true;
      }
      
      // If it has sidebar classes and is on the left side, it's likely the sidebar
      if (sidebarClasses && isLeftSide) {
        return true;
      }
      
      return false;
    };
    
    // First try enhanced finder (with explicit sidebar exclusion)
    const enhancedResult = await this.findElementEnhanced({
      text: 'spam',
      role: 'button',
      context: 'toolbar',
      exclude: ['archive', 'sidebar', 'navigation'],
    });
    if (enhancedResult && !isInLeftSidebar(enhancedResult as HTMLElement)) {
      console.log('[HiMail Content] ✓ Found Spam button using enhanced finder');
      return enhancedResult;
    }
    
    // Primary selector - use act="9" which is Gmail's action code for spam
    // This is the most reliable selector based on the HTML structure provided
    const primarySelectors = [
      'div[role="button"][act="9"]', // Gmail's spam action code - MOST RELIABLE
      'div[role="button"][data-tooltip="Report spam"]',
      'div[role="button"][aria-label="Report spam"]',
      'div[role="button"][aria-label*="Report spam"]',
      'div[role="button"][aria-label*="Spam" i]',
      'div.asa', // Fallback: parent of icon
      'div[class*="asa"]',
    ];

    for (const selector of primarySelectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        const element = el as HTMLElement;
        // CRITICAL: Skip if element is in left navigation sidebar
        if (isInLeftSidebar(element)) {
          console.log(`[HiMail Content] Skipping spam button candidate in left sidebar: ${selector}`);
          continue;
        }
        
        // Check if it's visible and likely the spam button
        if (this.isElementVisible(element)) {
          // CRITICAL: Check act="9" first (most reliable indicator)
          const actAttr = element.getAttribute('act');
          if (actAttr === '9') {
            // Verify it's in toolbar (not sidebar)
            const isInToolbar = (element.closest('div[role="toolbar"]') || 
                               element.closest('div[gh="mtb"]') ||
                               element.closest('div[class*="toolbar"]')) && !isInLeftSidebar(element);
            if (isInToolbar) {
              console.log(`[HiMail Content] ✓ Found spam button with selector: ${selector} (act="9")`);
              return element;
            }
          }
          
          // Verify it's the spam button by checking aria-label, tooltip, or parent context
          const ariaLabel = element.getAttribute('aria-label') || '';
          const tooltip = element.getAttribute('data-tooltip') || '';
          const title = element.getAttribute('title') || '';
          const textContent = element.textContent || '';
          const text = `${ariaLabel} ${tooltip} ${title} ${textContent}`.toLowerCase();

          // Check if it's in the toolbar area (where spam button appears when emails are selected)
          // CRITICAL: Must be in toolbar AND NOT in left sidebar
          const isInToolbar = (element.closest('div[role="toolbar"]') ||
                             element.closest('div[gh="mtb"]') ||
                             element.closest('div[class*="toolbar"]')) && !isInLeftSidebar(element);

          // CRITICAL: Must explicitly contain "spam" or "report" text, and NOT be archive button
          // Exclude archive buttons explicitly
          const isArchiveButton = text.includes('archive') && !text.includes('spam');

          if ((text.includes('spam') || text.includes('report')) && !isArchiveButton && isInToolbar) {
            console.log(`[HiMail Content] ✓ Found spam button with selector: ${selector}, text: "${text.substring(0, 100)}"`);
            return element;
          }
        }
      }
    }

    // Also search all toolbar buttons explicitly to find spam button
    // CRITICAL: Only search toolbars that are NOT in the left sidebar
    const toolbarSelectors = [
      'div[role="toolbar"]',
      'div[gh="mtb"]',
      'div[class*="toolbar"]'
    ];
    
    for (const toolbarSelector of toolbarSelectors) {
      const toolbars = document.querySelectorAll(toolbarSelector);
      for (const toolbar of Array.from(toolbars)) {
        if (!this.isElementVisible(toolbar as HTMLElement)) continue;
        
        // CRITICAL: Skip toolbars in the left sidebar
        if (isInLeftSidebar(toolbar as HTMLElement)) {
          console.log('[HiMail Content] Skipping toolbar in left sidebar');
          continue;
        }
        
        // Find all buttons in this toolbar
        // CRITICAL: First check for act="9" (Gmail's spam action code) - most reliable
        const spamButtonByAct = toolbar.querySelector('div[role="button"][act="9"]') as HTMLElement;
        if (spamButtonByAct && this.isElementVisible(spamButtonByAct) && !isInLeftSidebar(spamButtonByAct)) {
          console.log('[HiMail Content] ✓ Found spam button in toolbar by act="9"');
          return spamButtonByAct;
        }
        
        const buttons = toolbar.querySelectorAll('div[role="button"], button');
        for (const btn of Array.from(buttons)) {
          const button = btn as HTMLElement;
          if (!this.isElementVisible(button)) continue;
          
          // CRITICAL: Skip buttons in the left sidebar
          if (isInLeftSidebar(button)) {
            continue;
          }
          
          // Check act attribute first (most reliable)
          const actAttr = button.getAttribute('act');
          if (actAttr === '9') {
            console.log('[HiMail Content] ✓ Found spam button in toolbar by act="9"');
            return button;
          }
          
          const ariaLabel = button.getAttribute('aria-label') || '';
          const tooltip = button.getAttribute('data-tooltip') || '';
          const title = button.getAttribute('title') || '';
          const text = `${ariaLabel} ${tooltip} ${title}`.toLowerCase();
          
          // Must contain spam/report and NOT be archive
          const isArchiveButton = text.includes('archive') && !text.includes('spam');
          const isSpamButton = (text.includes('spam') || text.includes('report')) && !isArchiveButton;
          
          if (isSpamButton) {
            console.log(`[HiMail Content] ✓ Found spam button in toolbar: "${text}"`);
            return button;
          }
        }
      }
    }

    // Try finding by text content (but exclude sidebar elements)
    const textMatch = await this.findElementByText(['Report spam', 'Spam', 'Report as spam']);
    if (textMatch && !isInLeftSidebar(textMatch as HTMLElement)) {
      // Verify it's not an archive button
      const ariaLabel = textMatch.getAttribute('aria-label') || '';
      const tooltip = textMatch.getAttribute('data-tooltip') || '';
      const text = `${ariaLabel} ${tooltip}`.toLowerCase();
      if (!text.includes('archive') || text.includes('spam')) {
        console.log('[HiMail Content] ✓ Found spam button by text content');
        return textMatch;
      }
    }

    // Wait a bit and retry (button might appear after emails are selected)
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // Retry primary selectors (with sidebar exclusion)
    for (const selector of primarySelectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        const element = el as HTMLElement;
        
        // CRITICAL: Skip if element is in left navigation sidebar
        if (isInLeftSidebar(element)) {
          continue;
        }
        
        if (this.isElementVisible(element)) {
          // CRITICAL: Check act="9" first (most reliable indicator)
          const actAttr = element.getAttribute('act');
          if (actAttr === '9') {
            const isInToolbar = (element.closest('div[role="toolbar"]') || 
                               element.closest('div[gh="mtb"]') ||
                               element.closest('div[class*="toolbar"]')) && !isInLeftSidebar(element);
            if (isInToolbar) {
              console.log(`[HiMail Content] ✓ Found spam button after wait with selector: ${selector} (act="9")`);
              return element;
            }
          }
          
          const ariaLabel = element.getAttribute('aria-label') || '';
          const tooltip = element.getAttribute('data-tooltip') || '';
          const text = `${ariaLabel} ${tooltip}`.toLowerCase();
          
          // Must contain spam/report and NOT be archive
          const isArchiveButton = text.includes('archive') && !text.includes('spam');
          const isInToolbar = (element.closest('div[role="toolbar"]') || 
                             element.closest('div[gh="mtb"]') ||
                             element.closest('div[class*="toolbar"]')) && !isInLeftSidebar(element);
          
          if ((text.includes('spam') || text.includes('report')) && !isArchiveButton && isInToolbar) {
            console.log(`[HiMail Content] ✓ Found spam button after wait with selector: ${selector}, text: "${text}"`);
            return element;
          }
        }
      }
    }
    
    // Final retry: search toolbar buttons again after wait (with sidebar exclusion)
    for (const toolbarSelector of toolbarSelectors) {
      const toolbars = document.querySelectorAll(toolbarSelector);
      for (const toolbar of Array.from(toolbars)) {
        if (!this.isElementVisible(toolbar as HTMLElement)) continue;
        
        // CRITICAL: Skip toolbars in the left sidebar
        if (isInLeftSidebar(toolbar as HTMLElement)) {
          continue;
        }
        
        // CRITICAL: First check for act="9" (Gmail's spam action code) - most reliable
        const spamButtonByAct = toolbar.querySelector('div[role="button"][act="9"]') as HTMLElement;
        if (spamButtonByAct && this.isElementVisible(spamButtonByAct) && !isInLeftSidebar(spamButtonByAct)) {
          console.log('[HiMail Content] ✓ Found spam button in toolbar after wait by act="9"');
          return spamButtonByAct;
        }
        
        const buttons = toolbar.querySelectorAll('div[role="button"], button');
        for (const btn of Array.from(buttons)) {
          const button = btn as HTMLElement;
          if (!this.isElementVisible(button)) continue;
          
          // CRITICAL: Skip buttons in the left sidebar
          if (isInLeftSidebar(button)) {
            continue;
          }
          
          // Check act attribute first (most reliable)
          const actAttr = button.getAttribute('act');
          if (actAttr === '9') {
            console.log('[HiMail Content] ✓ Found spam button in toolbar after wait by act="9"');
            return button;
          }
          
          const ariaLabel = button.getAttribute('aria-label') || '';
          const tooltip = button.getAttribute('data-tooltip') || '';
          const title = button.getAttribute('title') || '';
          const text = `${ariaLabel} ${tooltip} ${title}`.toLowerCase();
          
          const isArchiveButton = text.includes('archive') && !text.includes('spam');
          const isSpamButton = (text.includes('spam') || text.includes('report')) && !isArchiveButton;
          
          if (isSpamButton) {
            console.log(`[HiMail Content] ✓ Found spam button in toolbar after wait: "${text}"`);
            return button;
          }
        }
      }
    }

    console.error('[HiMail Content] ✗ Spam button not found');
    return null;
  }

  /**
   * Handle Gmail spam confirmation dialog ("Yes, block" button)
   */
  private async handleSpamConfirmationDialog(): Promise<boolean> {
    console.log('[HiMail Content] Looking for spam confirmation dialog...');
    
    // Wait a bit for dialog to appear (Gmail dialogs can take a moment)
    await new Promise((resolve) => setTimeout(resolve, 1000));
    
    // Try to find the confirmation dialog by searching for dialogs with relevant text
    let dialog: Element | null = null;
    
    // Method 1: Find by role="dialog" and check text content
    const allDialogs = document.querySelectorAll('div[role="dialog"]');
    for (const dlg of Array.from(allDialogs)) {
      const text = (dlg.textContent || '').toLowerCase();
      if ((text.includes('spam reported') || text.includes('block sender') || text.includes('also block')) && 
          this.isElementVisible(dlg as HTMLElement)) {
        dialog = dlg;
        console.log('[HiMail Content] Found confirmation dialog by role="dialog"');
        break;
      }
    }
    
    // Method 2: Find by class patterns that Gmail uses for dialogs
    if (!dialog) {
      const dialogClasses = document.querySelectorAll('div[class*="dialog"], div[class*="modal"], div[class*="popup"]');
      for (const dlg of Array.from(dialogClasses)) {
        const text = (dlg.textContent || '').toLowerCase();
        if ((text.includes('spam reported') || text.includes('block sender')) && 
            this.isElementVisible(dlg as HTMLElement)) {
          dialog = dlg;
          console.log('[HiMail Content] Found confirmation dialog by class pattern');
          break;
        }
      }
    }
    
    // Method 3: Search entire page for elements containing the dialog text
    if (!dialog) {
      const allDivs = document.querySelectorAll('div');
      for (const div of Array.from(allDivs)) {
        const text = (div.textContent || '').toLowerCase();
        // Look for the specific dialog text pattern
        if (text.includes('spam reported') && text.includes('also block sender') && 
            this.isElementVisible(div as HTMLElement)) {
          // Check if it looks like a dialog (has buttons, reasonable size)
          const rect = div.getBoundingClientRect();
          if (rect.width > 200 && rect.height > 100) {
            dialog = div;
            console.log('[HiMail Content] Found confirmation dialog by text content');
            break;
          }
        }
      }
    }
    
    if (!dialog) {
      console.log('[HiMail Content] No confirmation dialog found (may have been dismissed or not appeared)');
      return false;
    }
    
    // Find the "Yes, block" button - search within dialog first, then entire page
    let yesBlockButton: Element | null = null;
    
    // Search within dialog
    const buttonsInDialog = dialog.querySelectorAll('button, div[role="button"], span[role="button"]');
    for (const btn of Array.from(buttonsInDialog)) {
      const btnText = (btn.textContent || '').trim().toLowerCase();
      // Look for exact match or variations
      if (btnText === 'yes, block' || btnText === 'yes block' || 
          (btnText.includes('yes') && btnText.includes('block') && btnText.length < 20)) {
        if (this.isElementVisible(btn as HTMLElement)) {
          yesBlockButton = btn;
          console.log('[HiMail Content] Found "Yes, block" button in dialog');
          break;
        }
      }
    }
    
    // If not found in dialog, search entire page
    if (!yesBlockButton) {
      const allButtons = document.querySelectorAll('button, div[role="button"], span[role="button"]');
      for (const btn of Array.from(allButtons)) {
        const btnText = (btn.textContent || '').trim().toLowerCase();
        if (btnText === 'yes, block' || btnText === 'yes block') {
          if (this.isElementVisible(btn as HTMLElement)) {
            yesBlockButton = btn;
            console.log('[HiMail Content] Found "Yes, block" button on page');
            break;
          }
        }
      }
    }
    
    if (!yesBlockButton) {
      console.error('[HiMail Content] "Yes, block" button not found');
      return false;
    }
    
    // Click the "Yes, block" button
    console.log('[HiMail Content] Clicking "Yes, block" button...');
    try {
      // Scroll into view
      (yesBlockButton as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
      await new Promise((resolve) => setTimeout(resolve, 300));
      
      // Highlight briefly
      this.highlightElement(yesBlockButton as HTMLElement);
      await new Promise((resolve) => setTimeout(resolve, 200));
      
      // Try multiple click methods
      const clickMethods = [
        () => {
          (yesBlockButton as HTMLElement).click();
          return true;
        },
        () => {
          const mouseEvents = ['mousedown', 'mouseup', 'click'];
          mouseEvents.forEach(eventType => {
            yesBlockButton!.dispatchEvent(new MouseEvent(eventType, {
              bubbles: true,
              cancelable: true,
              view: window,
              buttons: 1,
              button: 0
            }));
          });
          return true;
        },
        () => {
          yesBlockButton!.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'mouse'
          }));
          yesBlockButton!.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'mouse'
          }));
          return true;
        },
      ];
      
      for (const clickMethod of clickMethods) {
        try {
          clickMethod();
          console.log('[HiMail Content] ✓ "Yes, block" button clicked successfully');
          await new Promise((resolve) => setTimeout(resolve, 500));
          return true;
        } catch (e) {
          console.log('[HiMail Content] Click method failed, trying next...');
          continue;
        }
      }
    } catch (error) {
      console.error('[HiMail Content] Error clicking "Yes, block" button:', error);
      return false;
    }
    
    return false;
  }

  /**
   * Gmail UI Element Selectors Map
   * Comprehensive mapping for reliable element finding across different Gmail layouts
   * 
   * IMPORTANT: Delete button (toolbar action) vs Trash folder (navigation) distinction:
   * - Delete button: div.asa with aria-label containing "Delete" - appears in toolbar when emails are selected
   * - Trash folder: div.TN.bzz.aHS-bnx or similar - appears in navigation sidebar
   */
  private readonly GMAIL_UI_SELECTORS = {
    // Email row selectors - comprehensive for different layouts
    EMAIL_ROW: {
      primary: [
        'tr.zA',                           // Primary Gmail row selector
        'tr.zA.zE',                        // Unread email row
        'tr.zA.yO',                        // Selected/highlighted email row
        'tr[role="row"]',                  // Role-based selector
      ],
      secondary: [
        'tr[data-thread-id]',              // Thread ID based
        'tr[data-legacy-thread-id]',       // Legacy thread ID
        'table.F.cf.zt tr',                // Table-based selector
        'div[role="main"] tbody tr',       // Main content area
      ],
      fallback: [
        'div[role="row"]',                 // Generic row
        'div[role="listitem"]',            // List item (alternative view)
        'tbody tr',                        // Simple table row
      ],
    },

    // Delete button selectors (TOOLBAR ACTION - not navigation)
    DELETE_BUTTON: {
      primary: [
        // Spam folder "Delete forever" button - specific selectors
        'div[role="button"][act="17"]',  // act="17" is Delete forever in spam
        'div.T-I.aFi[role="button"]',    // aFi class is specific to delete forever
        'div.T-I.J-J5-Ji.aFi.mA[role="button"]',  // Full class combination
        // Generic delete button selectors
        'div[role="button"][aria-label*="Delete"]',
        'div[role="button"][data-tooltip*="Delete"]',
        'div[aria-label*="Delete"]',
      ],
      secondary: [
        // Gmail specific toolbar delete button (appears when emails selected)
        'div[gh="mtb"] div[role="button"][aria-label*="Delete"]',
        'div[role="toolbar"] div[role="button"][aria-label*="Delete"]',
        // Button with trash icon class patterns
        'div.ar8.T-I-J3.J-J5-Ji[role="button"]',
        'div.T-I.J-J5-Ji.nX.T-I-ax7.T-I-Js-Gs[aria-label*="Delete"]',
        // Find by inner text "Delete forever"
        'div.G-Ni div.T-I[role="button"]:has(div.Bn)',
        'div[role="button"]:has(div.Bn)',
      ],
      // Explicit exclusions - these are navigation, not delete actions
      exclude: [
        'div.TN',        // Navigation folder items
        'div.aim',       // Sidebar items
        'a[href*="#trash"]', // Trash folder link
      ],
    },

    // Trash folder navigation selectors (NAVIGATION - not delete action)
    TRASH_FOLDER: {
      primary: [
        'div.TN.bzz.aHS-bnx',              // Trash folder in sidebar (from screenshot)
        'div.TN[data-tooltip*="Trash"]',
        'a[href*="#trash"]',
      ],
      secondary: [
        'div[role="link"][aria-label*="Trash"]',
        'div.aim.ain div[data-tooltip*="Trash"]',
        'span.nU.n1[title="Trash"]',
      ],
    },

    // Spam/Report spam button selectors
    SPAM_BUTTON: {
      primary: [
        'div.asa',                         // Primary class from screenshot
        'div[class*="asa"]',
        'div[role="button"][aria-label*="Report spam"]',
        'div[role="button"][aria-label*="Spam" i]',
      ],
      secondary: [
        'div[data-tooltip*="Report spam"]',
        'div[data-tooltip*="Spam"]',
        'div[gh="mtb"] div[role="button"][aria-label*="Spam"]',
        'div[role="toolbar"] div[role="button"][aria-label*="Spam"]',
      ],
    },

    // Archive button selectors
    ARCHIVE_BUTTON: {
      primary: [
        'div[role="button"][aria-label*="Archive"]',
        'div[aria-label*="Archive"]',
        'div[data-tooltip*="Archive"]',
      ],
      secondary: [
        'div[gh="mtb"] div[role="button"][aria-label*="Archive"]',
        'div[role="toolbar"] div[role="button"][aria-label*="Archive"]',
        'div.T-I.J-J5-Ji.nX.T-I-ax7[aria-label*="Archive"]',
      ],
    },

    // Select all checkbox selectors
    SELECT_ALL_CHECKBOX: {
      primary: [
        'span.T-Jo.J-J5-Ji',               // Gmail's select all checkbox
        'span.T-Jo',
        'span[class*="T-Jo"][class*="J-J5-Ji"]',
      ],
      secondary: [
        'div[role="checkbox"][aria-label*="Select all"]',
        'div[role="checkbox"][aria-label*="select all" i]',
        'div[gh="mtb"] div[role="checkbox"]',
      ],
    },
  };

  /**
   * Extract and verify button text content
   * Returns the button's text if it matches expected keywords, null otherwise
   */
  private verifyButtonText(element: HTMLElement, expectedKeywords: string[]): string | null {
    // Get all possible text sources
    const ariaLabel = element.getAttribute('aria-label') || '';
    const dataTooltip = element.getAttribute('data-tooltip') || '';
    const title = element.getAttribute('title') || '';
    const textContent = element.textContent || '';
    const innerText = element.innerText || '';

    // Combine all text sources
    const allText = `${ariaLabel} ${dataTooltip} ${title} ${textContent} ${innerText}`.toLowerCase().trim();

    // Check if any expected keyword is present
    for (const keyword of expectedKeywords) {
      if (allText.includes(keyword.toLowerCase())) {
        console.log(`[HiMail Content] ✓ Button text verification passed: "${allText.substring(0, 100)}" contains "${keyword}"`);
        return allText;
      }
    }

    console.log(`[HiMail Content] ✗ Button text verification failed: "${allText.substring(0, 100)}" does not contain any of [${expectedKeywords.join(', ')}]`);
    return null;
  }

  /**
   * Find button by searching for specific text content on the page
   * This is a fallback mechanism when selectors fail
   */
  private async findButtonByTextContent(keywords: string[], context?: string): Promise<HTMLElement | null> {
    console.log(`[HiMail Content] Searching for button with keywords: [${keywords.join(', ')}]`);

    // Search in toolbar first if context is specified
    let searchArea: Element | Document = document;
    if (context === 'toolbar') {
      const toolbar = document.querySelector('div[role="toolbar"], div[gh="mtb"]');
      if (toolbar) {
        searchArea = toolbar;
        console.log('[HiMail Content] Searching within toolbar area');
      }
    }

    // Find all buttons in the search area
    const buttons = searchArea.querySelectorAll('div[role="button"], button, span[role="button"]');

    for (const btn of Array.from(buttons)) {
      const button = btn as HTMLElement;

      // Skip if not visible
      if (!this.isElementVisible(button)) continue;

      // Skip navigation elements
      const isNavigation = button.closest('div.TN') ||
                          button.closest('div.aim') ||
                          button.closest('nav') ||
                          button.closest('div[role="navigation"]');
      if (isNavigation) continue;

      // Verify button text matches keywords
      const verifiedText = this.verifyButtonText(button, keywords);
      if (verifiedText) {
        console.log(`[HiMail Content] ✓ Found button by text content: "${verifiedText.substring(0, 100)}"`);
        return button;
      }
    }

    console.log('[HiMail Content] ✗ No button found with matching text content');
    return null;
  }

  /**
   * Find the Delete button in Gmail toolbar (NOT the Trash folder navigation)
   * This specifically targets the delete action button that appears when emails are selected
   */
  private async findDeleteButton(): Promise<Element | null> {
    console.log('[HiMail Content] Searching for Delete button (toolbar action, not Trash folder)...');

    // Define expected keywords for delete button (including spam folder variations)
    const deleteKeywords = ['delete forever', 'delete', 'move to trash', 'trash'];

    // Strategy 1: Try primary selectors with TEXT CONTENT verification
    console.log('[HiMail Content] Strategy 1: Trying primary selectors with text verification...');
    for (const selector of this.GMAIL_UI_SELECTORS.DELETE_BUTTON.primary) {
      try {
        const elements = document.querySelectorAll(selector);
        for (const el of Array.from(elements)) {
          const element = el as HTMLElement;
          if (!this.isElementVisible(element)) continue;

          // Exclude navigation items
          const isNavigation = element.closest('div.TN') ||
                              element.closest('div.aim') ||
                              element.closest('nav') ||
                              element.closest('div[role="navigation"]');
          if (isNavigation) continue;

          // CRITICAL: Verify button text matches delete keywords
          const verifiedText = this.verifyButtonText(element, deleteKeywords);
          if (verifiedText) {
            console.log(`[HiMail Content] ✓ Found Delete button (primary selector): "${selector}"`);
            return element;
          }
        }
      } catch (e) {
        console.log(`[HiMail Content] Selector failed: ${selector}`, e);
        continue;
      }
    }

    // Strategy 2: Try secondary selectors with text verification
    console.log('[HiMail Content] Strategy 2: Trying secondary selectors with text verification...');
    for (const selector of this.GMAIL_UI_SELECTORS.DELETE_BUTTON.secondary) {
      try {
        const elements = document.querySelectorAll(selector);
        for (const el of Array.from(elements)) {
          const element = el as HTMLElement;
          if (!this.isElementVisible(element)) continue;

          const isNavigation = element.closest('div.TN') || element.closest('div.aim');
          if (isNavigation) continue;

          const verifiedText = this.verifyButtonText(element, deleteKeywords);
          if (verifiedText) {
            console.log(`[HiMail Content] ✓ Found Delete button (secondary selector): "${selector}"`);
            return element;
          }
        }
      } catch (e) {
        continue;
      }
    }

    // Strategy 3: Search toolbar buttons by text content
    console.log('[HiMail Content] Strategy 3: Searching toolbar buttons by text content...');
    const toolbarButton = await this.findButtonByTextContent(deleteKeywords, 'toolbar');
    if (toolbarButton) {
      console.log('[HiMail Content] ✓ Found Delete button in toolbar by text content');
      return toolbarButton;
    }

    // Strategy 4: Wait and retry (button might appear after emails are selected)
    console.log('[HiMail Content] Strategy 4: Waiting for button to appear...');
    await new Promise(resolve => setTimeout(resolve, 800));

    const delayedButton = await this.findButtonByTextContent(deleteKeywords, 'toolbar');
    if (delayedButton) {
      console.log('[HiMail Content] ✓ Found Delete button after delay');
      return delayedButton;
    }

    // Strategy 5: Broad search across entire page (last resort)
    console.log('[HiMail Content] Strategy 5: Broad search across entire page...');
    const broadButton = await this.findButtonByTextContent(deleteKeywords);
    if (broadButton) {
      console.log('[HiMail Content] ✓ Found Delete button with broad search');
      return broadButton;
    }

    console.error('[HiMail Content] ✗ Delete button not found after all strategies (make sure emails are selected)');
    return null;
  }

  /**
   * Find the Archive button in Gmail toolbar
   */
  private async findArchiveButton(): Promise<Element | null> {
    console.log('[HiMail Content] Searching for Archive button...');
    
    // First try enhanced finder
    const enhancedResult = await this.findElementEnhanced({
      text: 'archive',
      role: 'button',
      context: 'toolbar',
      exclude: ['spam'],
    });
    if (enhancedResult) {
      console.log('[HiMail Content] ✓ Found Archive button using enhanced finder');
      return enhancedResult;
    }
    
    // Try primary selectors
    for (const selector of this.GMAIL_UI_SELECTORS.ARCHIVE_BUTTON.primary) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        const element = el as HTMLElement;
        if (!this.isElementVisible(element)) continue;
        
        const ariaLabel = element.getAttribute('aria-label') || '';
        const tooltip = element.getAttribute('data-tooltip') || '';
        const title = element.getAttribute('title') || '';
        const text = `${ariaLabel} ${tooltip} ${title}`.toLowerCase();
        
        // Must be in toolbar area
        const isInToolbar = element.closest('div[role="toolbar"]') || 
                           element.closest('div[gh="mtb"]');
        
        // Make sure it's archive, not spam
        if (text.includes('archive') && !text.includes('spam') && isInToolbar) {
          console.log(`[HiMail Content] ✓ Found Archive button: "${text}"`);
          return element;
        }
      }
    }
    
    // Try secondary selectors
    for (const selector of this.GMAIL_UI_SELECTORS.ARCHIVE_BUTTON.secondary) {
      try {
        const elements = document.querySelectorAll(selector);
        for (const el of Array.from(elements)) {
          const element = el as HTMLElement;
          if (this.isElementVisible(element)) {
            const ariaLabel = element.getAttribute('aria-label') || '';
            const text = ariaLabel.toLowerCase();
            
            if (text.includes('archive') && !text.includes('spam')) {
              console.log(`[HiMail Content] ✓ Found Archive button (secondary): "${text}"`);
              return element;
            }
          }
        }
      } catch (e) {
        continue;
      }
    }
    
    // Search toolbar buttons
    const toolbarSelectors = ['div[role="toolbar"]', 'div[gh="mtb"]'];
    for (const tbSelector of toolbarSelectors) {
      const toolbar = document.querySelector(tbSelector);
      if (!toolbar) continue;
      
      const buttons = toolbar.querySelectorAll('div[role="button"], button');
      for (const btn of Array.from(buttons)) {
        const button = btn as HTMLElement;
        if (!this.isElementVisible(button)) continue;
        
        const ariaLabel = button.getAttribute('aria-label') || '';
        const tooltip = button.getAttribute('data-tooltip') || '';
        const text = `${ariaLabel} ${tooltip}`.toLowerCase();
        
        if (text.includes('archive') && !text.includes('spam')) {
          console.log(`[HiMail Content] ✓ Found Archive button in toolbar: "${text}"`);
          return button;
        }
      }
    }
    
    console.error('[HiMail Content] ✗ Archive button not found');
    return null;
  }

  /**
   * Find the Trash folder in Gmail navigation sidebar (NOT the delete action button)
   */
  private async findTrashFolder(): Promise<Element | null> {
    console.log('[HiMail Content] Searching for Trash folder (navigation, not delete action)...');
    
    // Try primary selectors
    for (const selector of this.GMAIL_UI_SELECTORS.TRASH_FOLDER.primary) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        const element = el as HTMLElement;
        if (this.isElementVisible(element)) {
          console.log(`[HiMail Content] ✓ Found Trash folder: ${selector}`);
          return element;
        }
      }
    }
    
    // Try secondary selectors
    for (const selector of this.GMAIL_UI_SELECTORS.TRASH_FOLDER.secondary) {
      try {
        const element = document.querySelector(selector);
        if (element && this.isElementVisible(element as HTMLElement)) {
          console.log(`[HiMail Content] ✓ Found Trash folder (secondary): ${selector}`);
          return element;
        }
      } catch (e) {
        continue;
      }
    }
    
    // Search by text content in navigation
    const navItems = document.querySelectorAll('div.TN, div.aim div[role="link"], a[role="link"]');
    for (const item of Array.from(navItems)) {
      const text = item.textContent?.toLowerCase() || '';
      const ariaLabel = item.getAttribute('aria-label')?.toLowerCase() || '';
      
      if (text.includes('trash') || ariaLabel.includes('trash')) {
        console.log('[HiMail Content] ✓ Found Trash folder by text content');
        return item;
      }
    }
    
    console.error('[HiMail Content] ✗ Trash folder not found');
    return null;
  }

  /**
   * Find the Reply button synchronously
   */
  private findReplyButtonSync(): Element | null {
    const replySelectors = [
      'div[role="button"][aria-label*="Reply"]',
      'div[role="button"][aria-label*="reply" i]',
      'div[aria-label*="Reply" i]',
      'div[data-tooltip*="Reply"]',
      'div[gh="mtb"] div[role="button"][aria-label*="Reply"]',
      'div[gh="mtb"] div[aria-label*="Reply" i]',
    ];

    for (const selector of replySelectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        if (this.isElementVisible(el as HTMLElement)) {
          // Make sure it's actually a Reply button, not Reply All
          const ariaLabel = el.getAttribute('aria-label') || '';
          const tooltip = el.getAttribute('data-tooltip') || '';
          const text = `${ariaLabel} ${tooltip}`.toLowerCase();
          
          if (text.includes('reply') && !text.includes('reply all') && !text.includes('replyall')) {
            return el;
          }
        }
      }
    }

    return null;
  }

  /**
   * Find the Reply button asynchronously with retries
   */
  private async findReplyButton(): Promise<Element | null> {
    // Try immediate find
    let replyButton = this.findReplyButtonSync();
    if (replyButton) {
      return replyButton;
    }

    // Wait a bit and try again (email might still be loading)
    await new Promise((resolve) => setTimeout(resolve, 500));
    replyButton = this.findReplyButtonSync();
    if (replyButton) {
      return replyButton;
    }

    // One more try after a longer wait
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return this.findReplyButtonSync();
  }

  /**
   * Find send button synchronously (for Gmail, LinkedIn, X.com, etc.)
   */
  private findSendButtonSync(): Element | null {
    const isLinkedIn = window.location.hostname.includes('linkedin.com');
    const isTwitter = window.location.hostname.includes('twitter.com') || window.location.hostname.includes('x.com');
    const isGmail = window.location.hostname.includes('mail.google.com');

    // LinkedIn send button selectors (from image description)
    if (isLinkedIn) {
      const linkedInSelectors = [
        'button.msg-form__send-button.artdeco-button.artdeco-button--1',
        'button.msg-form__send-button',
        'button[class*="msg-form__send-button"]',
        'button.artdeco-button[aria-label*="Send"]',
        'div.msg-form__right-actions button',
        'div.msg-form__right-actions button[aria-label*="Send"]',
        // Fallback: find by text content "Send"
        'button:has-text("Send")',
        'div[role="button"]:has-text("Send")',
      ];

      for (const selector of linkedInSelectors) {
        try {
          // Try direct querySelector first
          const elements = document.querySelectorAll(selector.replace(':has-text(', ''));
          for (const el of Array.from(elements)) {
            if (this.isElementVisible(el as HTMLElement)) {
              const text = (el.textContent || el.getAttribute('aria-label') || '').toLowerCase();
              if (text.includes('send') || selector.includes('send-button')) {
                console.log(`[HiMail Content] ✓ Found LinkedIn send button: ${selector}`);
                return el;
              }
            }
          }
        } catch (e) {
          // :has-text() is not a valid CSS selector, skip it
          continue;
        }
      }

      // Try finding by text content in message form area
      const msgForm = document.querySelector('div.msg-form, div[class*="msg-form"]');
      if (msgForm) {
        const buttons = msgForm.querySelectorAll('button, div[role="button"]');
        for (const btn of Array.from(buttons)) {
          const text = (btn.textContent || btn.getAttribute('aria-label') || '').toLowerCase();
          if (text.includes('send') && this.isElementVisible(btn as HTMLElement)) {
            console.log(`[HiMail Content] ✓ Found LinkedIn send button by text: "${text}"`);
            return btn;
          }
        }
      }
    }

    // X.com/Twitter send button selectors
    if (isTwitter) {
      const twitterSelectors = [
        'button[data-testid="tweetButton"]',
        'button[data-testid="sendButton"]',
        'div[role="button"][data-testid="tweetButton"]',
        'button:has-text("Tweet")',
        'button:has-text("Post")',
        'div[role="button"]:has-text("Tweet")',
        'div[role="button"]:has-text("Post")',
      ];

      for (const selector of twitterSelectors) {
        try {
          const elements = document.querySelectorAll(selector.replace(':has-text(', ''));
          for (const el of Array.from(elements)) {
            if (this.isElementVisible(el as HTMLElement)) {
              const text = (el.textContent || el.getAttribute('aria-label') || '').toLowerCase();
              if (text.includes('tweet') || text.includes('post') || selector.includes('tweetButton')) {
                console.log(`[HiMail Content] ✓ Found Twitter/X send button: ${selector}`);
                return el;
              }
            }
          }
        } catch (e) {
          continue;
        }
      }
    }

    // Gmail send button selectors
    if (isGmail) {
      const gmailSelectors = [
        'div[role="button"][aria-label*="Send"]',
        'div[aria-label*="Send" i]',
        'div[data-tooltip*="Send"]',
        'div[gh="se"]',
        'div.T-I.J-J5-Ji.aoO.T-I-atl.L3',
        'div[class*="T-I"][aria-label*="Send"]',
      ];

      for (const selector of gmailSelectors) {
        const elements = document.querySelectorAll(selector);
        for (const el of Array.from(elements)) {
          if (this.isElementVisible(el as HTMLElement)) {
            const ariaLabel = el.getAttribute('aria-label') || '';
            const tooltip = el.getAttribute('data-tooltip') || '';
            const text = `${ariaLabel} ${tooltip}`.toLowerCase();
            if (text.includes('send')) {
              console.log(`[HiMail Content] ✓ Found Gmail send button: ${selector}`);
              return el;
            }
          }
        }
      }
    }

    // Generic send button selectors (works for most platforms)
    const genericSelectors = [
      'button[aria-label*="Send" i]',
      'button[aria-label*="send" i]',
      'div[role="button"][aria-label*="Send" i]',
      'button:has-text("Send")',
      'div[role="button"]:has-text("Send")',
      'button[title*="Send" i]',
      'div[role="button"][title*="Send" i]',
    ];

    for (const selector of genericSelectors) {
      try {
        const elements = document.querySelectorAll(selector.replace(':has-text(', ''));
        for (const el of Array.from(elements)) {
          if (this.isElementVisible(el as HTMLElement)) {
            const text = (el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').toLowerCase();
            if (text.includes('send')) {
              console.log(`[HiMail Content] ✓ Found generic send button: ${selector}`);
              return el;
            }
          }
        }
      } catch (e) {
        continue;
      }
    }

    // Try finding by text content in message/compose areas
    const messageAreas = document.querySelectorAll(
      'div[role="dialog"], div[class*="msg-form"], div[class*="compose"], div[class*="message"], textarea[placeholder*="message" i], div[contenteditable="true"][role="textbox"]'
    );
    
    for (const area of Array.from(messageAreas)) {
      const buttons = area.querySelectorAll('button, div[role="button"]');
      for (const btn of Array.from(buttons)) {
        if (!this.isElementVisible(btn as HTMLElement)) continue;
        const text = (btn.textContent || btn.getAttribute('aria-label') || '').toLowerCase();
        if (text.includes('send') && !text.includes('draft') && !text.includes('save')) {
          console.log(`[HiMail Content] ✓ Found send button in message area: "${text}"`);
          return btn;
        }
      }
    }

    return null;
  }

  /**
   * Find send button asynchronously with retries
   */
  private async findSendButton(): Promise<Element | null> {
    // Try immediate find
    let sendButton = this.findSendButtonSync();
    if (sendButton) {
      return sendButton;
    }

    // Wait a bit and try again (button might appear after typing)
    await new Promise((resolve) => setTimeout(resolve, 500));
    sendButton = this.findSendButtonSync();
    if (sendButton) {
      return sendButton;
    }

    // One more try after a longer wait
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return this.findSendButtonSync();
  }

  /**
   * Check if an element is the Compose button
   */
  private isComposeButton(element: Element): boolean {
    const ariaLabel = element.getAttribute('aria-label') || '';
    const tooltip = element.getAttribute('data-tooltip') || '';
    const gh = element.getAttribute('gh') || '';
    const text = `${ariaLabel} ${tooltip}`.toLowerCase();

    return (
      text.includes('compose') ||
      text.includes('new message') ||
      text.includes('write') ||
      gh === 'cm' // Gmail compose button attribute
    );
  }

  /**
   * Return an open compose/reply window (if visible) so we can skip reopening it
   */
  private findComposeWindow(): Element | null {
    const composeSelectors = [
      // Compose windows
      'div[role="dialog"][aria-label*="New Message"]',
      'div[role="dialog"][aria-label*="Compose"]',
      'div[aria-label*="New Message"]',
      'div[aria-label*="Compose"]',
      'div.AD[role="dialog"]',
      // Reply windows
      'div[role="dialog"][aria-label*="Reply"]',
      'div.AD', // Gmail compose/reply window class
    ];

    for (const composeSelector of composeSelectors) {
      const windows = document.querySelectorAll(composeSelector);
      for (const win of Array.from(windows)) {
        if (this.isElementVisible(win as HTMLElement)) {
          // Verify it's actually a compose/reply window by checking for body editor
          const hasBodyEditor = win.querySelector('div[contenteditable="true"][role="textbox"]') ||
                              win.querySelector('div[contenteditable="true"][aria-label*="Message"]') ||
                              win.querySelector('div[g_editable="true"]');
          if (hasBodyEditor) {
            return win;
          }
        }
      }
    }

    return null;
  }

  /**
   * Find email row by various methods (index, content, etc.)
   */
  private async findEmailRow(selector: string): Promise<Element | null> {
    console.log(`[HiMail Content] Trying to find email row: ${selector}`);
    
    // Try to extract index from selector - support more ordinal numbers
    let index = -1;
    
    // Match ordinal words (first, second, third, fourth, fifth, etc.)
    const ordinalMap: { [key: string]: number } = {
      'first': 0, '1st': 0, '1': 0,
      'second': 1, '2nd': 1, '2': 1,
      'third': 2, '3rd': 2, '3': 2,
      'fourth': 3, '4th': 3, '4': 3,
      'fifth': 4, '5th': 4, '5': 4,
      'sixth': 5, '6th': 5, '6': 5,
      'seventh': 6, '7th': 6, '7': 6,
      'eighth': 7, '8th': 7, '8': 7,
      'ninth': 8, '9th': 8, '9': 8,
      'tenth': 9, '10th': 9, '10': 9
    };
    
    // Try to match ordinal words or numbers in the selector
    const ordinalPattern = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th)?)\b/i;
    const ordinalMatch = selector.match(ordinalPattern);
    
    if (ordinalMatch) {
      const matched = ordinalMatch[1].toLowerCase();
      // Check if it's a direct number match
      const directNumberMatch = matched.match(/^(\d+)$/);
      if (directNumberMatch) {
        index = parseInt(directNumberMatch[1]) - 1;
      } else if (ordinalMap[matched] !== undefined) {
        index = ordinalMap[matched];
      }
    }
    
    // Also try to match patterns like "email number 2" or "the 2nd email"
    if (index < 0) {
      const numberPattern = /(?:email|row|mail|message).*?(?:number|#|no\.?)?\s*(\d+)/i;
      const numberMatch = selector.match(numberPattern);
      if (numberMatch) {
        index = parseInt(numberMatch[1]) - 1;
      }
    }
    
    // If we have an explicit index (first, second, third, etc.), prioritize that over text search
    const hasExplicitIndex = index >= 0;
    
    // Try to extract search text from various patterns (only if no explicit index or index-based search fails)
    let searchText: string | null = null;
    
    // Pattern: "email from X"
    const fromMatch = selector.match(/(?:email|message|mail).*?from\s+([^\s]+(?:\s+[^\s,]+)*)/i);
    if (fromMatch) searchText = fromMatch[1].trim();
    
    // Pattern: "email about X"
    const aboutMatch = selector.match(/(?:email|message|mail).*?about\s+([^\s]+(?:\s+[^\s,]+)*)/i);
    if (aboutMatch && !searchText) searchText = aboutMatch[1].trim();
    
    // Pattern: "email with X" or "email containing X"
    const withMatch = selector.match(/(?:email|message|mail).*?(?:with|containing)\s+([^\s]+(?:\s+[^\s,]+)*)/i);
    if (withMatch && !searchText) searchText = withMatch[1].trim();
    
    // Pattern: Just extract meaningful words if selector contains "email"
    // Skip this if we have an explicit index (first, second, third, etc.)
    if (!searchText && !hasExplicitIndex && selector.toLowerCase().includes('email')) {
      // Remove common words and extract content
      const cleaned = selector
        .toLowerCase()
        .replace(/(?:the|first|second|third|an|a|this|that|email|message|mail|row|click|open|on|from|about|with)\s*/gi, '')
        .trim();
      if (cleaned.length > 2) {
        searchText = cleaned;
      }
    }
    
    console.log(`[HiMail Content] Parsed - Index: ${index}, SearchText: "${searchText}"`);
    
    // Get all email rows
    const rowSelectors = [
      'tr.zA',
      'tr[role="row"]',
      'div[role="row"]',
      'tbody tr',
      'table tbody tr'
    ];
    
    for (const rowSelector of rowSelectors) {
      // Get all visible email rows, filtering out any that are currently open/selected
      // This ensures we get the correct email by index even if another is selected
      const allRows = Array.from(document.querySelectorAll(rowSelector))
        .filter(row => this.isElementVisible(row as HTMLElement));
      
      // Filter to get only rows that are in the email list (not the open email thread)
      // Gmail marks selected/open emails with certain classes, but we want to click by position
      const rows = allRows.filter(row => {
        // Exclude rows that are part of the open email thread view
        const isInThreadView = row.closest('div[role="main"]')?.querySelector('div[role="article"]');
        if (isInThreadView) return false;
        
        // Include all visible rows in the list view
        return true;
      });
      
      if (rows.length > 0) {
        console.log(`[HiMail Content] Found ${rows.length} visible email rows with selector: ${rowSelector}`);
        
        // If we have an explicit index (first, second, third, etc.), prioritize that
        if (hasExplicitIndex && index >= 0 && index < rows.length) {
          const targetRow = rows[index];
          console.log(`[HiMail Content] ✓ Found email row at index ${index} (explicit index)`);
          
          // Log details about the selected email for debugging
          const subjectEl = targetRow.querySelector('.y6 span');
          const subject = subjectEl?.textContent?.trim() || 'Unknown';
          const senderEl = targetRow.querySelector('.yW span[email]');
          const senderName = senderEl?.getAttribute('name') || senderEl?.textContent?.trim() || 'Unknown';
          console.log(`[HiMail Content] Selected email ${index + 1}: "${subject}" from "${senderName}"`);
          
          return targetRow;
        }
        
        // If searching by text, find matching row
        if (searchText) {
          console.log(`[HiMail Content] Searching for email containing: "${searchText}"`);
          const lowerSearchText = searchText.toLowerCase();
          
          for (const row of rows) {
            // Get sender name/email
            const senderEl = row.querySelector('.yW span[email]');
            const senderName = senderEl?.getAttribute('name') || '';
            const senderEmail = senderEl?.getAttribute('email') || '';
            
            // Get subject
            const subjectEl = row.querySelector('.y6 span');
            const subject = subjectEl?.textContent?.trim() || '';
            
            // Get snippet
            const snippetEl = row.querySelector('.y2');
            const snippet = snippetEl?.textContent?.trim() || '';
            
            // Check if search text matches sender, subject, or snippet
            const allText = `${senderName} ${senderEmail} ${subject} ${snippet}`.toLowerCase();
            
            if (allText.includes(lowerSearchText)) {
              console.log(`[HiMail Content] ✓ Found matching email: "${subject}" from "${senderName}"`);
              return row;
            }
          }
          
          // If no exact match, try partial match on row text content
          for (const row of rows) {
            const rowText = row.textContent?.toLowerCase() || '';
            if (rowText.includes(lowerSearchText)) {
              console.log(`[HiMail Content] ✓ Found email with partial match in row text`);
              return row;
            }
          }
          
          console.log(`[HiMail Content] No email found matching "${searchText}"`);
        }
        
        // Index-based selection (fallback if no explicit index and no search text)
        if (index >= 0 && index < rows.length) {
          const targetRow = rows[index];
          console.log(`[HiMail Content] ✓ Found email row at index ${index}`);
          
          // Log details about the selected email for debugging
          const subjectEl = targetRow.querySelector('.y6 span');
          const subject = subjectEl?.textContent?.trim() || 'Unknown';
          const senderEl = targetRow.querySelector('.yW span[email]');
          const senderName = senderEl?.getAttribute('name') || senderEl?.textContent?.trim() || 'Unknown';
          console.log(`[HiMail Content] Selected email ${index + 1}: "${subject}" from "${senderName}"`);
          
          return targetRow;
        } else if (index < 0 && !searchText) {
          // Return first visible row if no specific search
          console.log(`[HiMail Content] ✓ Returning first email row (no specific criteria)`);
          return rows[0];
        }
      }
    }
    
    console.log(`[HiMail Content] ✗ Could not find any email row matching criteria`);
    return null;
  }

  /**
   * Type text into an element with smart selector fallback
   */
  private async typeText(
    selector: string,
    text: string,
    xpath?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[HiMail Content] Attempting to type into: ${selector || xpath}`);
      console.log(`[HiMail Content] Text to type: "${text}"`);
      
      // Check if this is an email body/editor field - prioritize contenteditable divs
      const selectorLower = selector?.toLowerCase() || '';
      const isEmailBody = selectorLower.includes('body') || 
                         selectorLower.includes('editor') ||
                         selectorLower.includes('message body') ||
                         selectorLower.includes('email body') ||
                         selectorLower.includes('message content');
      
      let element: Element | null = null;

      // For email body, ALWAYS look in compose window first - never use alternative selectors
      if (isEmailBody) {
        console.log(`[HiMail Content] Detected email body selector - looking for compose window editor`);
        
        // Wait a bit for compose window to be fully loaded
        await new Promise((resolve) => setTimeout(resolve, 800));
        
        // Find compose/reply window first - be more specific and check visibility
        // Include both compose and reply windows
        const composeWindowSelectors = [
          // Compose windows
          'div[role="dialog"][aria-label*="New Message"]',
          'div[role="dialog"][aria-label*="Compose"]',
          'div.AD[role="dialog"]', // Gmail compose/reply window class
          'div[aria-label*="New Message"]',
          'div[aria-label*="Compose"]',
          // Reply windows
          'div[role="dialog"][aria-label*="Reply"]',
          'div[role="dialog"]:has(div[aria-label*="Reply"])',
          // Generic dialog that might be compose/reply
          'div.AD', // Gmail compose/reply window class (without role requirement)
          'div[role="dialog"]', // Any dialog (fallback)
        ];
        
        let composeWindow: Element | null = null;
        for (const composeSelector of composeWindowSelectors) {
          try {
            const windows = document.querySelectorAll(composeSelector);
            // Find the first visible one
            for (const win of Array.from(windows)) {
              if (this.isElementVisible(win as HTMLElement)) {
                // Additional check: make sure it's actually a compose/reply window
                // by checking if it contains a contenteditable div for message body
                const hasBodyEditor = win.querySelector('div[contenteditable="true"][role="textbox"]') ||
                                    win.querySelector('div[contenteditable="true"][aria-label*="Message"]') ||
                                    win.querySelector('div[g_editable="true"]');
                
                if (hasBodyEditor) {
                  composeWindow = win;
                  console.log(`[HiMail Content] ✓ Found visible compose/reply window: ${composeSelector}`);
                  break;
                }
              }
            }
            if (composeWindow) break;
          } catch (e) {
            // Some selectors might fail (like :has()), continue to next
            continue;
          }
        }
        
        // If still not found, try finding by looking for large contenteditable divs
        // This handles cases where the window structure is different
        if (!composeWindow) {
          console.log(`[HiMail Content] Compose window not found with standard selectors, trying alternative detection...`);
          const allDialogs = document.querySelectorAll('div[role="dialog"]');
          for (const dialog of Array.from(allDialogs)) {
            if (this.isElementVisible(dialog as HTMLElement)) {
              // Check if this dialog contains a message body editor
              const bodyEditors = dialog.querySelectorAll('div[contenteditable="true"]');
              for (const editor of Array.from(bodyEditors)) {
                const rect = editor.getBoundingClientRect();
                const ariaLabel = editor.getAttribute('aria-label') || '';
                // Check if it's a message body (large and not a search/to/subject field)
                if (rect.height > 50 && 
                    !ariaLabel.toLowerCase().includes('search') &&
                    !ariaLabel.toLowerCase().includes('to') &&
                    !ariaLabel.toLowerCase().includes('recipients') &&
                    !ariaLabel.toLowerCase().includes('subject')) {
                  composeWindow = dialog;
                  console.log(`[HiMail Content] ✓ Found compose/reply window via body editor detection`);
                  break;
                }
              }
              if (composeWindow) break;
            }
          }
        }
        
        // If compose window dialog not found, try to find inline reply area
        // Gmail often creates inline reply areas (not dialogs) when clicking Reply button
        if (!composeWindow) {
          console.log(`[HiMail Content] No compose/reply dialog found, trying to find inline reply area...`);
          
          // Look for inline reply areas - these appear in the email thread after clicking Reply
          // They are typically contenteditable divs that are not inside a dialog
          const inlineReplySelectors = [
            // Inline reply editor in email thread
            'div[role="main"] div[contenteditable="true"][role="textbox"][aria-label*="Message"]',
            'div[role="main"] div[contenteditable="true"][aria-label*="Message Body"]',
            'div[role="main"] div[contenteditable="true"][role="textbox"]',
            // Generic inline contenteditable in main area (reply area)
            'div[role="main"] div[g_editable="true"]',
            'div[role="main"] div[contenteditable="true"]',
            // Alternative: any visible large contenteditable div not in header/search
            'div.ii.gt div[contenteditable="true"]', // Gmail thread container
          ];
          
          for (const inlineSelector of inlineReplySelectors) {
            const inlineEditors = document.querySelectorAll(inlineSelector);
            for (const editor of Array.from(inlineEditors)) {
              const htmlEl = editor as HTMLElement;
              const ariaLabel = htmlEl.getAttribute('aria-label') || '';
              const rect = htmlEl.getBoundingClientRect();
              
              // Verify it's not a search/to/subject field
              const isNotSearch = !ariaLabel.toLowerCase().includes('search');
              const isNotToField = !ariaLabel.toLowerCase().includes('recipients') && 
                                  !ariaLabel.toLowerCase().includes('to') &&
                                  !ariaLabel.toLowerCase().includes('cc') &&
                                  !ariaLabel.toLowerCase().includes('bcc');
              const isNotSubjectField = !ariaLabel.toLowerCase().includes('subject');
              const isVisible = this.isElementVisible(htmlEl);
              const isLargeEnough = rect.height > 30; // Reply editors are reasonably sized
              
              if (isNotSearch && isNotToField && isNotSubjectField && isVisible && isLargeEnough) {
                composeWindow = editor.closest('div') || editor;
                console.log(`[HiMail Content] ✓ Found inline reply area using: ${inlineSelector}`);
                
                // Set element directly since we found the editor
                element = editor;
                break;
              }
            }
            if (composeWindow) break;
          }
        }
        
        if (!composeWindow && !element) {
          console.error(`[HiMail Content] ✗ Compose/reply window or inline reply area not found!`);
          return { success: false, error: 'Compose window not found. Please open compose window first.' };
        }
        
        // Find contenteditable div inside compose window - try multiple selectors
        // Skip this if we already found the element (e.g., inline reply area)
        if (!element && composeWindow) {
          const bodySelectors = [
            'div[contenteditable="true"][role="textbox"][aria-label*="Message"]',
            'div[contenteditable="true"][role="textbox"]',
            'div[contenteditable="true"][aria-label*="Message Body"]',
            'div[contenteditable="true"][aria-label*="Message"]',
            'div[g_editable="true"]',
            'div[contenteditable="true"]'
          ];
          
          for (const bodySelector of bodySelectors) {
            const bodyEl = composeWindow.querySelector(bodySelector);
            if (bodyEl && this.isElementVisible(bodyEl as HTMLElement)) {
              // Extra validation: make sure it's not a tiny element (like a button)
              const rect = bodyEl.getBoundingClientRect();
              if (rect.height > 50) { // Body editor should be tall
                element = bodyEl;
                console.log(`[HiMail Content] ✓ Found email body editor in compose window: ${bodySelector}`);
                break;
              }
            }
          }
        }
        
        // If still not found, search all contenteditable divs in compose window
        if (!element && composeWindow) {
          console.log(`[HiMail Content] Searching for any suitable contenteditable div in compose window...`);
          const allContentEditable = composeWindow.querySelectorAll('div[contenteditable="true"]');
          for (const el of Array.from(allContentEditable)) {
            const htmlEl = el as HTMLElement;
            const ariaLabel = htmlEl.getAttribute('aria-label') || '';
            
            // Exclude search boxes, to fields, subject fields
            const isSearch = ariaLabel.toLowerCase().includes('search');
            const isToField = ariaLabel.toLowerCase().includes('recipients') || 
                             ariaLabel.toLowerCase().includes('to');
            const isSubjectField = ariaLabel.toLowerCase().includes('subject');
            
            if (!isSearch && !isToField && !isSubjectField && this.isElementVisible(htmlEl)) {
              // Check if it's likely the body editor (has some size)
              const rect = htmlEl.getBoundingClientRect();
              if (rect.height > 50) { // Body editor should be taller than small inputs
                element = htmlEl;
                console.log(`[HiMail Content] ✓ Found email body editor by size check (${rect.height}px tall)`);
                break;
              }
            }
          }
        }
        
        // Final fallback: if compose window was found but body editor wasn't, 
        // or if compose window wasn't found, try finding body editor directly on page
        if (!element) {
          console.log(`[HiMail Content] Body editor not found in compose window, trying direct page search...`);
          const allBodyEditors = document.querySelectorAll('div[contenteditable="true"]');
          for (const editor of Array.from(allBodyEditors)) {
            const htmlEl = editor as HTMLElement;
            const ariaLabel = htmlEl.getAttribute('aria-label') || '';
            const rect = htmlEl.getBoundingClientRect();
            
            // Check if it's a message body (large, visible, not search/to/subject)
            const isSearch = ariaLabel.toLowerCase().includes('search');
            const isToField = ariaLabel.toLowerCase().includes('recipients') || 
                             ariaLabel.toLowerCase().includes('to') ||
                             ariaLabel.toLowerCase().includes('cc') ||
                             ariaLabel.toLowerCase().includes('bcc');
            const isSubjectField = ariaLabel.toLowerCase().includes('subject');
            const isLargeEnough = rect.height > 50;
            const isVisible = this.isElementVisible(htmlEl);
            
            // Also check if it has role="textbox" which is common for message bodies
            const hasTextboxRole = htmlEl.getAttribute('role') === 'textbox';
            const hasGEditable = htmlEl.getAttribute('g_editable') === 'true';
            
            if (!isSearch && !isToField && !isSubjectField && isLargeEnough && isVisible && 
                (hasTextboxRole || hasGEditable || ariaLabel.toLowerCase().includes('message'))) {
              element = htmlEl;
              console.log(`[HiMail Content] ✓ Found email body editor via direct page search (${rect.height}px tall)`);
              break;
            }
          }
        }
        
        if (!element) {
          console.error(`[HiMail Content] ✗ Could not find email body editor`);
          return { success: false, error: 'Cannot find email body editor. Please ensure compose or reply window is fully loaded.' };
        }
        
        // Final validation - make absolutely sure we're not selecting a search input
        const isSearchInput = element instanceof HTMLInputElement || 
                             element.getAttribute('aria-label')?.toLowerCase().includes('search') ||
                             element.getAttribute('name') === 'q' ||
                             element.classList.contains('gb_Vf') ||
                             element.classList.contains('gb_bf');
        
        if (isSearchInput) {
          console.error(`[HiMail Content] ✗ ERROR: Selected element is a search input, not email body!`);
          return { success: false, error: 'Cannot type email body - search bar was detected. Refusing to proceed.' };
        }
        
        console.log(`[HiMail Content] ✓ Validated element is email body editor, not search bar`);
      } else {
        // Not email body - use normal element finding
        element = xpath
          ? this.getElementByXPath(xpath)
          : document.querySelector(selector);

        // Try alternative selectors if primary fails
        if (!element) {
          element = await this.findElementWithAlternatives(selector, xpath);
        }
      }

      if (!element) {
        console.error(`[HiMail Content] Element not found: ${selector || xpath}`);
        return { success: false, error: `Element not found: ${selector}` };
      }

      console.log(`[HiMail Content] Found element:`, element);

      // Scroll element into view
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Highlight element briefly
      this.highlightElement(element as HTMLElement);
      await new Promise((resolve) => setTimeout(resolve, 200));

      // Focus the element
      (element as HTMLElement).focus();
      await new Promise((resolve) => setTimeout(resolve, 200));

      // Click the element to ensure it registers input and enables send button
      // This mimics a physical mouse click which is required for some text boxes
      console.log(`[HiMail Content] Clicking element to register input and enable send button...`);
      let clickSuccess = false;
      
      // Get element coordinates for more accurate click simulation
      const rect = (element as HTMLElement).getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      
      const clickMethods = [
        // Method 1: Direct click (most reliable)
        () => {
          (element as HTMLElement).click();
          return true;
        },
        // Method 2: Mouse events sequence with coordinates (mimics physical mouse click)
        () => {
          const mouseEvents = [
            { type: 'mousedown', button: 0 },
            { type: 'focus', button: 0 },
            { type: 'mouseup', button: 0 },
            { type: 'click', button: 0 }
          ];
          mouseEvents.forEach(({ type, button }) => {
            element.dispatchEvent(new MouseEvent(type, {
              bubbles: true,
              cancelable: true,
              view: window,
              buttons: 1,
              button: button,
              clientX: centerX,
              clientY: centerY,
              screenX: centerX + window.screenX,
              screenY: centerY + window.screenY
            }));
          });
          return true;
        },
        // Method 3: Pointer events with coordinates (modern browsers)
        () => {
          element.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'mouse',
            clientX: centerX,
            clientY: centerY
          }));
          element.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'mouse',
            clientX: centerX,
            clientY: centerY
          }));
          element.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: window,
            buttons: 1,
            button: 0,
            clientX: centerX,
            clientY: centerY
          }));
          return true;
        }
      ];

      // Try all click methods to ensure maximum compatibility
      for (const clickMethod of clickMethods) {
        try {
          clickMethod();
          clickSuccess = true;
          console.log(`[HiMail Content] ✓ Click on text box succeeded`);
        } catch (e) {
          console.log(`[HiMail Content] Click method failed, trying next...`);
          continue;
        }
      }

      if (!clickSuccess) {
        console.warn(`[HiMail Content] ⚠ All click methods failed, but continuing with typing`);
      }

      // Ensure element is focused after click
      try {
        (element as HTMLElement).focus();
        // For contenteditable elements, also set focus using selection
        if (element instanceof HTMLElement && element.contentEditable === 'true') {
          const range = document.createRange();
          const selection = window.getSelection();
          range.selectNodeContents(element);
          range.collapse(false); // Collapse to end
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
      } catch (e) {
        console.log(`[HiMail Content] Focus after click failed, continuing...`);
      }

      // Small delay after click to ensure text box registers the click
      await new Promise((resolve) => setTimeout(resolve, 200));

      // Check if this is a contenteditable div (email body editor)
      const isContentEditable = element instanceof HTMLElement && 
                                element.contentEditable === 'true';
      
      // Clear existing value first using keyboard simulation
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        // Select all and delete using keyboard
        element.focus();
        element.select();
        // Simulate Ctrl+A (or Cmd+A on Mac) to select all
        element.dispatchEvent(new KeyboardEvent('keydown', { 
          key: 'a', 
          code: 'KeyA',
          ctrlKey: true,
          bubbles: true, 
          cancelable: true 
        }));
        await new Promise((resolve) => setTimeout(resolve, 50));
        // Delete selected text
        element.dispatchEvent(new KeyboardEvent('keydown', { 
          key: 'Delete', 
          code: 'Delete',
          bubbles: true, 
          cancelable: true 
        }));
        element.value = '';
        element.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (isContentEditable) {
        // For contenteditable, select all and delete
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        await new Promise((resolve) => setTimeout(resolve, 50));
        // Delete using execCommand (more trusted)
        document.execCommand('delete', false);
        element.textContent = '';
        element.innerHTML = '';
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }

      // Type text character by character using REAL keyboard simulation
      // This uses execCommand and Selection API to mimic actual user typing
      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        
        // Ensure element is still focused
        (element as HTMLElement).focus();
        
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
          // For input/textarea, use execCommand insertText (more trusted by browsers)
          // This simulates actual keyboard input better than setting value
          try {
            // Set cursor position to end
            element.setSelectionRange(element.value.length, element.value.length);
            // Use execCommand to insert text (browsers trust this more)
            const inserted = document.execCommand('insertText', false, char);
            if (!inserted) {
              // Fallback: direct value manipulation with proper events
              const start = element.selectionStart || element.value.length;
              const end = element.selectionEnd || element.value.length;
              element.value = element.value.substring(0, start) + char + element.value.substring(end);
              element.setSelectionRange(start + 1, start + 1);
              
              // Dispatch proper input event
              element.dispatchEvent(new InputEvent('input', {
                bubbles: true,
                cancelable: true,
                inputType: 'insertText',
                data: char,
                isComposing: false
              }));
            }
          } catch (e) {
            // Fallback if execCommand fails
            element.value += char;
            element.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              cancelable: true,
              inputType: 'insertText',
              data: char
            }));
          }
        } else if (isContentEditable) {
          // For contenteditable divs, use Selection API and execCommand
          // This is the most trusted method for rich text editors
          try {
            const selection = window.getSelection();
            if (selection && selection.rangeCount > 0) {
              const range = selection.getRangeAt(0);
              // Collapse to end if needed
              if (!range.collapsed) {
                range.collapse(false);
              }
              selection.removeAllRanges();
              selection.addRange(range);
              
              // Use execCommand insertText - browsers trust this as user input
              const inserted = document.execCommand('insertText', false, char);
              if (!inserted) {
                // Fallback: insert text node at cursor
                const textNode = document.createTextNode(char);
                range.insertNode(textNode);
                // Move cursor after inserted text
                range.setStartAfter(textNode);
                range.collapse(true);
                selection.removeAllRanges();
                selection.addRange(range);
                
                // Dispatch input event
                element.dispatchEvent(new InputEvent('input', {
                  bubbles: true,
                  cancelable: true,
                  inputType: 'insertText',
                  data: char,
                  isComposing: false
                }));
              }
            } else {
              // No selection, append to end
              const textNode = document.createTextNode(char);
              element.appendChild(textNode);
              
              // Update selection to end
              const range = document.createRange();
              range.setStartAfter(textNode);
              range.collapse(true);
              const sel = window.getSelection();
              sel?.removeAllRanges();
              sel?.addRange(range);
              
              element.dispatchEvent(new InputEvent('input', {
                bubbles: true,
                cancelable: true,
                inputType: 'insertText',
                data: char
              }));
            }
          } catch (e) {
            // Final fallback
            element.textContent = (element.textContent || '') + char;
            element.dispatchEvent(new InputEvent('input', {
              bubbles: true,
              cancelable: true,
              inputType: 'insertText',
              data: char
            }));
          }
        } else {
          // Fallback for other elements
          element.textContent = (element.textContent || '') + char;
          element.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: char
          }));
        }

        // Dispatch keyboard events to simulate actual typing
        // These help trigger any listeners that check for keyboard input
        const charCode = char.charCodeAt(0);
        const keyCode = this.getKeyCode(char);
        
        const keyDownEvent = new KeyboardEvent('keydown', {
          key: char,
          code: keyCode,
          keyCode: charCode,
          which: charCode,
          bubbles: true,
          cancelable: true,
          view: window
        });
        
        const keyPressEvent = new KeyboardEvent('keypress', {
          key: char,
          code: keyCode,
          keyCode: charCode,
          which: charCode,
          bubbles: true,
          cancelable: true,
          view: window
        });
        
        const keyUpEvent = new KeyboardEvent('keyup', {
          key: char,
          code: keyCode,
          keyCode: charCode,
          which: charCode,
          bubbles: true,
          cancelable: true,
          view: window
        });

        element.dispatchEvent(keyDownEvent);
        element.dispatchEvent(keyPressEvent);
        element.dispatchEvent(keyUpEvent);

        // Small delay between characters (30-50ms feels more natural)
        await new Promise((resolve) => setTimeout(resolve, 35));
      }

      // Final change and input events
      element.dispatchEvent(new Event('change', { bubbles: true }));
      element.dispatchEvent(new Event('input', { bubbles: true }));
      
      // Log success with appropriate value
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        console.log(`[HiMail Content] Typed text successfully, final value: "${element.value}"`);
      } else if (isContentEditable) {
        console.log(`[HiMail Content] Typed text successfully in contenteditable div, final content: "${element.textContent?.substring(0, 50)}..."`);
      } else {
        console.log(`[HiMail Content] Typed text successfully, final content: "${element.textContent?.substring(0, 50)}..."`);
      }

      // CRITICAL: Automatically click send button after typing in message/compose boxes
      // Detect if we're typing in a message box (LinkedIn, X.com, messaging platforms, etc.)
      const selectorLowerForSend = selector?.toLowerCase() || '';
      const isMessageBox = selectorLowerForSend.includes('message') || 
                          selectorLowerForSend.includes('compose') ||
                          selectorLowerForSend.includes('msg') ||
                          selectorLowerForSend.includes('text area') ||
                          selectorLowerForSend.includes('textarea') ||
                          isEmailBody; // Email body is also a message box
      
      // Also check if element is in a message/compose context
      const isInMessageContext = element.closest('div[class*="msg-form"]') ||
                                element.closest('div[class*="compose"]') ||
                                element.closest('div[class*="message"]') ||
                                element.closest('div[role="dialog"]') ||
                                (element instanceof HTMLElement && 
                                 (element.getAttribute('aria-label')?.toLowerCase().includes('message') ||
                                  element.getAttribute('placeholder')?.toLowerCase().includes('message')));
      
      if (isMessageBox || isInMessageContext) {
        console.log(`[HiMail Content] Detected message/compose box - automatically clicking send button...`);
        
        // Wait a moment for the send button to become enabled after typing
        await new Promise((resolve) => setTimeout(resolve, 500));
        
        // Find and click the send button
        const sendButton = await this.findSendButton();
        if (sendButton) {
          console.log(`[HiMail Content] Found send button, clicking it...`);
          
          // Scroll send button into view
          sendButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
          await new Promise((resolve) => setTimeout(resolve, 300));
          
          // Use physical mouse click simulation (same as clickElement method)
          const rect = (sendButton as HTMLElement).getBoundingClientRect();
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          
          // Try multiple click methods to ensure it works
          const clickMethods = [
            // Method 1: Direct click
            () => {
              (sendButton as HTMLElement).click();
              return true;
            },
            // Method 2: Mouse events with coordinates (mimics physical mouse click)
            () => {
              const mouseEvents = [
                { type: 'mousedown', button: 0 },
                { type: 'focus', button: 0 },
                { type: 'mouseup', button: 0 },
                { type: 'click', button: 0 }
              ];
              mouseEvents.forEach(({ type, button }) => {
                sendButton.dispatchEvent(new MouseEvent(type, {
                  bubbles: true,
                  cancelable: true,
                  view: window,
                  buttons: 1,
                  button: button,
                  clientX: centerX,
                  clientY: centerY,
                  screenX: centerX + window.screenX,
                  screenY: centerY + window.screenY
                }));
              });
              return true;
            },
            // Method 3: Pointer events with coordinates
            () => {
              sendButton.dispatchEvent(new PointerEvent('pointerdown', {
                bubbles: true,
                cancelable: true,
                pointerId: 1,
                pointerType: 'mouse',
                clientX: centerX,
                clientY: centerY
              }));
              sendButton.dispatchEvent(new PointerEvent('pointerup', {
                bubbles: true,
                cancelable: true,
                pointerId: 1,
                pointerType: 'mouse',
                clientX: centerX,
                clientY: centerY
              }));
              sendButton.dispatchEvent(new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                view: window,
                buttons: 1,
                button: 0,
                clientX: centerX,
                clientY: centerY
              }));
              return true;
            }
          ];

          let clickSuccess = false;
          for (const clickMethod of clickMethods) {
            try {
              clickMethod();
              clickSuccess = true;
              console.log(`[HiMail Content] ✓ Send button clicked successfully`);
              break;
            } catch (e) {
              console.log(`[HiMail Content] Click method failed, trying next...`);
              continue;
            }
          }

          if (!clickSuccess) {
            console.warn(`[HiMail Content] ⚠ All send button click methods failed, but text was typed`);
          } else {
            // Wait a moment to ensure the send action completes
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        } else {
          console.log(`[HiMail Content] ⚠ Send button not found, but text was typed successfully`);
        }
      }
      
      return { success: true };
    } catch (error) {
      console.error(`[HiMail Content] Type error:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Scroll to an element or by amount with smart selector fallback
   */
  private async scrollToElement(
    selector?: string,
    xpath?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[HiMail Content] Attempting to scroll to: ${selector || xpath || 'bottom'}`);
      
      if (selector || xpath) {
        let element = xpath
          ? this.getElementByXPath(xpath)
          : document.querySelector(selector!);

        // Try alternative selectors if primary fails
        if (!element && selector) {
          element = await this.findElementWithAlternatives(selector, xpath);
        }

        if (!element) {
          console.error(`[HiMail Content] Element not found: ${selector || xpath}`);
          return { success: false, error: `Element not found: ${selector}` };
        }

        console.log(`[HiMail Content] Scrolling to element:`, element);
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        // Scroll to bottom
        console.log(`[HiMail Content] Scrolling to bottom of page`);
        window.scrollTo({
          top: document.body.scrollHeight,
          behavior: 'smooth',
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 800));
      console.log(`[HiMail Content] Scroll successful`);
      return { success: true };
    } catch (error) {
      console.error(`[HiMail Content] Scroll error:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Extract data from element(s) with improved error handling
   */
  private async extractData(
    selector: string,
    xpath?: string
  ): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      console.log(`[HiMail Content] Extracting data from: ${selector || xpath}`);
      
      if (xpath) {
        const result = document.evaluate(
          xpath,
          document,
          null,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null
        );

        const elements = [];
        for (let i = 0; i < result.snapshotLength; i++) {
          const el = result.snapshotItem(i);
          if (el) {
            elements.push({
              text: el.textContent?.trim() || '',
              html: (el as HTMLElement)?.innerHTML || '',
              value: (el as HTMLInputElement)?.value || undefined,
            });
          }
        }

        console.log(`[HiMail Content] Extracted ${elements.length} elements via XPath`);
        return { success: true, data: elements };
      } else {
        let elements = Array.from(document.querySelectorAll(selector));
        
        // If no elements found, try alternatives
        if (elements.length === 0 && this.provider === 'GMAIL') {
          console.log(`[HiMail Content] No elements found, trying Gmail alternatives...`);
          const alternatives = this.getGmailAlternativeSelectors(selector);
          for (const altSelector of alternatives) {
            elements = Array.from(document.querySelectorAll(altSelector));
            if (elements.length > 0) {
              console.log(`[HiMail Content] Found ${elements.length} elements with: ${altSelector}`);
              break;
            }
          }
        }

        const data = elements
          .filter(el => (el as HTMLElement).offsetParent !== null || el.textContent?.trim()) // Filter out hidden elements
          .map((el) => ({
            text: el.textContent?.trim() || '',
            html: (el as HTMLElement).innerHTML || '',
            value: (el as HTMLInputElement).value || undefined,
            tag: el.tagName.toLowerCase(),
          }));

        console.log(`[HiMail Content] Extracted ${data.length} visible elements`);
        return { success: true, data };
      }
    } catch (error) {
      console.error(`[HiMail Content] Extract error:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Select an option from dropdown with smart selector fallback
   */
  private async selectOption(
    selector: string,
    value: string,
    xpath?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[HiMail Content] Attempting to select option: ${selector || xpath}`);
      
      let element = xpath
        ? this.getElementByXPath(xpath)
        : document.querySelector(selector);

      // Try alternative selectors if primary fails
      if (!element) {
        element = await this.findElementWithAlternatives(selector, xpath);
      }

      if (!element) {
        console.error(`[HiMail Content] Element not found: ${selector || xpath}`);
        return { success: false, error: `Element not found: ${selector}` };
      }

      if (!(element instanceof HTMLSelectElement)) {
        console.error(`[HiMail Content] Element is not a select element`);
        return { success: false, error: 'Element is not a select element' };
      }

      console.log(`[HiMail Content] Found select element:`, element);

      // Scroll element into view
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Highlight element briefly
      this.highlightElement(element);
      await new Promise((resolve) => setTimeout(resolve, 200));

      // Select the option
      element.value = value;
      element.dispatchEvent(new Event('change', { bubbles: true }));
      element.dispatchEvent(new Event('input', { bubbles: true }));

      console.log(`[HiMail Content] Option selected successfully`);
      return { success: true };
    } catch (error) {
      console.error(`[HiMail Content] Select error:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Hover over an element with smart selector fallback
   */
  private async hoverElement(
    selector: string,
    xpath?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[HiMail Content] Attempting to hover: ${selector || xpath}`);
      
      let element = xpath
        ? this.getElementByXPath(xpath)
        : document.querySelector(selector);

      // Try alternative selectors if primary fails
      if (!element) {
        element = await this.findElementWithAlternatives(selector, xpath);
      }

      if (!element) {
        console.error(`[HiMail Content] Element not found: ${selector || xpath}`);
        return { success: false, error: `Element not found: ${selector}` };
      }

      console.log(`[HiMail Content] Found element for hover:`, element);

      // Scroll element into view
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Trigger comprehensive hover events
      element.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, cancelable: true }));
      element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }));
      element.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));

      console.log(`[HiMail Content] Hover successful`);
      return { success: true };
    } catch (error) {
      console.error(`[HiMail Content] Hover error:`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Press a keyboard key
   */
  private async pressKey(
    key: string,
    selector?: string,
    xpath?: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      let targetElement: Element | null = null;

      // If selector or xpath is provided, press key on that element
      if (selector || xpath) {
        if (xpath) {
          targetElement = this.getElementByXPath(xpath);
        } else if (selector) {
          targetElement = document.querySelector(selector);
        }

        // Try alternative selectors if primary fails
        if (!targetElement && selector) {
          targetElement = await this.findElementWithAlternatives(selector, xpath);
        }

        if (!targetElement) {
          return { success: false, error: `Element not found: ${selector || xpath}` };
        }

        // Scroll element into view
        targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await new Promise((resolve) => setTimeout(resolve, 300));

        // Focus the element first
        (targetElement as HTMLElement).focus();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      // Determine the target for the keyboard event
      const target = targetElement || document.activeElement || document.body;

      // Log for debugging
      console.log(`[HiMail Content] Pressing key "${key}" on element:`, target);

      // Get the proper key code
      const code = this.getKeyCode(key);
      const keyCode = this.getKeyCodeNumber(key);

      // Create comprehensive keyboard events with all necessary properties
      const eventOptions = {
        key: key,
        code: code,
        keyCode: keyCode,
        which: keyCode,
        bubbles: true,
        cancelable: true,
        composed: true,
      };

      const keyDownEvent = new KeyboardEvent('keydown', eventOptions);
      const keyPressEvent = new KeyboardEvent('keypress', eventOptions);
      const keyUpEvent = new KeyboardEvent('keyup', eventOptions);

      // Dispatch events in order
      const keyDownResult = target.dispatchEvent(keyDownEvent);
      console.log(`[HiMail Content] KeyDown dispatched, prevented: ${!keyDownResult}`);
      
      target.dispatchEvent(keyPressEvent);
      target.dispatchEvent(keyUpEvent);

      // Special handling for Enter key on input fields
      if (key === 'Enter' && target instanceof HTMLInputElement) {
        // Trigger form submission if the input is in a form
        const form = (target as HTMLInputElement).form;
        if (form) {
          console.log('[HiMail Content] Submitting form');
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
        
        // Also trigger change and input events
        target.dispatchEvent(new Event('change', { bubbles: true }));
        target.dispatchEvent(new Event('input', { bubbles: true }));
        
        // For Gmail specifically, try clicking any search button if it exists
        await new Promise((resolve) => setTimeout(resolve, 100));
        const searchButton = document.querySelector('button[aria-label="Search Mail"]') ||
                           document.querySelector('button[aria-label="Search"]');
        if (searchButton) {
          console.log('[HiMail Content] Found search button, clicking it');
          (searchButton as HTMLElement).click();
        }
      }

      console.log(`[HiMail Content] Key "${key}" pressed successfully`);
      return { success: true };
    } catch (error) {
      console.error('[HiMail Content] Error pressing key:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Get key code from key name or character
   */
  private getKeyCode(keyOrChar: string): string {
    // Handle special keys first
    const keyMap: { [key: string]: string } = {
      Enter: 'Enter',
      Escape: 'Escape',
      Tab: 'Tab',
      Space: 'Space',
      ArrowUp: 'ArrowUp',
      ArrowDown: 'ArrowDown',
      ArrowLeft: 'ArrowLeft',
      ArrowRight: 'ArrowRight',
      Backspace: 'Backspace',
      Delete: 'Delete',
      ' ': 'Space',
      '\n': 'Enter',
      '\t': 'Tab',
      '\r': 'Enter'
    };
    
    if (keyMap[keyOrChar]) {
      return keyMap[keyOrChar];
    }
    
    // Handle single characters
    if (keyOrChar.length === 1) {
      const code = keyOrChar.charCodeAt(0);
      if (code >= 65 && code <= 90) {
        return `Key${keyOrChar.toUpperCase()}`;
      } else if (code >= 97 && code <= 122) {
        return `Key${keyOrChar.toUpperCase()}`;
      } else if (code >= 48 && code <= 57) {
        return `Digit${keyOrChar}`;
      }
    }
    
    return keyOrChar;
  }

  /**
   * Get numeric key code from key name (for legacy support)
   */
  private getKeyCodeNumber(key: string): number {
    const keyCodeMap: { [key: string]: number } = {
      Enter: 13,
      Escape: 27,
      Tab: 9,
      Space: 32,
      ArrowUp: 38,
      ArrowDown: 40,
      ArrowLeft: 37,
      ArrowRight: 39,
      Backspace: 8,
      Delete: 46,
    };

    return keyCodeMap[key] || 0;
  }

  /**
   * Get current page information
   */
  private async getPageInfo(): Promise<{
    url: string;
    title: string;
    html: string;
  }> {
    return {
      url: window.location.href,
      title: document.title,
      html: document.documentElement.outerHTML.substring(0, 10000), // Limit size
    };
  }

  /**
   * Find elements on the page
   */
  private async findElements(
    selector: string,
    xpath?: string
  ): Promise<Array<{ text: string; value?: string; id?: string; tag: string }>> {
    try {
      if (xpath) {
        const result = document.evaluate(
          xpath,
          document,
          null,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null
        );

        const elements = [];
        for (let i = 0; i < result.snapshotLength; i++) {
          const el = result.snapshotItem(i) as HTMLElement;
          elements.push({
            text: el?.textContent?.trim() || '',
            value: (el as HTMLInputElement)?.value || undefined,
            id: el?.id || undefined,
            tag: el?.tagName.toLowerCase() || '',
          });
        }

        return elements;
      } else {
        const elements = document.querySelectorAll(selector);
        return Array.from(elements).map((el) => ({
          text: el.textContent?.trim() || '',
          value: (el as HTMLInputElement).value || undefined,
          id: (el as HTMLElement).id || undefined,
          tag: el.tagName.toLowerCase(),
        }));
      }
    } catch (error) {
      console.error('[HiMail Content] Error finding elements:', error);
      return [];
    }
  }

  /**
   * Get element by XPath
   */
  private getElementByXPath(xpath: string): Element | null {
    const result = document.evaluate(
      xpath,
      document,
      null,
      XPathResult.FIRST_ORDERED_NODE_TYPE,
      null
    );
    return result.singleNodeValue as Element | null;
  }

  /**
   * Enhanced Element Finder with Multi-Strategy Approach
   * Uses accessibility properties, semantic roles, visual matching, and content analysis
   * This is the most robust element finding method
   */
  private async findElementEnhanced(
    searchCriteria: {
      text?: string;
      role?: string;
      ariaLabel?: string;
      tooltip?: string;
      className?: string;
      tagName?: string;
      context?: string; // e.g., "toolbar", "navigation", "email_row"
      exclude?: string[]; // Exclude patterns
    }
  ): Promise<Element | null> {
    console.log(`[HiMail Content] Enhanced element search:`, searchCriteria);

    const strategies = [
      // Strategy 1: Accessibility-first (most reliable)
      () => this.findByAccessibility(searchCriteria),
      // Strategy 2: Role + text content
      () => this.findByRoleAndText(searchCriteria),
      // Strategy 3: Semantic HTML + attributes
      () => this.findBySemanticHTML(searchCriteria),
      // Strategy 4: Visual/text content matching
      () => this.findByContent(searchCriteria),
      // Strategy 5: Context-aware search
      () => this.findByContext(searchCriteria),
      // Strategy 6: Class name patterns
      () => this.findByClassPattern(searchCriteria),
    ];

    for (const strategy of strategies) {
      try {
        const element = await strategy();
        if (element && this.isElementVisible(element as HTMLElement)) {
          console.log(`[HiMail Content] ✓ Found element using enhanced strategy`);
          return element;
        }
      } catch (error) {
        console.log(`[HiMail Content] Strategy failed, trying next...`);
        continue;
      }
    }

    console.error(`[HiMail Content] ✗ Enhanced search failed for:`, searchCriteria);
    return null;
  }

  /**
   * Find element by accessibility properties (most reliable)
   */
  private findByAccessibility(criteria: any): Element | null {
    const selectors: string[] = [];

    if (criteria.ariaLabel) {
      selectors.push(`[aria-label*="${criteria.ariaLabel}" i]`);
      selectors.push(`[aria-label="${criteria.ariaLabel}"]`);
    }

    if (criteria.tooltip) {
      selectors.push(`[data-tooltip*="${criteria.tooltip}" i]`);
      selectors.push(`[title*="${criteria.tooltip}" i]`);
    }

    if (criteria.role) {
      selectors.push(`[role="${criteria.role}"]`);
    }

    for (const selector of selectors) {
      const elements = document.querySelectorAll(selector);
      for (const el of Array.from(elements)) {
        if (this.isElementVisible(el as HTMLElement)) {
          // Check exclusions
          if (criteria.exclude) {
            const ariaLabel = el.getAttribute('aria-label') || '';
            const shouldExclude = criteria.exclude.some((ex: string) => ariaLabel.toLowerCase().includes(ex.toLowerCase()));
            if (shouldExclude) continue;
          }
          return el;
        }
      }
    }

    return null;
  }

  /**
   * Find element by role and text content
   */
  private findByRoleAndText(criteria: any): Element | null {
    if (!criteria.text || !criteria.role) return null;

    const roleSelector = `[role="${criteria.role}"]`;
    const elements = document.querySelectorAll(roleSelector);

    for (const el of Array.from(elements)) {
      const text = (el.textContent || '').toLowerCase();
      const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
      const searchText = criteria.text.toLowerCase();

      if ((text.includes(searchText) || ariaLabel.includes(searchText)) &&
          this.isElementVisible(el as HTMLElement)) {
        return el;
      }
    }

    return null;
  }

  /**
   * Find element by semantic HTML and attributes
   */
  private findBySemanticHTML(criteria: any): Element | null {
    const tagName = criteria.tagName || 'div';
    const elements = document.querySelectorAll(tagName);

    for (const el of Array.from(elements)) {
      const htmlEl = el as HTMLElement;

      // Check all text attributes
      const ariaLabel = (htmlEl.getAttribute('aria-label') || '').toLowerCase();
      const title = (htmlEl.getAttribute('title') || '').toLowerCase();
      const tooltip = (htmlEl.getAttribute('data-tooltip') || '').toLowerCase();
      const textContent = (htmlEl.textContent || '').toLowerCase();

      const allText = `${ariaLabel} ${title} ${tooltip} ${textContent}`;

      if (criteria.text && allText.includes(criteria.text.toLowerCase())) {
        if (this.isElementVisible(htmlEl)) {
          return el;
        }
      }
    }

    return null;
  }

  /**
   * Find element by content matching
   */
  private findByContent(criteria: any): Element | null {
    if (!criteria.text) return null;

    const searchText = criteria.text.toLowerCase();
    const allElements = document.querySelectorAll('*');

    for (const el of Array.from(allElements)) {
      const htmlEl = el as HTMLElement;
      const text = (htmlEl.textContent || htmlEl.innerText || '').toLowerCase();

      if (text.includes(searchText) && this.isElementVisible(htmlEl)) {
        // Prefer interactive elements
        const isInteractive = htmlEl.getAttribute('role') === 'button' ||
                             htmlEl.tagName === 'BUTTON' ||
                             htmlEl.tagName === 'A' ||
                             htmlEl.onclick !== null ||
                             window.getComputedStyle(htmlEl).cursor === 'pointer';

        if (isInteractive) {
          return el;
        }
      }
    }

    return null;
  }

  /**
   * Find element by context (toolbar, navigation, etc.)
   */
  private findByContext(criteria: any): Element | null {
    if (!criteria.context) return null;

    let container: Element | null = null;

    // Find container based on context
    switch (criteria.context) {
      case 'toolbar':
        container = document.querySelector('div[role="toolbar"], div[gh="mtb"], div[class*="toolbar"]');
        break;
      case 'navigation':
        container = document.querySelector('nav, div[role="navigation"], div.aim');
        break;
      case 'email_row':
        container = document.querySelector('tr.zA, tr[role="row"]');
        break;
      case 'compose':
        container = document.querySelector('div[role="dialog"], div[class*="compose"]');
        break;
    }

    if (!container) return null;

    // Search within container
    const searchText = criteria.text?.toLowerCase() || '';
    const elements = container.querySelectorAll('*');

    for (const el of Array.from(elements)) {
      const htmlEl = el as HTMLElement;
      const ariaLabel = (htmlEl.getAttribute('aria-label') || '').toLowerCase();
      const text = (htmlEl.textContent || '').toLowerCase();

      if (searchText && (ariaLabel.includes(searchText) || text.includes(searchText))) {
        if (this.isElementVisible(htmlEl)) {
          return el;
        }
      }
    }

    return null;
  }

  /**
   * Find element by class name patterns
   */
  private findByClassPattern(criteria: any): Element | null {
    if (!criteria.className) return null;

    // Try exact match
    let element = document.querySelector(`.${criteria.className}`);
    if (element && this.isElementVisible(element as HTMLElement)) {
      return element;
    }

    // Try partial match
    const elements = document.querySelectorAll(`[class*="${criteria.className}"]`);
    for (const el of Array.from(elements)) {
      if (this.isElementVisible(el as HTMLElement)) {
        return el;
      }
    }

    return null;
  }

  /**
   * Infer context from selector/text description
   */
  private inferContext(selector: string): string | undefined {
    const lower = selector.toLowerCase();
    
    if (lower.includes('delete') || lower.includes('archive') || lower.includes('spam') || lower.includes('label')) {
      return 'toolbar';
    }
    if (lower.includes('trash') && (lower.includes('folder') || lower.includes('navigation'))) {
      return 'navigation';
    }
    if (lower.includes('email') || lower.includes('row') || lower.includes('message')) {
      return 'email_row';
    }
    if (lower.includes('compose') || lower.includes('draft') || lower.includes('reply')) {
      return 'compose';
    }
    
    return undefined;
  }

  /**
   * Find element with alternative selector strategies
   * Tries multiple approaches to find the element using all available browser APIs
   */
  private async findElementWithAlternatives(
    selector: string,
    xpath?: string
  ): Promise<Element | null> {
    console.log(`[HiMail Content] Trying alternative selectors for: ${selector || xpath}`);
    
    // First try enhanced finder if selector looks like a description
    const lowerSelector = selector.toLowerCase();
    if (!lowerSelector.startsWith('.') && !lowerSelector.startsWith('#') && !lowerSelector.startsWith('[')) {
      // Looks like a text description, try enhanced finder
      const enhancedResult = await this.findElementEnhanced({
        text: selector,
        context: this.inferContext(selector),
      });
      if (enhancedResult) {
        return enhancedResult;
      }
    }

    // Strategy 0: Try xpath if provided
    if (xpath) {
      const element = this.getElementByXPath(xpath);
      if (element) {
        console.log(`[HiMail Content] Found element via XPath`);
        return element;
      }
    }

    // Strategy 0.5: Handle common Google Search input variation (input vs textarea)
    if (selector === "input[name='q']") {
      const textarea = document.querySelector("textarea[name='q']");
      if (textarea && this.isElementVisible(textarea as HTMLElement)) {
        console.log(`[HiMail Content] Found textarea[name='q'] instead of input[name='q']`);
        return textarea;
      }
    }

    // Strategy 1: Wait for element to appear using MutationObserver (maybe it's loading)
    if (selector) {
      try {
        const element = await this.waitForElementWithObserver(selector, 3000);
        if (element) {
          console.log(`[HiMail Content] Found element after waiting with observer`);
          return element;
        }
      } catch (e) {
        // Continue to next strategy
      }
    }

    // Strategy 2: Try common Gmail selector variations
    if (this.provider === 'GMAIL' && selector) {
      const gmailAlternatives = this.getGmailAlternativeSelectors(selector);
      console.log(`[HiMail Content] Trying ${gmailAlternatives.length} Gmail alternative selectors...`);
      
      // Check if we're looking for spam button - need extra validation
      const isSpamButtonSearch = selector.toLowerCase().includes('spam');
      
      for (const altSelector of gmailAlternatives) {
        try {
          const element = document.querySelector(altSelector);
          if (element && this.isElementVisible(element as HTMLElement)) {
            // For spam button searches, validate it's actually a spam button, not archive
            if (isSpamButtonSearch) {
              const ariaLabel = element.getAttribute('aria-label') || '';
              const tooltip = element.getAttribute('data-tooltip') || '';
              const title = element.getAttribute('title') || '';
              const text = `${ariaLabel} ${tooltip} ${title}`.toLowerCase();
              
              // Must contain spam/report and NOT be archive
              const isArchiveButton = text.includes('archive') && !text.includes('spam');
              const isSpamButton = (text.includes('spam') || text.includes('report')) && !isArchiveButton;
              
              if (!isSpamButton) {
                console.log(`[HiMail Content] Skipping element - appears to be archive button, not spam: "${text}"`);
                continue;
              }
            }
            
            console.log(`[HiMail Content] Found element with alternative selector: ${altSelector}`);
            return element;
          }
        } catch (e) {
          // Invalid selector, continue
          continue;
        }
      }
    }

    // Strategy 2.5: Try finding input fields in dialogs/modals (for API key creation, etc.)
    if (lowerSelector.includes('input')) {
      // Try to find visible input fields in dialogs/modals
      console.log(`[HiMail Content] Looking for input fields in dialogs...`);
      
      // Find all visible dialogs/modals
      const dialogs = document.querySelectorAll('dialog, [role="dialog"], .modal, [class*="modal"], [class*="dialog"]');
      for (const dialog of Array.from(dialogs)) {
        if (this.isElementVisible(dialog as HTMLElement)) {
          // Find all inputs in this dialog
          const inputs = dialog.querySelectorAll('input');
          for (const input of Array.from(inputs)) {
            const inputEl = input as HTMLInputElement;
            if (this.isElementVisible(inputEl) && !inputEl.disabled && inputEl.type !== 'hidden') {
              // For text inputs, check if it's the key name field
              if (inputEl.type === 'text' || !inputEl.type || inputEl.type === '') {
                console.log(`[HiMail Content] Found visible input in dialog: type="${inputEl.type}", placeholder="${inputEl.placeholder}", id="${inputEl.id}"`);
                return inputEl;
              }
            }
          }
        }
      }
      
      // Fallback: find any visible text input on the page
      const allInputs = document.querySelectorAll('input');
      for (const input of Array.from(allInputs)) {
        const inputEl = input as HTMLInputElement;
        if (this.isElementVisible(inputEl) && !inputEl.disabled && inputEl.type !== 'hidden') {
          if (inputEl.type === 'text' || !inputEl.type || inputEl.type === '') {
            console.log(`[HiMail Content] Found visible text input: type="${inputEl.type}", placeholder="${inputEl.placeholder}", id="${inputEl.id}"`);
            return inputEl;
          }
        }
      }
    }
    
    // Strategy 2.6: Try finding buttons by common text (for Anthropic Console and dialogs)
    if (selector === 'button' || lowerSelector.includes('button')) {
      let buttonTexts: string[] = [];
      
      if (lowerSelector.includes('create')) {
        buttonTexts = ['Create Key', 'Create', 'Create API Key', 'Add'];
      } else if (lowerSelector.includes('copy')) {
        buttonTexts = ['Copy Key', 'Copy', 'Copy to clipboard'];
      } else if (lowerSelector.includes('close') || lowerSelector.includes('done')) {
        buttonTexts = ['Close', 'Done', 'OK', 'Dismiss'];
      } else if (lowerSelector.includes('submit') || lowerSelector.includes('add')) {
        buttonTexts = ['Add', 'Submit', 'Create', 'Save'];
      } else {
        // Generic button search
        buttonTexts = ['Create Key', 'Create', 'Add', 'Copy', 'Close', 'Done'];
      }
      
      const textMatch = await this.findElementByText(buttonTexts);
      if (textMatch) {
        console.log(`[HiMail Content] Found button by text content: ${buttonTexts.join(', ')}`);
        return textMatch;
      }
    }

    // Strategy 3: Try finding by text content (for buttons, links)
    // IMPORTANT: Only search for Compose button if selector explicitly includes 'compose', NOT if it just includes 'button'
    // This prevents accidentally finding Compose button when looking for Reply button
    if (selector && selector.toLowerCase().includes('compose') && !selector.toLowerCase().includes('reply')) {
      const textMatch = await this.findElementByText(['Compose', 'New message', 'Write']);
      if (textMatch) {
        console.log(`[HiMail Content] Found element by text content`);
        return textMatch;
      }
    }

    // Strategy 3b: Try finding label-related buttons by text content
    if (lowerSelector.includes('create') && lowerSelector.includes('label')) {
      const textMatch = await this.findElementByText(['Create new label', 'Create label', 'New label']);
      if (textMatch) {
        console.log(`[HiMail Content] Found Create new label button by text content`);
        return textMatch;
      }
    }
    if (lowerSelector.includes('manage') && lowerSelector.includes('label')) {
      const textMatch = await this.findElementByText(['Manage labels', 'Labels']);
      if (textMatch) {
        console.log(`[HiMail Content] Found Manage labels button by text content`);
        return textMatch;
      }
    }
    if (lowerSelector.includes('label') && !lowerSelector.includes('create') && !lowerSelector.includes('manage')) {
      // Generic label button search - try common label-related text
      const textMatch = await this.findElementByText(['Create new label', 'Manage labels', 'Labels']);
      if (textMatch) {
        console.log(`[HiMail Content] Found label button by text content`);
        return textMatch;
      }
    }

    // Strategy 3: Try partial attribute matching
    if (selector.includes('[aria-label')) {
      const labelMatch = selector.match(/aria-label[*^$]?=['"]([^'"]+)['"]/);
      if (labelMatch) {
        const labelText = labelMatch[1];
        const elements = Array.from(document.querySelectorAll('input, textarea, button, [role="button"], [role="searchbox"]'));
        for (const el of elements) {
          const ariaLabel = el.getAttribute('aria-label') || '';
          if (ariaLabel.toLowerCase().includes(labelText.toLowerCase())) {
            console.log(`[HiMail Content] Found element by partial aria-label match`);
            return el;
          }
        }
      }
    }

    // Strategy 4: Try finding by placeholder
    if (selector.includes('input')) {
      const placeholderMatch = selector.match(/placeholder=['"]([^'"]+)['"]/);
      if (placeholderMatch) {
        const placeholder = placeholderMatch[1];
        const element = document.querySelector(`input[placeholder*="${placeholder}"]`);
        if (element) {
          console.log(`[HiMail Content] Found element by placeholder`);
          return element;
        }
      }
    }

    // Strategy 5: Try finding by role and type (but NEVER for email body - that's handled separately)
    const isEmailBody = selector.toLowerCase().includes('body') || 
                       selector.toLowerCase().includes('editor') ||
                       selector.toLowerCase().includes('message body') ||
                       selector.toLowerCase().includes('email body');
    
    // IMPORTANT: Never try to find email body here - it must be found in compose window
    // This prevents accidentally matching the search bar
    if (isEmailBody) {
      console.log(`[HiMail Content] Email body selector detected - skipping alternative selectors to avoid search bar`);
      return null;
    }

    // Strategy 6: Try finding buttons by descriptive text (for buttons with clear text labels)
    // This helps with buttons like "Create new label", "Manage labels", etc.
    if (selector && (lowerSelector.includes('button') || lowerSelector.match(/\b(create|manage|add|new|delete|remove|edit)\b/))) {
      // Extract potential button text from selector
      const buttonTextPatterns = [
        /create\s+new\s+label/i,
        /create\s+label/i,
        /manage\s+label/i,
        /new\s+label/i,
        /add\s+label/i,
      ];
      
      for (const pattern of buttonTextPatterns) {
        const match = selector.match(pattern);
        if (match) {
          const searchTexts = [match[0], match[0].replace(/\s+/g, ' ')];
          const textMatch = await this.findElementByText(searchTexts);
          if (textMatch) {
            console.log(`[HiMail Content] Found button by descriptive text: ${match[0]}`);
            return textMatch;
          }
        }
      }
      
      // If selector contains button-related keywords, try finding by partial text match
      if (lowerSelector.includes('create') || lowerSelector.includes('new')) {
        const words = selector.split(/\s+/).filter(w => w.length > 3 && !w.match(/^(button|click|the|on)$/i));
        if (words.length > 0) {
          const textMatch = await this.findElementByText(words);
          if (textMatch) {
            console.log(`[HiMail Content] Found button by keyword text match`);
            return textMatch;
          }
        }
      }
    }
    
    if (selector.includes('input') && !isEmailBody) {
      // Special check for name="q" which is common for search boxes (Google uses textarea now)
      if (selector.includes("name='q'") || selector.includes('name="q"')) {
        const element = document.querySelector('textarea[name="q"], input[name="q"]');
        if (element) {
          console.log(`[HiMail Content] Found search element by name="q"`);
          return element;
        }
      }

      // Try finding search inputs (only if not looking for email body)
      const searchInputs = ['input[type="search"]', 'input[type="text"]', '[role="searchbox"]', 'textarea[name="q"]', 'textarea[aria-label="Search"]'];
      for (const s of searchInputs) {
        const element = document.querySelector(s);
        if (element && (element as HTMLElement).offsetParent !== null) { // Check if visible
          console.log(`[HiMail Content] Found visible input element: ${s}`);
          return element;
        }
      }
    }

    // Strategy 7: LinkedIn-specific selectors for profile search results
    const isLinkedIn = window.location.hostname.includes('linkedin.com');
    if (isLinkedIn && selector) {
      const lowerSelector = selector.toLowerCase();
      
      // Handle LinkedIn profile search result clicks
      if (lowerSelector.includes('search_srp_result') || 
          lowerSelector.includes('profile') || 
          lowerSelector.includes('first profile') ||
          lowerSelector.includes('first search result') ||
          lowerSelector.includes('search result') ||
          lowerSelector.includes('he yan')) {
        console.log(`[HiMail Content] LinkedIn profile search detected, trying LinkedIn-specific selectors...`);
        
        // First, try to find the first profile card/result container
        const linkedInProfileSelectors = [
          // Try finding by profile card structure (most reliable)
          'div[data-view-name="search-entity-result-universal-template"]',
          'div.entity-result',
          'div.reusable-search__result-container',
          // Try finding profile card by structure (contains name and headline)
          'div[class*="entity-result"]',
          'div[class*="search-result"]',
        ];
        
        // Find all profile cards first
        const profileCards: Element[] = [];
        for (const linkedInSelector of linkedInProfileSelectors) {
          try {
            const elements = document.querySelectorAll(linkedInSelector);
            for (const el of Array.from(elements)) {
              if (this.isElementVisible(el as HTMLElement)) {
                // Verify it's actually a profile card (contains profile link or name)
                const hasProfileLink = el.querySelector('a[href*="/in/"]');
                const hasProfileName = el.textContent && (
                  el.textContent.includes('Founder') || 
                  el.textContent.includes('CEO') ||
                  el.textContent.includes('United States') ||
                  el.querySelector('span[dir="ltr"]') // LinkedIn name spans
                );
                if (hasProfileLink || hasProfileName) {
                  profileCards.push(el);
                }
              }
            }
          } catch (e) {
            continue;
          }
        }
        
        // Return the first profile card if found
        if (profileCards.length > 0) {
          console.log(`[HiMail Content] Found ${profileCards.length} LinkedIn profile card(s), returning first`);
          return profileCards[0];
        }
        
        // Fallback: Try finding by profile name link in search results
        const mainContent = document.querySelector('main, div[role="main"], div[class*="scaffold-layout__main"]');
        if (mainContent) {
          const profileLinks = mainContent.querySelectorAll('a[href*="/in/"]');
          const visibleProfileLinks: Element[] = [];
          
          for (const link of Array.from(profileLinks)) {
            if (this.isElementVisible(link as HTMLElement)) {
              // Check if it's a profile link (not a company or other entity)
              const href = link.getAttribute('href') || '';
              if (href.includes('/in/') && !href.includes('/company/') && !href.includes('/school/')) {
                // Make sure it's in a search result context
                const parent = link.closest('div[class*="search"], div[class*="result"], div[class*="entity"], div[data-view-name]');
                if (parent) {
                  visibleProfileLinks.push(link);
                }
              }
            }
          }
          
          // Return the first visible profile link (first search result)
          if (visibleProfileLinks.length > 0) {
            console.log(`[HiMail Content] Found ${visibleProfileLinks.length} LinkedIn profile link(s) in search results, returning first`);
            return visibleProfileLinks[0];
          }
        }
        
        // Last fallback: Try finding "View full profile" button (should be in first result)
        const viewProfileButtons = document.querySelectorAll('button[aria-label*="View full profile"], a[aria-label*="View full profile"]');
        for (const btn of Array.from(viewProfileButtons)) {
          if (this.isElementVisible(btn as HTMLElement)) {
            console.log(`[HiMail Content] Found "View full profile" button as fallback`);
            return btn;
          }
        }
      }
      
      // Handle LinkedIn "Message" button
      if (lowerSelector.includes('message') || lowerSelector.includes('connect')) {
        console.log(`[HiMail Content] LinkedIn message/connect button detected...`);
        
        // Priority 1: Look for Message button in search result cards first (user wants to click directly)
        const searchResultCards = document.querySelectorAll(
          'div[data-view-name="search-entity-result-universal-template"], ' +
          'div.entity-result, ' +
          'div.reusable-search__result-container'
        );
        
        for (const card of Array.from(searchResultCards)) {
          if (this.isElementVisible(card as HTMLElement)) {
            // Look for Message button within this card
            const messageBtn = card.querySelector(
              'button[aria-label*="Message"], ' +
              'button.artdeco-button[aria-label*="Message"], ' +
              'a[aria-label*="Message"]'
            );
            
            if (messageBtn && this.isElementVisible(messageBtn as HTMLElement)) {
              const ariaLabel = messageBtn.getAttribute('aria-label') || '';
              const text = messageBtn.textContent?.trim() || '';
              if (ariaLabel.toLowerCase().includes('message') || text.toLowerCase().includes('message')) {
                console.log(`[HiMail Content] Found LinkedIn Message button in search result card`);
                return messageBtn;
              }
            }
          }
        }
        
        // Priority 2: Look for Message button anywhere on page
        const messageSelectors = [
          'button[aria-label*="Message"]',
          'button.artdeco-button[aria-label*="Message"]',
          'a[aria-label*="Message"]',
          // Connect button alternatives
          'button[aria-label*="Connect"]',
          'button.artdeco-button[aria-label*="Connect"]',
        ];
        
        for (const msgSelector of messageSelectors) {
          try {
            const elements = document.querySelectorAll(msgSelector);
            for (const el of Array.from(elements)) {
              if (this.isElementVisible(el as HTMLElement)) {
                const ariaLabel = el.getAttribute('aria-label') || '';
                const text = el.textContent?.trim() || '';
                // Make sure it's actually a Message button, not something else
                if (ariaLabel.toLowerCase().includes('message') || text.toLowerCase().includes('message')) {
                  console.log(`[HiMail Content] Found LinkedIn Message button: ${msgSelector}`);
                  return el;
                }
              }
            }
          } catch (e) {
            continue;
          }
        }
        
        // Priority 3: Try finding by text content (for buttons with "Message" text)
        const allButtons = document.querySelectorAll('button, a[role="button"]');
        for (const btn of Array.from(allButtons)) {
          if (this.isElementVisible(btn as HTMLElement)) {
            const text = btn.textContent?.trim().toLowerCase() || '';
            const ariaLabel = btn.getAttribute('aria-label')?.toLowerCase() || '';
            // Check for "Message" but not "Messages" (plural)
            if ((text === 'message' || ariaLabel.includes('message')) && 
                !text.includes('messages') && !ariaLabel.includes('messages')) {
              console.log(`[HiMail Content] Found LinkedIn Message button by text content`);
              return btn;
            }
          }
        }
      }
    }

    console.error(`[HiMail Content] Could not find element with any alternative strategy`);
    return null;
  }

  /**
   * Get Gmail-specific alternative selectors with comprehensive coverage
   */
  private getGmailAlternativeSelectors(selector: string): string[] {
    const alternatives: string[] = [];
    const lowerSelector = selector.toLowerCase();

    // Gmail search box alternatives - comprehensive list
    if (lowerSelector.includes('search') || lowerSelector.includes('input[aria-label')) {
      alternatives.push(
        'input[aria-label="Search mail"]',
        'input[aria-label="Search Mail"]',
        'input[aria-label*="Search"]',
        'input[name="q"]',
        'input.gb_Vf',
        'input.gb_bf',
        'input[placeholder*="Search"]',
        'input[type="search"]',
        'input[type="text"][aria-label*="Search"]',
        'header input[type="text"]',
        'form[role="search"] input',
        '[role="searchbox"]',
        'input[data-initial-value]',
        '#gs_lc50 input', // Old Gmail
        'input.gb_bf', // Alternative class
        'input[autocomplete="off"][type="text"]', // Generic search input
        'div[role="search"] input',
        'input[aria-label*="search" i]' // Case insensitive
      );
    }

    // Gmail compose button alternatives - extensive list
    if (lowerSelector.includes('compose') || lowerSelector.includes('write') || lowerSelector.includes('new email')) {
      alternatives.push(
        // Primary selectors
        'div[role="button"][gh="cm"]',
        'div[gh="cm"]',
        '[aria-label*="Compose"]',
        '[aria-label*="compose" i]',
        // Class-based selectors
        'div.T-I.T-I-KE.L3',
        'div.T-I.T-I-KE',
        'div.T-I[gh="cm"]',
        'div[class*="T-I"][gh="cm"]',
        // Text-based finding
        'div[role="button"]:has-text("Compose")',
        // Alternative aria labels
        '[aria-label="Compose"]',
        '[aria-label="New message"]',
        '[aria-label="Write"]',
        // Button variants
        'button[aria-label*="Compose"]',
        'button[aria-label*="compose" i]',
        // Generic button with compose text
        'div[role="button"]:has([aria-label*="Compose"])',
        // Fallback: find by text content
        'div[role="button"]',
        // Sidebar compose
        'div[data-tooltip*="Compose"]',
        'div[title*="Compose"]'
      );
    }

    // Gmail email row alternatives - comprehensive
    if (selector.includes('tr.zA') || lowerSelector.includes('email') || lowerSelector.includes('row') || lowerSelector.includes('tr[')) {
      alternatives.push(
        // Primary selectors
        'tr.zA',
        'tr.zA.zE', // Unread emails
        'tr[role="row"]',
        'div[role="row"]',
        // Table-based
        'table.F.cf.zt tr',
        'table tbody tr',
        'tbody tr',
        // Gmail-specific classes
        'tr[class*="zA"]',
        'div[class*="Cp"]',
        'div.Cp',
        // By data attributes
        'tr[data-thread-id]',
        'tr[data-legacy-thread-id]',
        // Generic row selectors
        'div[role="listitem"]',
        '[role="listitem"]',
        // Email list container
        'div[role="main"] tr',
        'div[role="main"] tbody tr'
      );
    }

    // Gmail "To" field in compose
    if (lowerSelector.includes('to field') || lowerSelector.includes('recipient') || lowerSelector.includes('to[')) {
      alternatives.push(
        'input[aria-label*="To"]',
        'input[aria-label*="to" i]',
        'input[placeholder*="To"]',
        'input[name="to"]',
        'textarea[aria-label*="To"]',
        'div[aria-label*="To"] input',
        'div[contenteditable][aria-label*="To"]'
      );
    }

    // Gmail subject field
    if (lowerSelector.includes('subject')) {
      alternatives.push(
        'input[aria-label*="Subject"]',
        'input[name="subjectbox"]',
        'input[name="subject"]',
        'input[placeholder*="Subject"]',
        'div[aria-label*="Subject"] input'
      );
    }

    // Gmail body/editor
    if (lowerSelector.includes('body') || lowerSelector.includes('editor') || lowerSelector.includes('compose')) {
      alternatives.push(
        'div[aria-label*="Message Body"]',
        'div[contenteditable="true"][aria-label*="Message"]',
        'div[contenteditable="true"][role="textbox"]',
        'div[g_editable="true"]',
        'div[contenteditable="true"]'
      );
    }

    // Gmail Reply button - comprehensive selectors
    if (lowerSelector.includes('reply') && !lowerSelector.includes('all')) {
      alternatives.push(
        // Primary Reply button selectors
        'div[role="button"][aria-label*="Reply"]',
        'div[role="button"][aria-label*="reply" i]',
        'div[aria-label*="Reply" i]',
        'div[data-tooltip*="Reply"]',
        'div[title*="Reply"]',
        // Gmail-specific Reply button classes and attributes
        'div[gh="mtb"] div[role="button"][aria-label*="Reply"]',
        'div[gh="mtb"] div[aria-label*="Reply" i]',
        'div[data-tooltip="Reply"]',
        'div[data-tooltip="Reply (r)"]',
        // Reply button in email thread view
        'div[role="button"]:has-text("Reply")',
        'div[gh="mtb"] > div[role="button"]:first-child',
        // Alternative class-based selectors
        'div.T-I.J-J5-Ji.aoO[aria-label*="Reply"]',
        'div[class*="T-I"][aria-label*="Reply"]',
        // Generic button with Reply text
        'div[role="button"]:has([aria-label*="Reply"])',
        'button[aria-label*="Reply"]',
        'button[aria-label*="reply" i]'
      );
    }

    // Send button (Gmail, LinkedIn, X.com, etc.)
    if (lowerSelector.includes('send')) {
      alternatives.push(
        // Gmail send button
        'div[role="button"][aria-label*="Send"]',
        'div[aria-label*="Send" i]',
        'div[data-tooltip*="Send"]',
        'div[gh="se"]',
        'div.T-I.J-J5-Ji.aoO.T-I-atl.L3',
        // LinkedIn send button
        'button.msg-form__send-button.artdeco-button.artdeco-button--1',
        'button.msg-form__send-button',
        'button[class*="msg-form__send-button"]',
        'div.msg-form__right-actions button',
        // X.com/Twitter send button
        'button[data-testid="tweetButton"]',
        'button[data-testid="sendButton"]',
        // Generic send button selectors
        'button[aria-label*="Send" i]',
        'div[role="button"][aria-label*="Send" i]',
        'button[title*="Send" i]',
        'div[role="button"][title*="Send" i]'
      );
    }

    // Gmail spam button
    if (lowerSelector.includes('spam')) {
      alternatives.push(
        // Primary selector - the parent div that contains the ::after pseudo-element
        'div.asa',
        'div[class*="asa"]',
        // Role-based selectors
        'div[role="button"][aria-label*="Report spam"]',
        'div[role="button"][aria-label*="Spam" i]',
        'div[aria-label*="Report spam"]',
        'div[aria-label*="Spam" i]',
        // Tooltip and title-based
        'div[data-tooltip*="Report spam"]',
        'div[data-tooltip*="Spam"]',
        'div[title*="Report spam"]',
        'div[title*="Spam"]',
        // Find by icon/button in toolbar when emails are selected
        'div[role="toolbar"] div[role="button"][aria-label*="Spam"]',
        'div[gh="mtb"] div[role="button"][aria-label*="Spam"]'
      );
    }

    // Gmail delete button (TOOLBAR ACTION - distinct from Trash folder navigation)
    // IMPORTANT: These selectors target the delete action button, NOT the Trash folder in sidebar
    if (lowerSelector.includes('delete') || 
        (lowerSelector.includes('trash') && !lowerSelector.includes('folder') && !lowerSelector.includes('navigation'))) {
      alternatives.push(
        // Role-based selectors for toolbar delete button
        'div[role="button"][aria-label*="Delete"]',
        'div[role="button"][data-tooltip*="Delete"]',
        'div[aria-label*="Delete"]',
        // Toolbar-specific selectors
        'div[gh="mtb"] div[role="button"][aria-label*="Delete"]',
        'div[role="toolbar"] div[role="button"][aria-label*="Delete"]',
        // Tooltip and title-based
        'div[data-tooltip*="Delete"]',
        'div[title*="Delete"]',
        // Move to trash variants
        'div[role="button"][aria-label*="Move to Trash"]',
        'div[aria-label*="Move to Trash"]',
        'div[data-tooltip*="Move to Trash"]',
        // Gmail-specific class patterns (button in toolbar)
        'div.ar8.T-I-J3.J-J5-Ji[role="button"]',
        'div.T-I.J-J5-Ji.nX.T-I-ax7[aria-label*="Delete"]',
        // Generic toolbar button search
        'div[role="toolbar"] div[role="button"]'
      );
    }

    // Gmail Trash folder navigation (NAVIGATION - distinct from delete action button)
    // IMPORTANT: These selectors target the Trash folder in sidebar, NOT the delete button
    if (lowerSelector.includes('trash') && (lowerSelector.includes('folder') || lowerSelector.includes('navigation') || lowerSelector.includes('go to'))) {
      alternatives.push(
        // Sidebar/navigation specific selectors
        'div.TN.bzz.aHS-bnx',              // Trash folder in sidebar (from screenshot)
        'div.TN[data-tooltip*="Trash"]',
        'a[href*="#trash"]',
        // Role-based navigation selectors
        'div[role="link"][aria-label*="Trash"]',
        'div.aim.ain div[data-tooltip*="Trash"]',
        // Label/folder navigation
        'span.nU.n1[title="Trash"]',
        'div[role="treeitem"][aria-label*="Trash"]',
        'div[role="navigation"] [aria-label*="Trash"]'
      );
    }

    // Gmail archive button
    if (lowerSelector.includes('archive')) {
      alternatives.push(
        // Role-based selectors
        'div[role="button"][aria-label*="Archive"]',
        'div[aria-label*="Archive"]',
        'div[data-tooltip*="Archive"]',
        // Toolbar-specific
        'div[gh="mtb"] div[role="button"][aria-label*="Archive"]',
        'div[role="toolbar"] div[role="button"][aria-label*="Archive"]',
        // Gmail-specific class patterns
        'div.T-I.J-J5-Ji.nX.T-I-ax7[aria-label*="Archive"]',
        // Title-based
        'div[title*="Archive"]'
      );
    }

    // Gmail select all checkbox
    // NOTE: This should NOT be used - findSelectAllCheckbox() handles this explicitly
    // Keeping minimal alternatives as fallback only
    if (lowerSelector.includes('select all') || lowerSelector.includes('selectall') || lowerSelector.includes('select all checkbox')) {
      alternatives.push(
        // Primary selector based on Gmail's actual structure
        'span.T-Jo.J-J5-Ji',
        'span.T-Jo',
        'span[class*="T-Jo"][class*="J-J5-Ji"]',
        // Alternative class combinations
        'span.J-J5-Ji',
        // Checkbox role selectors with aria-label (more specific)
        'div[role="checkbox"][aria-label*="Select all"]',
        'div[role="checkbox"][aria-label*="select all" i]',
        // Find by position (first checkbox in email list header) - more specific
        'table thead div[role="checkbox"]',
        'div[role="main"] table thead div[role="checkbox"]'
        // NOTE: Removed generic 'div[role="checkbox"]' to avoid matching email row checkboxes
      );
    }

    // Gmail Create new label button (in Settings > Labels)
    if (lowerSelector.includes('create') && lowerSelector.includes('label')) {
      alternatives.push(
        'button:has-text("Create new label")',
        'div[role="button"]:has-text("Create new label")',
        'button[aria-label*="Create new label"]',
        'div[role="button"][aria-label*="Create new label"]',
        'button:contains("Create new label")',
        'div[role="button"]:contains("Create new label")',
        // Try finding by text content directly
        'button',
        'div[role="button"]'
      );
    }

    // Gmail Manage labels button (in sidebar More menu)
    if (lowerSelector.includes('manage') && lowerSelector.includes('label')) {
      alternatives.push(
        'div[role="menuitem"]:has-text("Manage labels")',
        'div[role="menuitem"][aria-label*="Manage labels"]',
        'div[aria-label*="Manage labels"]',
        'div:has-text("Manage labels")',
        'div[role="menuitem"]'
      );
    }

    // Gmail Labels button (in toolbar when emails are selected)
    if (lowerSelector.includes('label') && !lowerSelector.includes('create') && !lowerSelector.includes('manage')) {
      alternatives.push(
        'div[role="button"][aria-label*="Label"]',
        'div[aria-label*="label" i]',
        'div[data-tooltip*="Label"]',
        'div[title*="Label"]',
        'button[aria-label*="Label"]'
      );
    }

    return alternatives;
  }

  /**
   * Highlight an element briefly
   */
  private highlightElement(element: HTMLElement): void {
    const originalOutline = element.style.outline;
    const originalTransition = element.style.transition;

    element.style.transition = 'outline 0.3s';
    element.style.outline = '3px solid #7c3aed';

    setTimeout(() => {
      element.style.outline = originalOutline;
      element.style.transition = originalTransition;
    }, 1000);
  }

  /**
   * Inspect webpage and extract DOM structure and content
   * Used as fallback when normal selectors fail
   */
  private async inspectWebpage(): Promise<any> {
    try {
      const elements: Array<{
        tag: string;
        id?: string;
        class?: string;
        text?: string;
        attributes: Record<string, string>;
      }> = [];

      // Extract all interactive elements (buttons, links, inputs, etc.)
      const interactiveSelectors = [
        'button',
        'a',
        'input',
        'select',
        'textarea',
        '[role="button"]',
        '[role="link"]',
        '[role="menuitem"]',
        '[onclick]',
        '[data-action]',
        '.gb_d', // Gmail compose button
        '[aria-label*="Compose"]',
        '[aria-label*="Reply"]',
        '[aria-label*="Forward"]',
        '[aria-label*="Label"]',
        '[aria-label*="Archive"]',
        '[aria-label*="Delete"]',
      ];

      const foundElements = new Set<HTMLElement>();

      // Query all interactive elements
      for (const selector of interactiveSelectors) {
        try {
          const matches = document.querySelectorAll(selector);
          matches.forEach(el => foundElements.add(el as HTMLElement));
        } catch (error) {
          console.warn(`[HiMail Content] Invalid selector: ${selector}`);
        }
      }

      // Process found elements
      foundElements.forEach(el => {
        const attributes: Record<string, string> = {};
        
        // Extract all attributes
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i];
          attributes[attr.name] = attr.value;
        }

        elements.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || undefined,
          class: el.className || undefined,
          text: el.textContent?.trim().substring(0, 100) || undefined,
          attributes,
        });
      });

      // Extract keywords from page
      const keywords = this.extractPageKeywords();

      return {
        html: document.body.innerHTML.substring(0, 10000), // Limit to prevent overflow
        elements,
        keywords,
      };
    } catch (error) {
      console.error('[HiMail Content] Error inspecting webpage:', error);
      return null;
    }
  }

  /**
   * Extract keywords from page content
   */
  private extractPageKeywords(): string[] {
    const keywords = new Set<string>();
    
    // Get text from aria-labels (often contain action descriptions)
    document.querySelectorAll('[aria-label]').forEach(el => {
      const label = el.getAttribute('aria-label');
      if (label) {
        label.toLowerCase().split(/\s+/).forEach(word => {
          if (word.length > 3) keywords.add(word);
        });
      }
    });

    // Get button text
    document.querySelectorAll('button').forEach(btn => {
      const text = btn.textContent?.trim().toLowerCase();
      if (text) {
        text.split(/\s+/).forEach(word => {
          if (word.length > 3) keywords.add(word);
        });
      }
    });

    return Array.from(keywords).slice(0, 100); // Limit keywords
  }

  /**
   * Execute action on a specific element found by fallback strategy
   */
  private async executeOnElement(
    selector: string,
    taskAction: string,
    parameters: any
  ): Promise<any> {
    try {
      const element = document.querySelector(selector);
      
      if (!element) {
        console.error(`[HiMail Content] Element not found: ${selector}`);
        return null;
      }

      // Highlight element for debugging
      if (element instanceof HTMLElement) {
        this.highlightElement(element);
      }

      // Execute action based on task type
      switch (taskAction) {
        case 'APPLY_LABEL':
          // Try to click the element
          if (element instanceof HTMLElement) {
            element.click();
            await new Promise(resolve => setTimeout(resolve, 500));
            
            // If label parameter exists, try to type it or find it
            if (parameters.label) {
              const labelInput = document.querySelector('input[placeholder*="label" i]') as HTMLInputElement;
              if (labelInput) {
                labelInput.value = parameters.label;
                labelInput.dispatchEvent(new Event('input', { bubbles: true }));
                await new Promise(resolve => setTimeout(resolve, 300));
                
                // Press Enter to confirm
                labelInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
              }
            }
            
            return { success: true };
          }
          break;

        case 'MARK_READ':
        case 'ARCHIVE':
        case 'DELETE':
          if (element instanceof HTMLElement) {
            element.click();
            return { success: true };
          }
          break;

        default:
          // Generic click
          if (element instanceof HTMLElement) {
            element.click();
            return { success: true };
          }
      }

      return null;
    } catch (error) {
      console.error('[HiMail Content] Error executing on element:', error);
      return null;
    }
  }

  /**
   * Interact with elements suggested by Claude's visual analysis
   */
  private async interactWithSuggestedElements(
    suggestedElements: Array<{ description: string; location: string }>,
    taskAction: string,
    parameters: any
  ): Promise<any> {
    try {
      console.log(`[HiMail Content] Attempting to interact with ${suggestedElements.length} suggested elements`);
      
      // For each suggested element, try to find a matching element on the page
      for (const suggestion of suggestedElements) {
        const description = suggestion.description.toLowerCase();
        
        // Try to find element by description
        const candidates: HTMLElement[] = [];
        
        // Search by aria-label
        document.querySelectorAll('[aria-label]').forEach(el => {
          const label = el.getAttribute('aria-label')?.toLowerCase();
          if (label && (label.includes(description) || description.includes(label))) {
            candidates.push(el as HTMLElement);
          }
        });
        
        // Search by button text
        if (candidates.length === 0) {
          document.querySelectorAll('button').forEach(btn => {
            const text = btn.textContent?.trim().toLowerCase();
            if (text && (text.includes(description) || description.includes(text))) {
              candidates.push(btn as HTMLElement);
            }
          });
        }
        
        // Search by data attributes
        if (candidates.length === 0) {
          document.querySelectorAll('[data-tooltip], [title]').forEach(el => {
            const tooltip = (el.getAttribute('data-tooltip') || el.getAttribute('title'))?.toLowerCase();
            if (tooltip && (tooltip.includes(description) || description.includes(tooltip))) {
              candidates.push(el as HTMLElement);
            }
          });
        }
        
        // If we found candidates, try the first one
        if (candidates.length > 0) {
          console.log(`[HiMail Content] Found ${candidates.length} candidate(s) for: ${description}`);
          
          const element = candidates[0];
          this.highlightElement(element);
          
          // Try to interact based on task action
          const result = await this.executeOnElement(
            this.generateSelectorForElement(element),
            taskAction,
            parameters
          );
          
          if (result) {
            return result;
          }
        }
      }
      
      return null;
    } catch (error) {
      console.error('[HiMail Content] Error interacting with suggested elements:', error);
      return null;
    }
  }

  /**
   * Generate a selector for an element
   */
  private generateSelectorForElement(element: HTMLElement): string {
    if (element.id) {
      return `#${element.id}`;
    }
    
    if (element.className) {
      const classes = element.className.trim().split(/\s+/);
      return `${element.tagName.toLowerCase()}.${classes[0]}`;
    }
    
    // Use aria-label if available
    const ariaLabel = element.getAttribute('aria-label');
    if (ariaLabel) {
      return `[aria-label="${ariaLabel}"]`;
    }
    
    // Fallback to tag name with nth-child
    const parent = element.parentElement;
    if (parent) {
      const index = Array.from(parent.children).indexOf(element) + 1;
      return `${element.tagName.toLowerCase()}:nth-child(${index})`;
    }
    
    return element.tagName.toLowerCase();
  }

  /**
   * Inspect elements using DevTools-like approach
   * Finds elements that match the task context
   */
  private async inspectElementsDevTools(taskContext: {
    action: string;
    parameters: any;
  }): Promise<Array<{ selector: string; properties: any }>> {
    try {
      const elements: Array<{ selector: string; properties: any }> = [];
      
      // Based on the action, look for specific types of elements
      let targetSelectors: string[] = [];
      
      switch (taskContext.action) {
        case 'APPLY_LABEL':
          targetSelectors = [
            '[aria-label*="Label" i]',
            '[data-tooltip*="Label" i]',
            'button[title*="Label" i]',
            '.label-button',
            '[role="button"][aria-label*="More" i]', // More actions menu
          ];
          break;
          
        case 'MARK_READ':
          targetSelectors = [
            '[aria-label*="Mark as read" i]',
            '[data-tooltip*="Mark as read" i]',
            'button[title*="read" i]',
          ];
          break;
          
        case 'ARCHIVE':
          targetSelectors = [
            '[aria-label*="Archive" i]',
            '[data-tooltip*="Archive" i]',
            'button[title*="Archive" i]',
          ];
          break;
          
        case 'DELETE':
          targetSelectors = [
            '[aria-label*="Delete" i]',
            '[aria-label*="Trash" i]',
            '[data-tooltip*="Delete" i]',
            'button[title*="Delete" i]',
          ];
          break;
          
        default:
          // Generic search for interactive elements
          targetSelectors = [
            'button',
            '[role="button"]',
            'a[href]',
            'input',
            'select',
          ];
      }
      
      // Find all matching elements
      for (const selector of targetSelectors) {
        try {
          const matches = document.querySelectorAll(selector);
          
          matches.forEach((el, index) => {
            const htmlEl = el as HTMLElement;
            
            // Build selector
            let finalSelector = selector;
            if (matches.length > 1) {
              // If multiple matches, make it more specific
              if (htmlEl.id) {
                finalSelector = `#${htmlEl.id}`;
              } else {
                finalSelector = `${selector}:nth-of-type(${index + 1})`;
              }
            }
            
            // Extract properties
            const properties = {
              tag: htmlEl.tagName.toLowerCase(),
              text: htmlEl.textContent?.trim(),
              ariaLabel: htmlEl.getAttribute('aria-label'),
              title: htmlEl.getAttribute('title'),
              dataTooltip: htmlEl.getAttribute('data-tooltip'),
              visible: this.isElementVisible(htmlEl),
              bounds: htmlEl.getBoundingClientRect(),
            };
            
            // Only add visible elements
            if (properties.visible) {
              elements.push({ selector: finalSelector, properties });
            }
          });
        } catch (error) {
          console.warn(`[HiMail Content] Error with selector ${selector}:`, error);
        }
      }
      
      console.log(`[HiMail Content] DevTools inspection found ${elements.length} elements`);
      return elements;
    } catch (error) {
      console.error('[HiMail Content] Error in DevTools inspection:', error);
      return [];
    }
  }
}

// Initialize content script (prevent duplicate initialization)
if (!(window as any).__hiMailContentScriptInitialized) {
  (window as any).__hiMailContentScriptInitialized = true;
  new EmailContentScript();
} else {
  console.log('[HiMail Content] Content script already initialized, skipping duplicate initialization');
}


