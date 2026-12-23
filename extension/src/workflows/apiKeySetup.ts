/**
 * API Key Setup Workflow
 * Deterministic workflow to help users get an Anthropic API key
 * This workflow does NOT use AI agents - it's a fixed sequence of browser actions
 */

import { AutomationAgent } from '../agents/automationAgent';

export interface ApiKeyWorkflowStep {
  step: number;
  description: string;
  status: 'pending' | 'in_progress' | 'completed' | 'waiting' | 'error';
  action?: string;
}

export interface ApiKeyWorkflowState {
  currentStep: number;
  steps: ApiKeyWorkflowStep[];
  isComplete: boolean;
  error?: string;
  canManuallyConfirm?: boolean;
}

export type WorkflowProgressCallback = (state: ApiKeyWorkflowState) => void;

/**
 * API Key Setup Workflow Manager
 */
export class ApiKeySetupWorkflow {
  private automationAgent: AutomationAgent;
  private state: ApiKeyWorkflowState;
  private onProgress?: WorkflowProgressCallback;
  private isAborted: boolean = false;
  private pollingInterval?: ReturnType<typeof setInterval>;
  private manualLoginConfirmed: boolean = false;

  constructor(automationAgent: AutomationAgent) {
    this.automationAgent = automationAgent;
    this.state = {
      currentStep: 0,
      isComplete: false,
      steps: [
        {
          step: 1,
          description: 'Navigate to Anthropic Console',
          status: 'pending',
          action: 'Opening console.anthropic.com...',
        },
        {
          step: 2,
          description: 'Wait for login',
          status: 'pending',
          action: 'Waiting for you to log in...',
        },
        {
          step: 3,
          description: 'Navigate to API Keys',
          status: 'pending',
          action: 'Going to API Keys page...',
        },
        {
          step: 4,
          description: 'Click "Create Key" button',
          status: 'pending',
          action: 'Clicking Create Key button...',
        },
        {
          step: 5,
          description: 'Name and create your key',
          status: 'pending',
          action: 'Filling in key name...',
        },
        {
          step: 6,
          description: 'Copy the generated API key',
          status: 'pending',
          action: 'Copying API key to clipboard...',
        },
        {
          step: 7,
          description: 'Close the API key dialog',
          status: 'pending',
          action: 'Closing dialog...',
        },
      ],
    };
  }

  /**
   * Start the workflow
   */
  async start(onProgress?: WorkflowProgressCallback): Promise<void> {
    this.onProgress = onProgress;
    this.isAborted = false;

    try {
      // Step 1: Navigate to Anthropic Console (now redirects to platform.claude.com)
      await this.executeStep(0, async () => {
        const result = await this.automationAgent.navigate('https://console.anthropic.com/settings/keys');
        if (!result.success) {
          throw new Error(result.error || 'Failed to navigate to Anthropic Console');
        }
        // Give extra time for redirect from console.anthropic.com to platform.claude.com
        await this.wait(2000);
      });

      // Step 2: Wait for user to log in (poll until dashboard is visible)
      await this.executeStep(1, async () => {
        await this.waitForUserLogin();
      });

      // Step 3: Ensure we're on the API Keys page
      await this.executeStep(2, async () => {
        // We already navigated to /settings/keys, but user might have been redirected
        // Check if we're on the right page, if not, navigate again
        const pageInfo = await this.automationAgent.getPageInfo();
        const url = pageInfo?.url?.toLowerCase() || '';
        
        // Check if we're on the keys page (either domain)
        const isOnKeysPage = (url.includes('console.anthropic.com') || 
                              url.includes('platform.claude.com')) && 
                             url.includes('settings') && 
                             url.includes('keys');
        
        if (!isOnKeysPage) {
          console.log('[ApiKeySetup] Not on keys page, navigating...');
          // Navigate to keys page
          const result = await this.automationAgent.navigate('https://console.anthropic.com/settings/keys');
          if (!result.success) {
            throw new Error('Failed to navigate to API Keys page');
          }
          await this.wait(3000); // Wait for page to load and potential redirect
        } else {
          console.log('[ApiKeySetup] Already on API Keys page');
          await this.wait(1000); // Just ensure page is ready
        }
      });

      // Step 4: Click "Create Key" button
      // Note: This step is best-effort - if it fails, user can click manually
      await this.executeStep(3, async () => {
        try {
          await this.clickCreateKey();
        } catch (error) {
          // Log error but don't fail - user can complete manually
          console.warn('[ApiKeySetup] Could not auto-click Create Key, continuing anyway:', error);
        }
      });

      // Step 5: Help user name the key and create it
      // Note: This step is best-effort - if it fails, user can complete manually
      await this.executeStep(4, async () => {
        try {
          await this.nameAndCreateKey();
        } catch (error) {
          // Log error but don't fail - user can complete manually
          console.warn('[ApiKeySetup] Could not auto-fill/submit form, continuing anyway:', error);
        }
      });

      // Step 6: Copy the API key to clipboard
      await this.executeStep(5, async () => {
        try {
          await this.copyApiKey();
        } catch (error) {
          console.warn('[ApiKeySetup] Could not auto-copy API key, user can copy manually:', error);
        }
      });

      // Step 7: Close the API key dialog
      await this.executeStep(6, async () => {
        try {
          await this.closeApiKeyDialog();
        } catch (error) {
          console.warn('[ApiKeySetup] Could not auto-close dialog:', error);
        }
      });

      this.state.isComplete = true;
      this.notifyProgress();
    } catch (error) {
      this.state.error = error instanceof Error ? error.message : String(error);
      if (this.state.currentStep < this.state.steps.length) {
        this.updateStepStatus(this.state.currentStep, 'error');
      }
      this.notifyProgress();
      throw error;
    }
  }

  /**
   * Abort the workflow
   */
  abort(): void {
    this.isAborted = true;
    this.manualLoginConfirmed = false;
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = undefined;
    }
  }

  /**
   * Manually confirm login (called from UI)
   */
  confirmLogin(): void {
    console.log('[ApiKeySetup] User manually confirmed login');
    this.manualLoginConfirmed = true;
  }

  /**
   * Get current workflow state
   */
  getState(): ApiKeyWorkflowState {
    return { ...this.state };
  }

  /**
   * Execute a workflow step
   */
  private async executeStep(stepIndex: number, action: () => Promise<void>): Promise<void> {
    if (this.isAborted) {
      throw new Error('Workflow aborted');
    }

    this.state.currentStep = stepIndex;
    this.updateStepStatus(stepIndex, 'in_progress');
    this.notifyProgress();

    try {
      await action();
      this.updateStepStatus(stepIndex, 'completed');
      this.notifyProgress();
    } catch (error) {
      this.updateStepStatus(stepIndex, 'error');
      throw error;
    }
  }

  /**
   * Wait for user to log in by polling the page
   */
  private async waitForUserLogin(): Promise<void> {
    const MAX_WAIT_TIME = 5 * 60 * 1000; // 5 minutes
    const POLL_INTERVAL = 3000; // 3 seconds (increased for better reliability)
    const MANUAL_CONFIRM_WAIT = 15000; // Show manual confirm option after 15 seconds
    const startTime = Date.now();

    // Update step to waiting status to show user we're waiting for them
    this.updateStepStatus(1, 'waiting');
    this.state.canManuallyConfirm = false;
    this.notifyProgress();

    return new Promise((resolve, reject) => {
      const checkLogin = async () => {
        if (this.isAborted) {
          if (this.pollingInterval) {
            clearInterval(this.pollingInterval);
            this.pollingInterval = undefined;
          }
          reject(new Error('Workflow aborted'));
          return;
        }

        const elapsed = Date.now() - startTime;

        // Check if user manually confirmed login
        if (this.manualLoginConfirmed) {
          console.log('[ApiKeySetup] User manually confirmed login');
          if (this.pollingInterval) {
            clearInterval(this.pollingInterval);
            this.pollingInterval = undefined;
          }
          resolve();
          return;
        }

        // Check if we've exceeded max wait time
        if (elapsed > MAX_WAIT_TIME) {
          if (this.pollingInterval) {
            clearInterval(this.pollingInterval);
            this.pollingInterval = undefined;
          }
          reject(new Error('Login timeout (5 minutes) - please restart the workflow'));
          return;
        }

        // Enable manual confirmation after waiting a bit
        if (elapsed > MANUAL_CONFIRM_WAIT && !this.state.canManuallyConfirm) {
          this.state.canManuallyConfirm = true;
          this.notifyProgress();
          console.log('[ApiKeySetup] Manual confirmation now available');
        }

        try {
          // Check if we're logged in by looking for dashboard elements
          const isLoggedIn = await this.checkIfLoggedIn();

          if (isLoggedIn) {
            console.log('[ApiKeySetup] User logged in successfully (auto-detected)');
            if (this.pollingInterval) {
              clearInterval(this.pollingInterval);
              this.pollingInterval = undefined;
            }
            resolve();
          } else {
            // Still waiting - log with current URL for debugging
            if (elapsed % 10000 < POLL_INTERVAL) { // Log every ~10 seconds
              const pageInfo = await this.automationAgent.getPageInfo();
              console.log(`[ApiKeySetup] Still waiting for login... (${Math.floor(elapsed / 1000)}s elapsed)`);
              console.log(`[ApiKeySetup] Current URL: ${pageInfo?.url || 'unknown'}`);
            }
          }
        } catch (error) {
          console.error('[ApiKeySetup] Error checking login status:', error);
        }
      };

      // Start polling
      this.pollingInterval = setInterval(checkLogin, POLL_INTERVAL) as unknown as number;
      checkLogin(); // Check immediately
    });
  }

  /**
   * Check if user is logged in to Anthropic Console
   */
  private async checkIfLoggedIn(): Promise<boolean> {
    try {
      // Check page URL first - most reliable indicator
      const pageInfo = await this.automationAgent.getPageInfo();
      if (!pageInfo?.url) return false;
      
      const url = pageInfo.url.toLowerCase();
      
      // If we're on auth/login page, not logged in
      if (url.includes('/login') || 
          url.includes('/auth/login') || 
          url.includes('/signin') ||
          url.includes('clerk.anthropic.com') ||
          url.includes('/sign-in')) {
        console.log('[ApiKeySetup] Still on login/auth page');
        return false;
      }
      
      // Check for both console.anthropic.com and platform.claude.com domains
      const isAnthropicDomain = url.includes('console.anthropic.com') || 
                                url.includes('platform.claude.com') ||
                                url.includes('claude.ai');
      
      if (!isAnthropicDomain) {
        console.log('[ApiKeySetup] Not on Anthropic/Claude domain yet');
        return false;
      }
      
      // If we're on the settings/keys page on either domain, we're logged in
      if ((url.includes('console.anthropic.com/settings') || 
           url.includes('platform.claude.com/settings')) &&
          url.includes('keys')) {
        console.log('[ApiKeySetup] On settings/keys page - logged in');
        // Wait a bit more to ensure page is fully loaded
        await this.wait(1500);
        return true;
      }
      
      // If we're on settings page (without /keys yet)
      if (url.includes('/settings') && !url.includes('auth')) {
        console.log('[ApiKeySetup] On settings page - logged in');
        await this.wait(1000);
        return true;
      }
      
      // Check for dashboard/authenticated page indicators
      if (isAnthropicDomain && !url.includes('auth')) {
        console.log('[ApiKeySetup] On authenticated domain - checking for dashboard elements');
        
        // Look for common authenticated page elements
        const elements = await this.automationAgent.findElements('button', undefined);
        
        // Look for navigation elements that indicate logged-in state
        const navElements = await this.automationAgent.findElements('nav', undefined);
        
        // If we find multiple interactive elements, likely logged in
        if (elements.length > 3 || navElements.length > 0) {
          console.log('[ApiKeySetup] Found dashboard elements - logged in');
          await this.wait(1000);
          return true;
        }
      }

      console.log('[ApiKeySetup] Login status unclear, waiting...');
      return false;
    } catch (error) {
      console.error('[ApiKeySetup] Error checking login status:', error);
      return false;
    }
  }

  /**
   * Click the "Create Key" button
   */
  private async clickCreateKey(): Promise<void> {
    // First, wait for page to be ready
    await this.wait(2000);

    // Try to find and click the Create Key button with text matching
    // Look for buttons that contain "Create" text
    const buttons = await this.automationAgent.findElements('button', undefined);
    console.log(`[ApiKeySetup] Found ${buttons.length} buttons on page`);
    
    // Try to find a button with "Create" or "Add" in the text
    let createButton = buttons.find(btn => {
      const btnText = btn.text?.toLowerCase() || '';
      return btnText.includes('create') || btnText.includes('add');
    });
    
    if (!createButton) {
      console.warn('[ApiKeySetup] Could not find Create Key button by text. User will need to click manually.');
      // Wait longer for user to manually click
      await this.wait(5000);
      return;
    }

    console.log(`[ApiKeySetup] Found button with text: "${createButton.text}"`);

    // Try clicking with more specific selectors first
    const strategies = [
      // XPath is most reliable for text matching
      {
        xpath: '//button[contains(text(), "Create") or contains(., "Create Key") or contains(text(), "Add")]',
        description: 'Button with Create or Add text (XPath)'
      },
      // Try aria-label
      {
        selector: 'button[aria-label*="Create"]',
        description: 'Create button by aria-label'
      },
      // Try all buttons and filter by text in content script
      {
        selector: 'button',
        description: 'All buttons (will find by text)'
      },
    ];

    let clicked = false;
    for (const strategy of strategies) {
      const result = await this.automationAgent.executeAction({
        type: 'click',
        selector: strategy.selector,
        xpath: strategy.xpath,
        description: `Click Create Key button (${strategy.description})`,
      });

      if (result.success) {
        clicked = true;
        console.log(`[ApiKeySetup] Clicked button using strategy: ${strategy.description}`);
        break;
      }
    }

    if (!clicked) {
      console.warn('[ApiKeySetup] Could not auto-click Create Key button. Waiting for user to click manually...');
      // Wait longer for user to manually click
      await this.wait(5000);
      return;
    }

    // Wait for dialog to appear
    await this.wait(2000);
    
    // Verify modal/dialog opened by checking for input fields
    const inputs = await this.automationAgent.findElements('input', undefined);
    if (inputs.length === 0) {
      console.warn('[ApiKeySetup] No input fields found after clicking - modal may not have opened. Waiting longer...');
      await this.wait(3000);
    }
  }

  /**
   * Help user name the key and click Create
   */
  private async nameAndCreateKey(): Promise<void> {
    // Wait for the dialog to be ready
    await this.wait(1500);

    // First check if there are any input fields (to verify modal is open)
    const inputs = await this.automationAgent.findElements('input', undefined);
    console.log(`[ApiKeySetup] Found ${inputs.length} input fields`);
    
    if (inputs.length === 0) {
      console.warn('[ApiKeySetup] No input fields found - modal may not be open. User will need to complete manually.');
      // Wait for user to manually complete
      await this.wait(5000);
      return;
    }

    // Try to find and fill the input field
    const keyName = 'AgMail-Key';
    const inputStrategies = [
      { selector: 'input[type="text"]', description: 'text input' },
      { selector: 'input', description: 'any input field' },
      { selector: 'input[placeholder*="name"]', description: 'input with name placeholder' },
      { selector: 'input[placeholder*="Name"]', description: 'input with Name placeholder' },
    ];

    let typedSuccessfully = false;
    for (const strategy of inputStrategies) {
      const typeResult = await this.automationAgent.executeAction({
        type: 'type',
        selector: strategy.selector,
        text: keyName,
        description: `Type key name (${strategy.description})`,
      });

      if (typeResult.success) {
        typedSuccessfully = true;
        console.log(`[ApiKeySetup] Successfully typed key name using strategy: ${strategy.description}`);
        break;
      }
    }

    if (!typedSuccessfully) {
      console.warn('[ApiKeySetup] Could not auto-fill key name, user will need to type it');
      // Don't try clicking Create if we couldn't even type the name
      await this.wait(5000);
      return;
    }

    await this.wait(800);

    // Try to click the Create/Add/Submit button in the dialog
    // Look for buttons with "Create", "Add", or similar text in the modal
    const buttons = await this.automationAgent.findElements('button', undefined);
    const createButton = buttons.find(btn => {
      const btnText = btn.text?.toLowerCase() || '';
      return btnText.includes('create') || btnText.includes('add') || btnText.includes('submit');
    });
    
    if (!createButton) {
      console.warn('[ApiKeySetup] Could not find Create/Add button in modal, user will need to click manually');
      await this.wait(5000);
      return;
    }

    console.log(`[ApiKeySetup] Found button in modal with text: "${createButton.text}"`);

    const buttonStrategies = [
      { selector: 'button[type="submit"]', description: 'submit button' },
      { selector: 'button:not([type="button"])', description: 'non-button-type button' },
      { xpath: '//button[contains(text(), "Add") or contains(text(), "Create")]', description: 'button with Add or Create text' },
    ];

    let clickedSuccessfully = false;
    for (const strategy of buttonStrategies) {
      const createResult = await this.automationAgent.executeAction({
        type: 'click',
        selector: strategy.selector,
        description: `Click Create button (${strategy.description})`,
      });

      if (createResult.success) {
        clickedSuccessfully = true;
        console.log(`[ApiKeySetup] Successfully clicked Create button using strategy: ${strategy.description}`);
        break;
      }
    }

    if (!clickedSuccessfully) {
      console.warn('[ApiKeySetup] Could not auto-click Create button, user will need to click manually');
    }

    // Wait for key to be generated
    await this.wait(2500);
  }

  /**
   * Update the status of a step
   */
  private updateStepStatus(
    stepIndex: number,
    status: ApiKeyWorkflowStep['status']
  ): void {
    if (stepIndex >= 0 && stepIndex < this.state.steps.length) {
      this.state.steps[stepIndex].status = status;
    }
  }

  /**
   * Notify progress callback
   */
  private notifyProgress(): void {
    if (this.onProgress) {
      this.onProgress(this.getState());
    }
  }

  /**
   * Copy the generated API key to clipboard
   */
  private async copyApiKey(): Promise<void> {
    // Wait for the API key dialog to appear
    await this.wait(2000);

    console.log('[ApiKeySetup] Looking for API key and Copy button...');

    // Try to find and click the "Copy Key" button
    const buttons = await this.automationAgent.findElements('button', undefined);
    const copyButton = buttons.find(btn => {
      const btnText = btn.text?.toLowerCase() || '';
      return btnText.includes('copy');
    });

    if (copyButton) {
      console.log(`[ApiKeySetup] Found Copy button with text: "${copyButton.text}"`);
      
      // Try to click the Copy button
      const copyStrategies = [
        { xpath: '//button[contains(text(), "Copy") or contains(., "Copy Key")]', description: 'Copy button by XPath' },
        { selector: 'button[aria-label*="Copy"]', description: 'Copy button by aria-label' },
        { selector: 'button', description: 'Any button (will find by text)' },
      ];

      let copied = false;
      for (const strategy of copyStrategies) {
        const result = await this.automationAgent.executeAction({
          type: 'click',
          selector: strategy.selector,
          xpath: strategy.xpath,
          description: `Click Copy button (${strategy.description})`,
        });

        if (result.success) {
          copied = true;
          console.log(`[ApiKeySetup] Clicked Copy button using strategy: ${strategy.description}`);
          break;
        }
      }

      if (!copied) {
        console.warn('[ApiKeySetup] Could not click Copy button automatically');
      }
    } else {
      console.warn('[ApiKeySetup] Copy button not found, trying to copy API key directly from page');
      
      // Try to find the API key text and copy it programmatically
      // The API key is typically shown in a code block or pre element
      const pageInfo = await this.automationAgent.getPageInfo();
      if (pageInfo) {
        // Look for API key pattern (starts with sk-)
        const apiKeyMatch = pageInfo.html?.match(/sk-[a-zA-Z0-9_-]{40,}/);
        if (apiKeyMatch) {
          const apiKey = apiKeyMatch[0];
          console.log(`[ApiKeySetup] Found API key in page: ${apiKey.substring(0, 10)}...`);
          
          // Copy to clipboard using executeAction
          // Note: This will need to be handled by the content script
          try {
            await navigator.clipboard?.writeText(apiKey);
            console.log('[ApiKeySetup] API key copied to clipboard');
          } catch (error) {
            console.warn('[ApiKeySetup] Could not copy to clipboard:', error);
          }
        }
      }
    }

    await this.wait(1000);
  }

  /**
   * Close the API key dialog
   */
  private async closeApiKeyDialog(): Promise<void> {
    await this.wait(1000);

    console.log('[ApiKeySetup] Looking for Close button...');

    // Try to find and click the "Close" button
    const buttons = await this.automationAgent.findElements('button', undefined);
    const closeButton = buttons.find(btn => {
      const btnText = btn.text?.toLowerCase() || '';
      return btnText.includes('close') || btnText.includes('done') || btnText.includes('ok');
    });

    if (closeButton) {
      console.log(`[ApiKeySetup] Found Close button with text: "${closeButton.text}"`);
      
      const closeStrategies = [
        { xpath: '//button[contains(text(), "Close") or contains(text(), "Done") or contains(text(), "OK")]', description: 'Close button by XPath' },
        { selector: 'button[aria-label*="Close"]', description: 'Close button by aria-label' },
        { selector: 'button', description: 'Any button (will find by text)' },
      ];

      let closed = false;
      for (const strategy of closeStrategies) {
        const result = await this.automationAgent.executeAction({
          type: 'click',
          selector: strategy.selector,
          xpath: strategy.xpath,
          description: `Click Close button (${strategy.description})`,
        });

        if (result.success) {
          closed = true;
          console.log(`[ApiKeySetup] Clicked Close button using strategy: ${strategy.description}`);
          break;
        }
      }

      if (!closed) {
        console.warn('[ApiKeySetup] Could not click Close button automatically');
      }
    } else {
      console.log('[ApiKeySetup] Close button not found, dialog may auto-close or user can close manually');
    }

    await this.wait(1000);
  }

  /**
   * Wait for a duration
   */
  private async wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
