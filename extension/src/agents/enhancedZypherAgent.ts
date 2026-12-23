import { ZypherAgent } from './zypherAgent';
import { MeetingAgent } from './meetingAgent';
import type { Email, CategorizedEmail } from '../types/email';
import type { MeetingIntent, MeetingSuggestion } from '../types/meeting';

/**
 * Enhanced Zypher Agent with Meeting Intelligence
 * Extends the base ZypherAgent with meeting detection and scheduling capabilities
 */
export class EnhancedZypherAgent extends ZypherAgent {
  private meetingAgent: MeetingAgent;

  constructor(apiKey: string, baseUrl?: string) {
    super(apiKey, baseUrl);
    this.meetingAgent = new MeetingAgent(apiKey, baseUrl);
  }

  /**
   * Initialize both agents
   */
  async initialize(): Promise<void> {
    await super.initialize();
    await this.meetingAgent.initialize();
    console.log('[EnhancedZypher] Agent initialized with meeting intelligence');
  }

  /**
   * Set the Claude model for both agents
   */
  setModel(model: string): void {
    super.setModel(model);
    this.meetingAgent.setModel(model);
    console.log('[EnhancedZypher] Model updated for both agents to:', model);
  }

  /**
   * Categorize email with meeting detection
   */
  async categorizeEmail(email: Email): Promise<CategorizedEmail> {
    // Get base categorization
    const categorized = await super.categorizeEmail(email);

    // Check for meeting intent
    const meetingIntent = await this.meetingAgent.detectMeetingIntent(email);

    if (meetingIntent && meetingIntent.confidence > 0.6) {
      // Add meeting-related information to categorized email
      categorized.hasMeetingIntent = true;
      categorized.meetingDetails = {
        intentType: meetingIntent.intentType,
        confidence: meetingIntent.confidence,
        suggestedTimes: meetingIntent.proposedTimes,
        agreedTime: meetingIntent.agreedTime,
      };

      // Update suggested actions based on meeting intent
      if (meetingIntent.intentType === 'REQUEST_MEETING') {
        categorized.suggestedActions.unshift('SCHEDULE_MEETING');
      } else if (meetingIntent.intentType === 'CONFIRM_TIME') {
        categorized.suggestedActions.unshift('SEND_ICS_INVITE');
      }

      // Upgrade priority if meeting is urgent
      if (
        meetingIntent.proposedTimes.length > 0 &&
        meetingIntent.proposedTimes[0] < new Date(Date.now() + 24 * 60 * 60 * 1000)
      ) {
        categorized.priority = 'HIGH';
      }
    }

    return categorized;
  }

  /**
   * Process meeting request and generate suggestions
   */
  async handleMeetingRequest(
    email: CategorizedEmail,
    checkCalendar: boolean = true
  ): Promise<{
    intent: MeetingIntent | null;
    suggestions: MeetingSuggestion | null;
    draftReply: string | null;
  }> {
    // Detect meeting intent if not already done
    let intent = email.meetingDetails
      ? ({
          emailId: email.id,
          intentType: email.meetingDetails.intentType as any,
          confidence: email.meetingDetails.confidence,
          proposedTimes: email.meetingDetails.suggestedTimes || [],
          agreedTime: email.meetingDetails.agreedTime,
          meetingType: 'UNKNOWN',
          duration: 60,
          topic: email.subject,
          participants: [email.from.email],
        } as MeetingIntent)
      : await this.meetingAgent.detectMeetingIntent(email);

    if (!intent) {
      return {
        intent: null,
        suggestions: null,
        draftReply: null,
      };
    }

    // Generate meeting suggestions
    const suggestions = await this.meetingAgent.generateMeetingSuggestions(
      intent,
      checkCalendar
    );

    // Draft reply email
    const draftReply = await this.meetingAgent.draftMeetingReply(email, suggestions);

    return {
      intent,
      suggestions,
      draftReply,
    };
  }

  /**
   * Create calendar invite for confirmed meetings
   */
  async createMeetingInvite(
    email: CategorizedEmail
  ): Promise<{ icsContent: string; fileName: string } | null> {
    const intent = await this.meetingAgent.detectMeetingIntent(email);

    if (!intent || !intent.agreedTime) {
      return null;
    }

    return await this.meetingAgent.createCalendarInvite(intent, email);
  }

  /**
   * Get the meeting agent instance for direct access
   */
  getMeetingAgent(): MeetingAgent {
    return this.meetingAgent;
  }
}

