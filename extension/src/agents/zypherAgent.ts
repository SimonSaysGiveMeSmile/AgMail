import Anthropic from '@anthropic-ai/sdk';
import { CONFIG, getCurrentClaudeModel } from '../utils/config';
import type {
  Email,
  CategorizedEmail,
  EmailCategory,
  EmailPriority,
  EmailAction,
  EmailThread,
  DraftReply,
  DailyBrief,
} from '../types/email';
import type { AgentMemory, ConversationMemory } from '../types/agent';

/**
 * Task retry tracking for stuck detection
 */
interface TaskRetryInfo {
  taskId: string;
  attempts: number;
  lastAttemptTime: Date;
  failureReasons: string[];
  stuck: boolean;
}

/**
 * Webpage inspection result
 */
interface WebpageInspection {
  html: string;
  elements: Array<{
    tag: string;
    id?: string;
    class?: string;
    text?: string;
    attributes: Record<string, string>;
  }>;
  keywords: string[];
}

/**
 * Zypher-inspired Agent using Claude for high-level decision making
 * Handles categorization, summarization, and intelligent email processing
 * Enhanced with fallback strategies for stuck tasks
 */
export class ZypherAgent {
  private client: Anthropic;
  private memory: AgentMemory;
  private retryTracking: Map<string, TaskRetryInfo>;
  private readonly MAX_RETRIES = 3;
  private readonly STUCK_THRESHOLD = 2; // Number of failures before considering stuck
  private model: string;

  constructor(apiKey: string, baseUrl?: string) {
    // Validate API key
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('Anthropic API key is required. Please configure it in the options page.');
    }

    const trimmedKey = apiKey.trim();
    // Handle empty string as undefined - only use custom URL if explicitly provided
    const trimmedBaseUrl = baseUrl?.trim();
    const effectiveBaseUrl = (trimmedBaseUrl && trimmedBaseUrl.length > 0)
      ? trimmedBaseUrl
      : 'https://api.anthropic.com';

    // Only validate API key format for official Anthropic API
    // Skip validation if using a custom base URL
    const isOfficialApi = effectiveBaseUrl === 'https://api.anthropic.com';
    if (isOfficialApi && !trimmedKey.startsWith('sk-ant-')) {
      throw new Error('Invalid Anthropic API key format. API keys should start with "sk-ant-". Please check your API key in the options page.');
    }

    this.client = new Anthropic({
      apiKey: trimmedKey,
      baseURL: effectiveBaseUrl,
      dangerouslyAllowBrowser: true,
      defaultHeaders: {
        'anthropic-dangerous-direct-browser-access': 'true'
      }
    } as any);
    this.memory = {
      conversations: new Map(),
      patterns: [],
      userFeedback: [],
    };
    this.retryTracking = new Map();
    this.model = CONFIG.CLAUDE_MODEL; // Initialize with default, will be updated
  }

  /**
   * Parse JSON from text, handling markdown code fences
   * Handles cases where JSON is embedded in explanatory text
   */
  private parseJSONResponse(text: string): any {
    let cleanText = text.trim();
    
    // First, try to extract JSON from markdown code blocks using regex
    // Match ```json ... ``` or ``` ... ``` patterns
    const codeBlockRegex = /```(?:json)?\s*([\s\S]*?)```/g;
    const matches = Array.from(cleanText.matchAll(codeBlockRegex));
    
    if (matches.length > 0) {
      // Use the first code block found
      cleanText = matches[0][1].trim();
    } else {
      // If no code block found, try to find JSON object/array in the text
      // Look for { ... } or [ ... ] patterns
      const jsonObjectRegex = /(\{[\s\S]*\})/;
      const jsonArrayRegex = /(\[[\s\S]*\])/;
      
      const objectMatch = cleanText.match(jsonObjectRegex);
      const arrayMatch = cleanText.match(jsonArrayRegex);
      
      if (objectMatch) {
        cleanText = objectMatch[1].trim();
      } else if (arrayMatch) {
        cleanText = arrayMatch[1].trim();
      } else {
        // Fallback to original method
        if (cleanText.startsWith('```json')) {
          cleanText = cleanText.substring(7);
        } else if (cleanText.startsWith('```')) {
          cleanText = cleanText.substring(3);
        }
        
        if (cleanText.endsWith('```')) {
          cleanText = cleanText.substring(0, cleanText.length - 3);
        }
        cleanText = cleanText.trim();
      }
    }
    
    // Validate that we have something that looks like JSON
    if (!cleanText || (!cleanText.trim().startsWith('{') && !cleanText.trim().startsWith('['))) {
      throw new Error(`Invalid JSON format: Response does not contain a JSON object or array. Received: "${text.substring(0, 100)}..."`);
    }
    
    // Parse the cleaned JSON
    try {
      return JSON.parse(cleanText);
    } catch (parseError) {
      throw new Error(`Failed to parse JSON: ${parseError instanceof Error ? parseError.message : String(parseError)}. Text: "${cleanText.substring(0, 200)}..."`);
    }
  }

  /**
   * Initialize the agent with stored memory
   */
  async initialize(storedMemory?: AgentMemory): Promise<void> {
    if (storedMemory) {
      this.memory = storedMemory;
    }
    // Load the current model from storage
    this.model = await getCurrentClaudeModel();
    console.log('[Zypher] Agent initialized with model:', this.model);
  }

  /**
   * Set the Claude model to use for API calls
   */
  setModel(model: string): void {
    this.model = model;
    console.log('[Zypher] Model updated to:', model);
  }

  /**
   * Categorize a single email using Claude
   */
  async categorizeEmail(email: Email): Promise<CategorizedEmail> {
    const prompt = this.buildCategorizationPrompt(email);
    
    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 1024,
        messages: [{
          role: 'user',
          content: prompt,
        }],
      });

      const response = message.content[0];
      const result = response.type === 'text' ? this.parseJSONResponse(response.text) : null;

      if (!result) {
        throw new Error('Invalid response from Claude');
      }

      return {
        ...email,
        category: result.category as EmailCategory,
        priority: result.priority as EmailPriority,
        suggestedActions: result.suggestedActions as EmailAction[],
        summary: result.summary,
        sentiment: result.sentiment,
        requiresResponse: result.requiresResponse,
        deadline: result.deadline ? new Date(result.deadline) : undefined,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[Zypher] Error categorizing email:', error);
      
      // Check if it's an authentication error
      if (errorMessage.includes('authentication') || errorMessage.includes('invalid') || errorMessage.includes('api-key') || errorMessage.includes('401')) {
        throw new Error('Invalid API key. Please check your Anthropic API key in the options page.');
      }
      
      // Fallback to basic categorization
      return this.fallbackCategorization(email);
    }
  }

  /**
   * Categorize multiple emails in batch with hybrid approach
   * Uses fast keyword-based pre-filtering, only sends uncertain emails to AI
   */
  async categorizeEmails(emails: Email[]): Promise<CategorizedEmail[]> {
    console.log(`[Zypher] Categorizing ${emails.length} emails with hybrid approach...`);
    
    const categorized: CategorizedEmail[] = [];
    const needsAI: Email[] = [];
    
    // Stage 1: Fast keyword-based categorization
    if (CONFIG.USE_HYBRID_CATEGORIZATION) {
      console.log('[Zypher] Stage 1: Keyword-based pre-filtering...');
      
      for (const email of emails) {
        const keywordResult = this.keywordCategorization(email);
        
        // If confidence is high enough, use keyword result
        if (keywordResult.confidence >= CONFIG.KEYWORD_CONFIDENCE_THRESHOLD) {
          categorized.push(keywordResult.categorizedEmail);
        } else {
          // Low confidence - needs AI
          needsAI.push(email);
        }
      }
      
      console.log(`[Zypher] ✅ ${categorized.length} emails categorized by keywords (fast)`);
      console.log(`[Zypher] 🤖 ${needsAI.length} emails need AI analysis (complex)`);
    } else {
      // Fallback to full AI processing if hybrid is disabled
      needsAI.push(...emails);
    }
    
    // Stage 2: AI categorization for uncertain emails only
    if (needsAI.length > 0) {
      console.log(`[Zypher] Stage 2: AI processing ${needsAI.length} complex emails...`);
      
      // Process in batches to avoid rate limits
      const batchSize = 5;
      for (let i = 0; i < needsAI.length; i += batchSize) {
        const batch = needsAI.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(email => this.categorizeEmail(email))
        );
        categorized.push(...results);
        
        // Small delay between batches
        if (i + batchSize < needsAI.length) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    }
    
    console.log(`[Zypher] 🎯 Total categorized: ${categorized.length} emails`);
    console.log(`[Zypher] ⚡ Speed improvement: ${Math.round((categorized.length - needsAI.length) / categorized.length * 100)}% faster`);
    
    return categorized;
  }

  /**
   * Fast keyword-based categorization with confidence scoring
   * Returns categorization result with confidence score
   */
  private keywordCategorization(email: Email): {
    categorizedEmail: CategorizedEmail;
    confidence: number;
  } {
    const text = `${email.subject} ${email.body} ${email.from.email}`.toLowerCase();
    const scores: { [key: string]: number } = {};
    let totalMatches = 0;
    
    // Score each category based on keyword matches
    for (const [category, definition] of Object.entries(CONFIG.CATEGORY_DEFINITIONS)) {
      let categoryScore = 0;
      let matchCount = 0;
      
      for (const keyword of definition.keywords) {
        // Count occurrences of keyword
        const regex = new RegExp(keyword, 'gi');
        const matches = text.match(regex);
        if (matches) {
          matchCount += matches.length;
          categoryScore += matches.length * definition.weight;
        }
      }
      
      if (categoryScore > 0) {
        scores[category] = categoryScore;
        totalMatches += matchCount;
      }
    }
    
    // Find best category
    let bestCategory: EmailCategory = 'FYI';
    let bestScore = 0;
    
    for (const [category, score] of Object.entries(scores)) {
      if (score > bestScore) {
        bestScore = score;
        bestCategory = category as EmailCategory;
      }
    }
    
    // Calculate confidence based on:
    // 1. Match strength (how many keywords matched)
    // 2. Category separation (how much better is best vs second best)
    const sortedScores = Object.values(scores).sort((a, b) => b - a);
    const secondBest = sortedScores[1] || 0;
    const separation = secondBest > 0 ? (bestScore - secondBest) / bestScore : 1;
    
    // Confidence formula: based on match count and category separation
    let confidence = 0;
    if (totalMatches === 0) {
      confidence = 0.3; // No matches - very uncertain
    } else if (totalMatches === 1) {
      confidence = 0.5; // Single match - somewhat uncertain
    } else if (totalMatches >= 2 && separation > 0.5) {
      confidence = 0.85; // Multiple matches, clear winner - high confidence
    } else if (totalMatches >= 2) {
      confidence = 0.65; // Multiple matches, but ambiguous
    } else {
      confidence = 0.5;
    }
    
    // Determine priority based on category and keywords
    let priority: EmailPriority = 'MEDIUM';
    if (text.includes('urgent') || text.includes('asap') || text.includes('immediate')) {
      priority = 'HIGH';
      confidence += 0.1; // Boost confidence for explicit urgency
    } else if (bestCategory === 'SPAM' || bestCategory === 'PROMOTIONAL') {
      priority = 'LOW';
    } else if (bestCategory === 'ACTION_REQUIRED' || bestCategory === 'BILLING') {
      priority = 'HIGH';
    }
    
    // Suggested actions
    const suggestedActions: EmailAction[] = [];
    if (bestCategory === 'ACTION_REQUIRED') {
      suggestedActions.push('REPLY');
    } else if (bestCategory === 'SPAM' || bestCategory === 'PROMOTIONAL') {
      suggestedActions.push('ARCHIVE', 'DELETE');
    } else if (bestCategory === 'NEWSLETTER') {
      suggestedActions.push('ARCHIVE');
    } else {
      suggestedActions.push('MARK_READ');
    }
    
    const categorizedEmail: CategorizedEmail = {
      ...email,
      category: bestCategory,
      priority,
      suggestedActions,
      summary: email.snippet,
      sentiment: 'NEUTRAL',
      requiresResponse: bestCategory === 'ACTION_REQUIRED',
    };
    
    return {
      categorizedEmail,
      confidence: Math.min(confidence, 1.0), // Cap at 1.0
    };
  }

  /**
   * Build thread summary with context
   */
  async buildThreadSummary(emails: CategorizedEmail[]): Promise<EmailThread> {
    if (emails.length === 0) {
      throw new Error('No emails provided for thread summary');
    }

    const threadId = emails[0].threadId;
    const existingMemory = this.memory.conversations.get(threadId);

    const prompt = `Analyze this email thread and provide a comprehensive summary.

${existingMemory ? `Previous context: ${existingMemory.summary}` : ''}

Emails in thread:
${emails.map((e, i) => `
Email ${i + 1}:
From: ${e.from.name} <${e.from.email}>
Date: ${e.date}
Subject: ${e.subject}
Body: ${e.body.substring(0, 500)}...
`).join('\n')}

Provide a JSON response with:
{
  "summary": "Brief overview of the thread",
  "context": "What was agreed, decisions made, next steps",
  "keyPoints": ["point1", "point2"],
  "agreements": ["agreement1"],
  "nextSteps": ["step1", "step2"],
  "requiresAction": true/false,
  "category": "most relevant category",
  "priority": "HIGH/MEDIUM/LOW"
}`;

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 2048,
        messages: [{ role: 'user', content: prompt }],
      });

      const response = message.content[0];
      const result = response.type === 'text' ? this.parseJSONResponse(response.text) : null;

      // Update conversation memory
      const memory: ConversationMemory = {
        threadId,
        summary: result.summary,
        keyPoints: result.keyPoints,
        agreements: result.agreements,
        nextSteps: result.nextSteps,
        lastUpdated: new Date(),
      };
      this.memory.conversations.set(threadId, memory);

      return {
        id: threadId,
        subject: emails[0].subject,
        emails,
        participants: this.extractParticipants(emails),
        lastActivity: emails[emails.length - 1].date,
        category: result.category as EmailCategory,
        priority: result.priority as EmailPriority,
        summary: result.summary,
        context: result.context,
        requiresAction: result.requiresAction,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[Zypher] Error building thread summary:', error);
      
      // Check if it's an authentication error
      if (errorMessage.includes('authentication') || errorMessage.includes('invalid') || errorMessage.includes('api-key') || errorMessage.includes('401')) {
        throw new Error('Invalid API key. Please check your Anthropic API key in the options page.');
      }
      
      return this.fallbackThreadSummary(emails);
    }
  }

  /**
   * Draft a reply to an email
   */
  async draftReply(
    email: CategorizedEmail,
    tone: DraftReply['tone'],
    context?: string
  ): Promise<DraftReply> {
    const threadMemory = this.memory.conversations.get(email.threadId);
    
    const prompt = `Draft a professional email reply with the following parameters:

Original Email:
From: ${email.from.name} <${email.from.email}>
Subject: ${email.subject}
Body: ${email.body}

${threadMemory ? `Thread Context: ${threadMemory.summary}\nKey Points: ${threadMemory.keyPoints.join(', ')}` : ''}
${context ? `Additional Context: ${context}` : ''}

Reply Tone: ${tone}
- DIRECT: Brief, to-the-point, no fluff
- WARM: Friendly, personable, welcoming
- CONCISE: Short and efficient
- FORMAL: Professional, respectful, traditional
- CASUAL: Relaxed, conversational

Generate a reply that:
1. Addresses all key points
2. Maintains the specified tone
3. Is appropriate for the context
4. Includes a clear next step or call-to-action if needed

Provide JSON response:
{
  "subject": "Re: ...",
  "content": "email body text",
  "confidence": 0.0-1.0
}`;

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 2048,
        messages: [{ role: 'user', content: prompt }],
      });

      const response = message.content[0];
      const result = response.type === 'text' ? this.parseJSONResponse(response.text) : null;

      return {
        originalEmailId: email.id,
        threadId: email.threadId,
        tone,
        content: result.content,
        subject: result.subject,
        confidence: result.confidence,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[Zypher] Error drafting reply:', error);
      
      // Check if it's an authentication error
      if (errorMessage.includes('authentication') || errorMessage.includes('invalid') || errorMessage.includes('api-key') || errorMessage.includes('401')) {
        throw new Error('Invalid API key. Please check your Anthropic API key in the options page.');
      }
      
      throw error;
    }
  }

  /**
   * Generate daily brief from categorized emails
   */
  async generateDailyBrief(emails: CategorizedEmail[]): Promise<DailyBrief> {
    console.log(`[Zypher] Generating daily brief for ${emails.length} emails...`);

    // Group emails by thread
    const threadMap = new Map<string, CategorizedEmail[]>();
    for (const email of emails) {
      const existing = threadMap.get(email.threadId) || [];
      existing.push(email);
      threadMap.set(email.threadId, existing);
    }

    // Build thread summaries
    const threads: EmailThread[] = [];
    for (const [, threadEmails] of threadMap) {
      const thread = await this.buildThreadSummary(threadEmails);
      threads.push(thread);
    }

    // Sort and filter
    const topThreads = threads
      .sort((a, b) => {
        const priorityWeight = { HIGH: 3, MEDIUM: 2, LOW: 1 };
        return priorityWeight[b.priority] - priorityWeight[a.priority];
      })
      .slice(0, CONFIG.MAX_TOP_THREADS);

    const actionRequired = emails
      .filter(e => e.requiresResponse || e.suggestedActions.includes('REPLY'))
      .slice(0, CONFIG.MAX_ACTION_ITEMS);

    const waitingOnOthers = threads
      .filter(t => {
        const lastEmail = t.emails[t.emails.length - 1];
        return lastEmail.from.email !== 'user@example.com'; // Replace with actual user email
      })
      .slice(0, 3);

    const upcomingDeadlines = emails
      .filter(e => e.deadline)
      .map(e => ({ email: e, deadline: e.deadline! }))
      .sort((a, b) => a.deadline.getTime() - b.deadline.getTime())
      .slice(0, 3);

    const risks = emails
      .filter(e => e.priority === 'HIGH' && !e.isRead)
      .map(e => ({
        email: e,
        reason: 'Unread high-priority email',
      }))
      .slice(0, CONFIG.MAX_RISKS);

    const followUpReminders = emails
      .filter(e => e.suggestedActions.includes('FOLLOW_UP'))
      .map(e => ({
        email: e,
        reason: 'Follow-up recommended',
      }))
      .slice(0, CONFIG.MAX_FOLLOW_UPS);

    // Generate overall summary
    const summary = await this.generateBriefSummary(
      topThreads,
      actionRequired,
      upcomingDeadlines
    );

    return {
      date: new Date(),
      topThreads,
      actionRequired,
      waitingOnOthers,
      upcomingDeadlines,
      risks,
      followUpReminders,
      summary,
      stats: {
        totalEmails: emails.length,
        categorizedEmails: emails.length,
        spamFiltered: emails.filter(e => e.category === 'SPAM').length,
        actionRequired: actionRequired.length,
        processed: emails.length,
      },
    };
  }

  /**
   * Generate overall brief summary
   */
  private async generateBriefSummary(
    topThreads: EmailThread[],
    actionRequired: CategorizedEmail[],
    deadlines: Array<{ email: CategorizedEmail; deadline: Date }>
  ): Promise<string> {
    const prompt = `Create a concise executive summary (2-3 sentences) for today's email brief:

Top Threads:
${topThreads.map(t => `- ${t.subject}: ${t.summary}`).join('\n')}

Action Required: ${actionRequired.length} emails
Upcoming Deadlines: ${deadlines.length} items

Focus on what matters most and what requires immediate attention.`;

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 256,
        messages: [{ role: 'user', content: prompt }],
      });

      const response = message.content[0];
      return response.type === 'text' ? response.text : 'Daily brief generated.';
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[Zypher] Error generating summary:', error);
      
      // Check if it's an authentication error
      if (errorMessage.includes('authentication') || errorMessage.includes('invalid') || errorMessage.includes('api-key') || errorMessage.includes('401')) {
        throw new Error('Invalid API key. Please check your Anthropic API key in the options page.');
      }
      
      return `${topThreads.length} important threads, ${actionRequired.length} items need your attention.`;
    }
  }

  /**
   * Build categorization prompt for Claude
   */
  private buildCategorizationPrompt(email: Email): string {
    return `Analyze this email and categorize it:

From: ${email.from.name} <${email.from.email}>
To: ${email.to.map(t => `${t.name} <${t.email}>`).join(', ')}
Subject: ${email.subject}
Date: ${email.date}
Body: ${email.body.substring(0, 1000)}...

Categories: ACTION_REQUIRED, FYI, BILLING, RECRUITING, PERSONAL, PROMOTIONAL, SPAM, NEWSLETTER, SOCIAL, UPDATES

Provide a JSON response with:
{
  "category": "most appropriate category",
  "priority": "HIGH/MEDIUM/LOW",
  "suggestedActions": ["REPLY", "ARCHIVE", etc.],
  "summary": "one-sentence summary",
  "sentiment": "POSITIVE/NEUTRAL/NEGATIVE",
  "requiresResponse": true/false,
  "deadline": "ISO date if applicable or null"
}`;
  }

  /**
   * Fallback categorization when API fails
   * Uses the same keyword-based logic
   */
  private fallbackCategorization(email: Email): CategorizedEmail {
    // Use the keyword categorization method
    const result = this.keywordCategorization(email);
    return result.categorizedEmail;
  }

  /**
   * Fallback thread summary when API fails
   */
  private fallbackThreadSummary(emails: CategorizedEmail[]): EmailThread {
    return {
      id: emails[0].threadId,
      subject: emails[0].subject,
      emails,
      participants: this.extractParticipants(emails),
      lastActivity: emails[emails.length - 1].date,
      category: emails[0].category,
      priority: emails[0].priority,
      summary: `Thread with ${emails.length} messages`,
      context: 'Context not available',
      requiresAction: false,
    };
  }

  /**
   * Extract unique participants from emails
   */
  private extractParticipants(
    emails: CategorizedEmail[]
  ): Array<{ name: string; email: string }> {
    const participantMap = new Map<string, { name: string; email: string }>();
    
    for (const email of emails) {
      participantMap.set(email.from.email, email.from);
      email.to.forEach(to => participantMap.set(to.email, to));
      email.cc?.forEach(cc => participantMap.set(cc.email, cc));
    }
    
    return Array.from(participantMap.values());
  }

  /**
   * Get current memory state
   */
  getMemory(): AgentMemory {
    return this.memory;
  }

  /**
   * Execute a task with retry logic and fallback strategies
   * Automatically detects when stuck and tries alternative approaches
   */
  async executeTaskWithFallback<T>(
    taskId: string,
    taskFn: () => Promise<T>,
    context: { action: string; parameters: any }
  ): Promise<T> {
    let retryInfo = this.retryTracking.get(taskId);
    
    if (!retryInfo) {
      retryInfo = {
        taskId,
        attempts: 0,
        lastAttemptTime: new Date(),
        failureReasons: [],
        stuck: false,
      };
      this.retryTracking.set(taskId, retryInfo);
    }

    try {
      // Try the primary approach
      const result = await taskFn();
      
      // Success - clear retry tracking
      this.retryTracking.delete(taskId);
      return result;
    } catch (error) {
      retryInfo.attempts++;
      retryInfo.lastAttemptTime = new Date();
      retryInfo.failureReasons.push(error instanceof Error ? error.message : String(error));
      
      console.log(`[Zypher] Task ${taskId} failed (attempt ${retryInfo.attempts}/${this.MAX_RETRIES})`);
      
      // Check if we're stuck (multiple failures with same approach)
      if (retryInfo.attempts >= this.STUCK_THRESHOLD && !retryInfo.stuck) {
        retryInfo.stuck = true;
        console.log(`[Zypher] Task ${taskId} appears stuck. Trying fallback strategies...`);
        
        // Try fallback strategies
        return await this.tryFallbackStrategies(taskId, context);
      }
      
      // If we've exceeded max retries, throw the error
      if (retryInfo.attempts >= this.MAX_RETRIES) {
        this.retryTracking.delete(taskId);
        throw new Error(
          `Task ${taskId} failed after ${this.MAX_RETRIES} attempts: ${retryInfo.failureReasons.join(', ')}`
        );
      }
      
      // Retry with exponential backoff
      const backoffMs = Math.min(1000 * Math.pow(2, retryInfo.attempts - 1), 10000);
      await new Promise(resolve => setTimeout(resolve, backoffMs));
      
      return await this.executeTaskWithFallback(taskId, taskFn, context);
    }
  }

  /**
   * Try alternative strategies when the agent is stuck
   * Enhanced control feedback loop for Gmail/Outlook interfaces
   *
   * Control Loop:
   * 1. Acquire entire HTML file from the website
   * 2. Use Claude to locate and identify the element of interest
   * 3. Apply modifications or alterations as requested
   * 4. Verify success and retry if needed
   */
  private async tryFallbackStrategies<T>(
    taskId: string,
    context: { action: string; parameters: any }
  ): Promise<T> {
    console.log(`[Zypher] 🔄 Executing enhanced control feedback loop for task ${taskId}...`);
    console.log(`[Zypher] Action: ${context.action}, Parameters:`, context.parameters);

    // PRIMARY STRATEGY: HTML Acquisition + Claude Analysis
    // This is the most reliable approach for fixed interfaces like Gmail/Outlook
    console.log('[Zypher] 📄 Step 1: Acquiring complete HTML from webpage...');
    const fullHTML = await this.acquireFullHTML();

    if (fullHTML) {
      console.log(`[Zypher] ✅ Acquired HTML (${fullHTML.length} characters)`);

      // Step 2: Use Claude to analyze HTML and identify target element
      console.log('[Zypher] 🤖 Step 2: Using Claude to identify target element in HTML...');
      const elementIdentification = await this.identifyElementWithClaude(fullHTML, context);

      if (elementIdentification && elementIdentification.selector) {
        console.log(`[Zypher] ✅ Claude identified element: ${elementIdentification.selector}`);
        console.log(`[Zypher] Confidence: ${elementIdentification.confidence}, Reasoning: ${elementIdentification.reasoning}`);

        // Step 3: Apply the requested action to the identified element
        console.log('[Zypher] ⚡ Step 3: Applying action to identified element...');
        const result = await this.applyActionToElement(
          elementIdentification.selector,
          context,
          elementIdentification.alternativeSelectors
        );

        if (result) {
          console.log('[Zypher] ✅ Action successfully applied!');
          return result as T;
        } else {
          console.log('[Zypher] ⚠️ Action failed, trying alternative selectors...');
        }
      } else {
        console.log('[Zypher] ⚠️ Claude could not identify a suitable element');
      }
    } else {
      console.log('[Zypher] ❌ Failed to acquire HTML');
    }

    // FALLBACK STRATEGY 1: Visual Analysis with Screenshot
    console.log('[Zypher] 📸 Fallback 1: Visual analysis with screenshot...');
    const screenshot = await this.captureScreenshot();

    if (screenshot) {
      const analysis = await this.analyzeScreenshotWithClaude(screenshot, context);

      if (analysis && analysis.suggestedElements.length > 0) {
        console.log(`[Zypher] Claude identified ${analysis.suggestedElements.length} potential elements from screenshot`);

        const result = await this.interactWithSuggestedElements(analysis.suggestedElements, context);
        if (result) {
          return result as T;
        }
      }
    }

    // FALLBACK STRATEGY 2: Keyword-based Element Search
    console.log('[Zypher] 🔍 Fallback 2: Keyword-based element search...');
    const webpageData = await this.inspectWebpage();

    if (webpageData) {
      const keywords = this.extractKeywords(context);
      console.log(`[Zypher] Searching for keywords: ${keywords.join(', ')}`);

      const matchingElements = await this.findElementsByKeywords(webpageData, keywords);

      if (matchingElements.length > 0) {
        console.log(`[Zypher] Found ${matchingElements.length} matching elements`);
        const result = await this.interactWithFoundElements(matchingElements, context);
        if (result) {
          return result as T;
        }
      }
    }

    // FALLBACK STRATEGY 3: DevTools-like Inspection
    console.log('[Zypher] 🔧 Fallback 3: DevTools-like element inspection...');
    const inspectedElements = await this.inspectElementsLikeDevTools(context);

    if (inspectedElements && inspectedElements.length > 0) {
      const result = await this.interactWithInspectedElements(inspectedElements, context);
      if (result) {
        return result as T;
      }
    }

    // All fallback strategies failed
    console.log('[Zypher] ❌ All fallback strategies exhausted');
    throw new Error(`All fallback strategies failed for task ${taskId}. Tried: HTML analysis, visual analysis, keyword search, and DevTools inspection.`);
  }

  /**
   * Acquire the complete HTML content from the current webpage
   * This is the primary method for the control feedback loop
   */
  private async acquireFullHTML(): Promise<string | null> {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'GET_FULL_HTML' },
          (response) => {
            if (chrome.runtime.lastError || !response?.success) {
              console.error('[Zypher] Error acquiring full HTML:', chrome.runtime.lastError);
              resolve(null);
              return;
            }
            resolve(response.html);
          }
        );
      });
    });
  }

  /**
   * Use Claude to analyze HTML and identify the target element
   * Returns selector, confidence, and reasoning
   */
  private async identifyElementWithClaude(
    html: string,
    context: { action: string; parameters: any }
  ): Promise<{
    selector: string;
    alternativeSelectors: string[];
    confidence: number;
    reasoning: string;
    elementType: string;
  } | null> {
    try {
      // Truncate HTML if too long (keep first 50k chars for context)
      const truncatedHTML = html.length > 50000 ? html.substring(0, 50000) + '\n... (truncated)' : html;

      const prompt = `You are analyzing HTML from a Gmail or Outlook interface to identify the correct element for an action.

Action to perform: ${context.action}
Parameters: ${JSON.stringify(context.parameters, null, 2)}

HTML Content:
\`\`\`html
${truncatedHTML}
\`\`\`

Your task:
1. Analyze the HTML structure
2. Identify the most appropriate element for this action
3. Provide a CSS selector that can reliably target this element
4. Provide alternative selectors as backup options
5. Explain your reasoning

Consider:
- Gmail/Outlook use specific class names and data attributes
- Look for buttons, links, input fields, or containers related to the action
- Prefer unique identifiers (IDs, data attributes) over generic classes
- Consider aria-labels and role attributes for accessibility

Respond with JSON:
{
  "selector": "primary CSS selector",
  "alternativeSelectors": ["backup selector 1", "backup selector 2"],
  "confidence": 0.0-1.0,
  "reasoning": "explanation of why this element was chosen",
  "elementType": "button|link|input|div|etc"
}`;

      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 2048,
        messages: [{ role: 'user', content: prompt }],
      });

      const response = message.content[0];
      if (response.type === 'text') {
        const result = this.parseJSONResponse(response.text);
        return result;
      }

      return null;
    } catch (error) {
      console.error('[Zypher] Error identifying element with Claude:', error);
      return null;
    }
  }

  /**
   * Apply the requested action to the identified element
   * Tries primary selector first, then alternatives if it fails
   */
  private async applyActionToElement(
    primarySelector: string,
    context: { action: string; parameters: any },
    alternativeSelectors: string[] = []
  ): Promise<any> {
    // Try primary selector first
    console.log(`[Zypher] Trying primary selector: ${primarySelector}`);
    let result = await this.executeActionOnElement(primarySelector, context);

    if (result) {
      return result;
    }

    // Try alternative selectors
    for (const altSelector of alternativeSelectors) {
      console.log(`[Zypher] Primary failed, trying alternative: ${altSelector}`);
      result = await this.executeActionOnElement(altSelector, context);

      if (result) {
        return result;
      }
    }

    console.log('[Zypher] All selectors failed');
    return null;
  }

  /**
   * Inspect webpage and extract DOM structure and content
   */
  private async inspectWebpage(): Promise<WebpageInspection | null> {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          { action: 'INSPECT_WEBPAGE' },
          (response) => {
            if (chrome.runtime.lastError || !response?.success) {
              console.error('[Zypher] Error inspecting webpage:', chrome.runtime.lastError);
              resolve(null);
              return;
            }
            resolve(response.data);
          }
        );
      });
    });
  }

  /**
   * Extract keywords from task context for searching
   */
  private extractKeywords(context: { action: string; parameters: any }): string[] {
    const keywords: string[] = [];
    
    // Add action as keyword
    keywords.push(context.action.toLowerCase());
    
    // Extract keywords from parameters
    if (context.parameters) {
      Object.values(context.parameters).forEach(value => {
        if (typeof value === 'string') {
          // Split by common delimiters and filter out short words
          const words = value.toLowerCase()
            .split(/[\s_-]+/)
            .filter(word => word.length > 2);
          keywords.push(...words);
        }
      });
    }
    
    return [...new Set(keywords)]; // Remove duplicates
  }

  /**
   * Find elements in webpage data that match keywords
   */
  private async findElementsByKeywords(
    webpageData: WebpageInspection,
    keywords: string[]
  ): Promise<Array<{ element: any; score: number; selector: string }>> {
    const matches: Array<{ element: any; score: number; selector: string }> = [];
    
    for (const element of webpageData.elements) {
      let score = 0;
      
      // Check text content
      const text = (element.text || '').toLowerCase();
      keywords.forEach(keyword => {
        if (text.includes(keyword)) {
          score += 2;
        }
      });
      
      // Check attributes (id, class, name, etc.)
      Object.entries(element.attributes).forEach(([attr, value]) => {
        const attrValue = value.toLowerCase();
        keywords.forEach(keyword => {
          if (attrValue.includes(keyword)) {
            score += attr === 'id' ? 3 : 1;
          }
        });
      });
      
      if (score > 0) {
        // Build selector
        let selector = element.tag;
        if (element.id) {
          selector = `#${element.id}`;
        } else if (element.class) {
          selector = `${element.tag}.${element.class.split(' ')[0]}`;
        }
        
        matches.push({ element, score, selector });
      }
    }
    
    // Sort by score (highest first)
    return matches.sort((a, b) => b.score - a.score);
  }

  /**
   * Interact with elements found by keyword search
   */
  private async interactWithFoundElements(
    elements: Array<{ element: any; score: number; selector: string }>,
    context: { action: string; parameters: any }
  ): Promise<any> {
    // Try to interact with the highest-scoring elements
    for (const { selector } of elements.slice(0, 3)) {
      try {
        console.log(`[Zypher] Attempting to interact with element: ${selector}`);
        
        const result = await this.executeActionOnElement(selector, context);
        if (result) {
          return result;
        }
      } catch (error) {
        console.error(`[Zypher] Failed to interact with ${selector}:`, error);
      }
    }
    
    return null;
  }

  /**
   * Execute action on a specific element
   */
  private async executeActionOnElement(
    selector: string,
    context: { action: string; parameters: any }
  ): Promise<any> {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          {
            action: 'EXECUTE_ON_ELEMENT',
            selector,
            taskAction: context.action,
            parameters: context.parameters,
          },
          (response) => {
            if (chrome.runtime.lastError || !response?.success) {
              resolve(null);
              return;
            }
            resolve(response.result);
          }
        );
      });
    });
  }

  /**
   * Capture screenshot of current browser state
   */
  private async captureScreenshot(): Promise<string | null> {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.captureVisibleTab(
          { format: 'png' },
          (dataUrl) => {
            if (chrome.runtime.lastError) {
              console.error('[Zypher] Error capturing screenshot:', chrome.runtime.lastError);
              resolve(null);
              return;
            }
            resolve(dataUrl);
          }
        );
      });
    });
  }

  /**
   * Analyze screenshot using Claude's vision capabilities
   */
  private async analyzeScreenshotWithClaude(
    screenshotDataUrl: string,
    context: { action: string; parameters: any }
  ): Promise<{ suggestedElements: Array<{ description: string; location: string }> } | null> {
    try {
      // Convert data URL to base64 image data
      const base64Data = screenshotDataUrl.split(',')[1];
      
      const prompt = `Analyze this screenshot of a webpage. The user is trying to perform the following action:
Action: ${context.action}
Parameters: ${JSON.stringify(context.parameters, null, 2)}

Please identify any UI elements that could be used to perform this action. For each element, provide:
1. A clear description of the element
2. Its approximate location on the page (e.g., "top-right corner", "center of page", "left sidebar")

Provide your response as JSON:
{
  "suggestedElements": [
    {
      "description": "element description",
      "location": "position on page"
    }
  ]
}`;

      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 1024,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: base64Data,
              },
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
        }],
      });

      const response = message.content[0];
      if (response.type === 'text') {
        const result = this.parseJSONResponse(response.text);
        return result;
      }
      
      return null;
    } catch (error) {
      console.error('[Zypher] Error analyzing screenshot with Claude:', error);
      return null;
    }
  }

  /**
   * Interact with elements suggested by Claude's visual analysis
   */
  private async interactWithSuggestedElements(
    suggestedElements: Array<{ description: string; location: string }>,
    context: { action: string; parameters: any }
  ): Promise<any> {
    // Send the suggested elements to the content script to find and interact with them
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          {
            action: 'INTERACT_WITH_SUGGESTED_ELEMENTS',
            suggestedElements,
            taskAction: context.action,
            parameters: context.parameters,
          },
          (response) => {
            if (chrome.runtime.lastError || !response?.success) {
              resolve(null);
              return;
            }
            resolve(response.result);
          }
        );
      });
    });
  }

  /**
   * Inspect elements using Chrome DevTools-like approach
   */
  private async inspectElementsLikeDevTools(
    context: { action: string; parameters: any }
  ): Promise<Array<{ selector: string; properties: any }> | null> {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          resolve(null);
          return;
        }

        chrome.tabs.sendMessage(
          tabs[0].id,
          {
            action: 'INSPECT_ELEMENTS_DEVTOOLS',
            taskContext: context,
          },
          (response) => {
            if (chrome.runtime.lastError || !response?.success) {
              console.error('[Zypher] Error inspecting elements:', chrome.runtime.lastError);
              resolve(null);
              return;
            }
            resolve(response.elements);
          }
        );
      });
    });
  }

  /**
   * Interact with elements found through DevTools-like inspection
   */
  private async interactWithInspectedElements(
    inspectedElements: Array<{ selector: string; properties: any }>,
    context: { action: string; parameters: any }
  ): Promise<any> {
    // Try each inspected element
    for (const element of inspectedElements) {
      try {
        const result = await this.executeActionOnElement(element.selector, context);
        if (result) {
          return result;
        }
      } catch (error) {
        console.error(`[Zypher] Failed to interact with inspected element ${element.selector}:`, error);
      }
    }
    
    return null;
  }

  /**
   * Clear retry tracking for a task (useful for manual intervention)
   */
  clearRetryTracking(taskId: string): void {
    this.retryTracking.delete(taskId);
  }

  /**
   * Get retry information for a task
   */
  getRetryInfo(taskId: string): TaskRetryInfo | undefined {
    return this.retryTracking.get(taskId);
  }

  /**
   * Check if a task is currently stuck
   */
  isTaskStuck(taskId: string): boolean {
    const retryInfo = this.retryTracking.get(taskId);
    return retryInfo?.stuck || false;
  }
}

