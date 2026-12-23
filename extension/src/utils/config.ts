export const CONFIG = {
  // API Keys (from environment variables)
  ANTHROPIC_API_KEY: import.meta.env.VITE_ANTHROPIC_API_KEY || '',
  BROWSER_USE_API_KEY: import.meta.env.VITE_BROWSER_USE_API_KEY || '',

  // API Base URL Configuration
  ANTHROPIC_BASE_URL: import.meta.env.VITE_ANTHROPIC_BASE_URL || 'https://api.anthropic.com',

  // Claude Model Configuration
  CLAUDE_MODEL: 'claude-sonnet-4-5-20250929',

  // Available Claude Models
  AVAILABLE_MODELS: [
    { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5', description: 'Fast and efficient' },
    { id: 'claude-sonnet-4-5-20250929', name: 'Claude Sonnet 4.5', description: 'Balanced performance' },
    { id: 'claude-opus-4-5-20251101', name: 'Claude Opus 4.5', description: 'Most capable' },
  ] as const,
  
  // Email Processing
  MAX_EMAILS_PER_SCAN: parseInt(import.meta.env.VITE_MAX_EMAILS_PER_SCAN || '50', 10),
  SCAN_INTERVAL_MINUTES: parseInt(import.meta.env.VITE_SCAN_INTERVAL_MINUTES || '30', 10),

  // Execution Speed Configuration
  // Speed multiplier: 1 = normal, 2 = 2x faster, 3 = 3x faster, 4 = 4x faster
  EXECUTION_SPEED: {
    DEFAULT_MULTIPLIER: 1 as SpeedMultiplier,
    AVAILABLE_SPEEDS: [1, 2, 3, 4] as const,
    
    // Base timing values (in milliseconds) - will be divided by speed multiplier
    BASE_TIMINGS: {
      // Action execution delays
      ACTION_DELAY: 300,           // Delay between sequential actions
      STEP_DELAY: 600,             // Delay between workflow steps
      RETRY_DELAY: 1500,           // Delay before retrying a failed action
      
      // Page load waiting
      PAGE_LOAD_WAIT: 800,         // Wait after page reports "complete"
      PAGE_LOAD_CHECK_INTERVAL: 100, // Interval for checking page load status
      
      // Gmail/Email specific
      EMAIL_OPEN_WAIT: 2000,       // Wait after clicking to open email
      EMAIL_BETWEEN_DELAY: 600,   // Delay between processing emails
      INBOX_RETURN_WAIT: 1000,    // Wait after returning to inbox
      SCROLL_WAIT: 400,           // Wait after scrolling to element
      
      // Navigation
      NAVIGATION_WAIT: 2000,      // Wait after navigation
      TAB_RELOAD_WAIT: 1200,      // Wait after tab reload
      CONTENT_INJECT_WAIT: 800,   // Wait after injecting content script
      
      // Verification
      VERIFICATION_WAIT: 300,     // Wait before verifying action result
      ELEMENT_APPEAR_WAIT: 500,   // Wait for element to appear after action
      SEARCH_RESULTS_WAIT: 2000,  // Wait for search results to load
      
      // Label/UI operations
      LABEL_APPLY_DELAY: 500,     // Delay between applying labels
      MENU_WAIT: 1000,            // Wait for menu to appear/expand
      DIALOG_WAIT: 1500,          // Wait for dialog to appear
      
      // Minimum delays (won't go below these even at max speed)
      MIN_ACTION_DELAY: 50,       // Minimum delay between actions
      MIN_PAGE_WAIT: 200,         // Minimum page load wait
      MIN_ELEMENT_WAIT: 300,      // Minimum wait for elements to appear (NEW - critical for 4x speed)
      MIN_CHECKBOX_WAIT: 200,     // Minimum wait after checkbox click (NEW - for verification)
    },
  },
  
  // Categorization Thresholds
  SPAM_CONFIDENCE_THRESHOLD: 0.8,
  CATEGORY_CONFIDENCE_THRESHOLD: 0.7,
  KEYWORD_CONFIDENCE_THRESHOLD: 0.75, // If keyword confidence >= this, skip AI
  USE_HYBRID_CATEGORIZATION: true, // Enable fast keyword pre-filtering
  
  // Daily Brief
  DEFAULT_BRIEF_TIME: '08:00',
  MAX_TOP_THREADS: 5,
  MAX_ACTION_ITEMS: 3,
  MAX_RISKS: 2,
  MAX_FOLLOW_UPS: 1,
  
  // Storage Keys
  STORAGE_KEYS: {
    PREFERENCES: 'himail_preferences',
    CATEGORIZED_EMAILS: 'himail_categorized_emails',
    DAILY_BRIEF: 'himail_daily_brief',
    AGENT_MEMORY: 'himail_agent_memory',
    LAST_SYNC: 'himail_last_sync',
    API_KEYS: 'himail_api_keys',
    WORKFLOWS: 'himail_workflows',
    WORKFLOW_EXECUTIONS: 'himail_workflow_executions',
    TASK_HISTORY: 'himail_task_history',
    MAILBOX_SCANS: 'himail_mailbox_scans',
    EMAIL_TEMPLATES: 'himail_email_templates',
    EMAIL_CONTEXT: 'himail_email_context',
    SCHEDULES: 'himail_schedules',
    SCHEDULE_EXECUTIONS: 'himail_schedule_executions',
    NOTIFICATION_SETTINGS: 'himail_notification_settings',
    EXECUTION_SPEED: 'himail_execution_speed',
    CLAUDE_MODEL: 'himail_claude_model',
  },
  
  // Email Provider Detection
  EMAIL_PROVIDERS: {
    GMAIL: {
      host: 'mail.google.com',
      name: 'Gmail',
      selectors: {
        emailList: 'div[role="main"] table tbody tr',
        emailSubject: 'span[data-thread-id]',
        emailBody: 'div[data-message-id] div.a3s',
        composeButton: 'div[role="button"][gh="cm"]',
      },
    },
    OUTLOOK: {
      host: 'outlook',
      name: 'Outlook',
      selectors: {
        emailList: 'div[role="listbox"] div[role="listitem"]',
        emailSubject: 'span[title]',
        emailBody: 'div[role="document"]',
        composeButton: 'button[aria-label="New mail"]',
      },
    },
  },
  
  // Category Definitions
  CATEGORY_DEFINITIONS: {
    ACTION_REQUIRED: {
      keywords: ['please', 'urgent', 'asap', 'respond', 'reply', 'action', 'required', 'deadline'],
      weight: 10,
    },
    FYI: {
      keywords: ['fyi', 'for your information', 'heads up', 'update', 'note'],
      weight: 5,
    },
    BILLING: {
      keywords: ['invoice', 'payment', 'bill', 'receipt', 'subscription', 'charge'],
      weight: 8,
    },
    RECRUITING: {
      keywords: ['interview', 'candidate', 'hiring', 'recruitment', 'position', 'application'],
      weight: 7,
    },
    PERSONAL: {
      keywords: ['personal', 'private', 'family', 'friend'],
      weight: 6,
    },
    PROMOTIONAL: {
      keywords: ['sale', 'discount', 'offer', 'deal', 'promo', 'limited time'],
      weight: 3,
    },
    SPAM: {
      keywords: ['unsubscribe', 'viagra', 'winner', 'lottery', 'click here', 'act now'],
      weight: 1,
    },
    NEWSLETTER: {
      keywords: ['newsletter', 'weekly', 'digest', 'roundup', 'summary'],
      weight: 4,
    },
    SOCIAL: {
      keywords: ['liked', 'commented', 'shared', 'followed', 'mentioned', 'tagged'],
      weight: 3,
    },
    UPDATES: {
      keywords: ['update', 'notification', 'alert', 'reminder', 'status'],
      weight: 4,
    },
  },
} as const;

export type EmailProvider = keyof typeof CONFIG.EMAIL_PROVIDERS;
export type SpeedMultiplier = 1 | 2 | 3 | 4;
export type ClaudeModel = typeof CONFIG.AVAILABLE_MODELS[number]['id'];

/**
 * Timing configuration type (with number types, not literals)
 */
export type TimingConfig = {
  ACTION_DELAY: number;
  STEP_DELAY: number;
  RETRY_DELAY: number;
  PAGE_LOAD_WAIT: number;
  PAGE_LOAD_CHECK_INTERVAL: number;
  EMAIL_OPEN_WAIT: number;
  EMAIL_BETWEEN_DELAY: number;
  INBOX_RETURN_WAIT: number;
  SCROLL_WAIT: number;
  NAVIGATION_WAIT: number;
  TAB_RELOAD_WAIT: number;
  CONTENT_INJECT_WAIT: number;
  VERIFICATION_WAIT: number;
  ELEMENT_APPEAR_WAIT: number;
  SEARCH_RESULTS_WAIT: number;
  LABEL_APPLY_DELAY: number;
  MENU_WAIT: number;
  DIALOG_WAIT: number;
  MIN_ACTION_DELAY: number;
  MIN_PAGE_WAIT: number;
  MIN_ELEMENT_WAIT: number;
  MIN_CHECKBOX_WAIT: number;
};

/**
 * Speed utility for calculating adjusted delays based on speed multiplier
 */
export const SpeedConfig = {
  /**
   * Calculate adjusted delay based on speed multiplier
   * Higher speed = shorter delays
   */
  getDelay(baseDelay: number, speedMultiplier: SpeedMultiplier = 1): number {
    const adjustedDelay = Math.round(baseDelay / speedMultiplier);
    const minDelay = CONFIG.EXECUTION_SPEED.BASE_TIMINGS.MIN_ACTION_DELAY;
    return Math.max(adjustedDelay, minDelay);
  },

  /**
   * Get adjusted page wait time
   */
  getPageWait(speedMultiplier: SpeedMultiplier = 1): number {
    const baseWait = CONFIG.EXECUTION_SPEED.BASE_TIMINGS.PAGE_LOAD_WAIT;
    const adjustedWait = Math.round(baseWait / speedMultiplier);
    const minWait = CONFIG.EXECUTION_SPEED.BASE_TIMINGS.MIN_PAGE_WAIT;
    return Math.max(adjustedWait, minWait);
  },

  /**
   * Get all timing values adjusted for speed
   * For 4x speed: returns 0 for all wait times (no waits at all)
   * For 3x speed: reduced waits but not zero
   * For 1x-2x speed: reduced waits based on multiplier
   */
  getTimings(speedMultiplier: SpeedMultiplier = 1): TimingConfig {
    const base = CONFIG.EXECUTION_SPEED.BASE_TIMINGS;
    const minAction = base.MIN_ACTION_DELAY;
    const minPage = base.MIN_PAGE_WAIT;

    // For 4x speed, return 0 for all wait times EXCEPT critical minimums
    if (speedMultiplier === 4) {
      return {
        ACTION_DELAY: 0,
        STEP_DELAY: 0,
        RETRY_DELAY: 0,
        PAGE_LOAD_WAIT: base.MIN_PAGE_WAIT,  // Keep minimum page wait even at 4x
        PAGE_LOAD_CHECK_INTERVAL: 0,
        EMAIL_OPEN_WAIT: 0,
        EMAIL_BETWEEN_DELAY: 0,
        INBOX_RETURN_WAIT: 0,
        SCROLL_WAIT: 0,
        NAVIGATION_WAIT: base.MIN_PAGE_WAIT,  // Keep minimum navigation wait
        TAB_RELOAD_WAIT: base.MIN_PAGE_WAIT,  // Keep minimum reload wait
        CONTENT_INJECT_WAIT: base.MIN_PAGE_WAIT,  // Keep minimum inject wait
        VERIFICATION_WAIT: 0,
        ELEMENT_APPEAR_WAIT: base.MIN_ELEMENT_WAIT,  // Keep minimum element wait
        SEARCH_RESULTS_WAIT: base.MIN_PAGE_WAIT,  // Keep minimum search wait
        LABEL_APPLY_DELAY: 0,
        MENU_WAIT: 0,
        DIALOG_WAIT: 0,
        MIN_ACTION_DELAY: base.MIN_ACTION_DELAY,
        MIN_PAGE_WAIT: base.MIN_PAGE_WAIT,
        MIN_ELEMENT_WAIT: base.MIN_ELEMENT_WAIT,
        MIN_CHECKBOX_WAIT: base.MIN_CHECKBOX_WAIT,
      };
    }

    const adjust = (value: number, min: number = minAction) => 
      Math.max(Math.round(value / speedMultiplier), min);

    return {
      ACTION_DELAY: adjust(base.ACTION_DELAY),
      STEP_DELAY: adjust(base.STEP_DELAY),
      RETRY_DELAY: adjust(base.RETRY_DELAY),
      PAGE_LOAD_WAIT: adjust(base.PAGE_LOAD_WAIT, minPage),
      PAGE_LOAD_CHECK_INTERVAL: adjust(base.PAGE_LOAD_CHECK_INTERVAL, 50),
      EMAIL_OPEN_WAIT: adjust(base.EMAIL_OPEN_WAIT, minPage),
      EMAIL_BETWEEN_DELAY: adjust(base.EMAIL_BETWEEN_DELAY),
      INBOX_RETURN_WAIT: adjust(base.INBOX_RETURN_WAIT, minPage),
      SCROLL_WAIT: adjust(base.SCROLL_WAIT),
      NAVIGATION_WAIT: adjust(base.NAVIGATION_WAIT, minPage),
      TAB_RELOAD_WAIT: adjust(base.TAB_RELOAD_WAIT, minPage),
      CONTENT_INJECT_WAIT: adjust(base.CONTENT_INJECT_WAIT, minPage),
      VERIFICATION_WAIT: adjust(base.VERIFICATION_WAIT),
      ELEMENT_APPEAR_WAIT: adjust(base.ELEMENT_APPEAR_WAIT, base.MIN_ELEMENT_WAIT),
      SEARCH_RESULTS_WAIT: adjust(base.SEARCH_RESULTS_WAIT, minPage),
      LABEL_APPLY_DELAY: adjust(base.LABEL_APPLY_DELAY),
      MENU_WAIT: adjust(base.MENU_WAIT, minPage),
      DIALOG_WAIT: adjust(base.DIALOG_WAIT, minPage),
      MIN_ACTION_DELAY: minAction,
      MIN_PAGE_WAIT: minPage,
      MIN_ELEMENT_WAIT: base.MIN_ELEMENT_WAIT,
      MIN_CHECKBOX_WAIT: base.MIN_CHECKBOX_WAIT,
    };
  },

  /**
   * Get display label for speed multiplier
   */
  getSpeedLabel(speed: SpeedMultiplier): string {
    const labels: Record<SpeedMultiplier, string> = {
      1: '1x (Normal)',
      2: '2x (Fast)',
      3: '3x (Faster)', 
      4: '4x (Maximum)',
    };
    return labels[speed];
  },

  /**
   * Validate speed multiplier value
   */
  isValidSpeed(value: number): value is SpeedMultiplier {
    return CONFIG.EXECUTION_SPEED.AVAILABLE_SPEEDS.includes(value as SpeedMultiplier);
  },
};

/**
 * Get the current Claude model from storage, with fallback to default
 */
export async function getCurrentClaudeModel(): Promise<string> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      const result = await chrome.storage.local.get(CONFIG.STORAGE_KEYS.CLAUDE_MODEL);
      const model = result[CONFIG.STORAGE_KEYS.CLAUDE_MODEL];

      if (model && typeof model === 'string') {
        return model;
      }
    }
  } catch (error) {
    console.warn('[Config] Error getting Claude model from storage, using default:', error);
  }

  return CONFIG.CLAUDE_MODEL;
}

