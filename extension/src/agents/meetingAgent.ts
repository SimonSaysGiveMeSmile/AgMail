import Anthropic from '@anthropic-ai/sdk';
import { CONFIG, getCurrentClaudeModel } from '../utils/config';
import type { Email, CategorizedEmail } from '../types/email';
import type { MeetingIntent, MeetingSuggestion, CalendarEvent } from '../types/meeting';
import { generateICS } from '../utils/icsGenerator';
import { AutomationAgent } from './automationAgent';

/**
 * Meeting Agent
 * Detects meeting intentions, checks calendar availability, and generates meeting suggestions
 */
export class MeetingAgent {
  private client: Anthropic;
  private automationAgent: AutomationAgent;
  private model: string;

  constructor(apiKey: string, baseUrl?: string) {
    const effectiveBaseUrl = baseUrl?.trim() || 'https://api.anthropic.com';

    this.client = new Anthropic({
      apiKey,
      baseURL: effectiveBaseUrl,
      dangerouslyAllowBrowser: true,
      defaultHeaders: {
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    } as any);
    this.automationAgent = new AutomationAgent();
    this.model = CONFIG.CLAUDE_MODEL; // Initialize with default, will be updated
  }

  /**
   * Initialize the agent
   */
  async initialize(): Promise<void> {
    await this.automationAgent.initialize();
    // Load the current model from storage
    this.model = await getCurrentClaudeModel();
    console.log('[MeetingAgent] Agent initialized with model:', this.model);
  }

  /**
   * Set the Claude model to use for API calls
   */
  setModel(model: string): void {
    this.model = model;
    console.log('[MeetingAgent] Model updated to:', model);
  }

  /**
   * Parse JSON from text, handling markdown code fences
   */
  private parseJSONResponse(text: string): any {
    let cleanText = text.trim();

    if (cleanText.startsWith('```json')) {
      cleanText = cleanText.substring(7);
    } else if (cleanText.startsWith('```')) {
      cleanText = cleanText.substring(3);
    }

    if (cleanText.endsWith('```')) {
      cleanText = cleanText.substring(0, cleanText.length - 3);
    }

    cleanText = cleanText.trim();
    return JSON.parse(cleanText);
  }

  /**
   * Detect if an email contains a meeting intention
   */
  async detectMeetingIntent(email: Email | CategorizedEmail): Promise<MeetingIntent | null> {
    const prompt = `Analyze this email to determine if it contains an intention to schedule a meeting or event.

From: ${email.from.name} <${email.from.email}>
Subject: ${email.subject}
Body: ${email.body}

Look for:
- Explicit requests to meet, schedule, or set up a call
- Phrases like "let's meet", "can we schedule", "available for a call", etc.
- Discussion of times or availability
- Confirmed meeting times that were agreed upon

Provide a JSON response:
{
  "hasMeetingIntent": true/false,
  "intentType": "REQUEST_MEETING" | "CONFIRM_TIME" | "PROPOSE_TIMES" | "RESCHEDULE" | "NONE",
  "confidence": 0.0-1.0,
  "proposedTimes": ["ISO datetime string"] or [],
  "agreedTime": "ISO datetime string" or null,
  "meetingType": "IN_PERSON" | "VIDEO_CALL" | "PHONE_CALL" | "UNKNOWN",
  "duration": estimated minutes (e.g., 30, 60) or null,
  "topic": "brief meeting topic" or null,
  "participants": ["email1@example.com"] (extract from email)
}`;

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }],
      });

      const response = message.content[0];
      const result = response.type === 'text' ? this.parseJSONResponse(response.text) : null;

      if (!result || !result.hasMeetingIntent) {
        return null;
      }

      return {
        emailId: email.id,
        intentType: result.intentType,
        confidence: result.confidence,
        proposedTimes: result.proposedTimes.map((t: string) => new Date(t)),
        agreedTime: result.agreedTime ? new Date(result.agreedTime) : undefined,
        meetingType: result.meetingType,
        duration: result.duration || 60,
        topic: result.topic || email.subject,
        participants: result.participants || [email.from.email],
      };
    } catch (error) {
      console.error('[MeetingAgent] Error detecting meeting intent:', error);
      return this.fallbackDetection(email);
    }
  }

  /**
   * Fallback keyword-based meeting detection
   */
  private fallbackDetection(email: Email | CategorizedEmail): MeetingIntent | null {
    const text = `${email.subject} ${email.body}`.toLowerCase();
    const meetingKeywords = [
      'meet',
      'meeting',
      'schedule',
      'call',
      'coffee',
      'lunch',
      'dinner',
      'chat',
      'discuss',
      'available',
      'availability',
      'calendar',
      'appointment',
      'catch up',
      'sync',
      'zoom',
      'teams',
      'google meet',
    ];

    const hasMeetingKeyword = meetingKeywords.some((keyword) => text.includes(keyword));

    if (!hasMeetingKeyword) {
      return null;
    }

    // Determine intent type
    let intentType: MeetingIntent['intentType'] = 'REQUEST_MEETING';
    if (text.includes('confirm') || text.includes('confirmed')) {
      intentType = 'CONFIRM_TIME';
    } else if (text.includes('reschedule') || text.includes('change')) {
      intentType = 'RESCHEDULE';
    }

    return {
      emailId: email.id,
      intentType,
      confidence: 0.6,
      proposedTimes: [],
      meetingType: text.includes('zoom') || text.includes('meet') ? 'VIDEO_CALL' : 'UNKNOWN',
      duration: 60,
      topic: email.subject,
      participants: [email.from.email],
    };
  }

  /**
   * Open Google Calendar and extract availability
   */
  async checkCalendarAvailability(
    startDate: Date,
    endDate: Date
  ): Promise<CalendarEvent[]> {
    console.log('[MeetingAgent] Checking calendar availability...');

    try {
      // Navigate to Google Calendar
      await this.automationAgent.navigate('https://calendar.google.com');
      
      // Wait for calendar to load
      await this.delay(3000);

      // Extract calendar events from the page
      const events = await this.extractCalendarEvents(startDate, endDate);
      
      console.log(`[MeetingAgent] Found ${events.length} calendar events`);
      return events;
    } catch (error) {
      console.error('[MeetingAgent] Error checking calendar:', error);
      return [];
    }
  }

  /**
   * Extract calendar events from the Google Calendar page
   */
  private async extractCalendarEvents(
    _startDate: Date,
    _endDate: Date
  ): Promise<CalendarEvent[]> {
    // This is a simplified implementation
    // In production, you'd want to use Google Calendar API with OAuth
    const events: CalendarEvent[] = [];

    try {
      // Extract event elements from calendar
      const result = await this.automationAgent.executeAction({
        type: 'extract',
        selector: 'div[data-eventid]',
        description: 'Extract calendar events',
      });

      if (result.success && result.data) {
        // Parse extracted events
        for (const eventData of result.data) {
          // Parse event information
          // This would need to be customized based on actual calendar HTML structure
          events.push({
            id: eventData.id || '',
            title: eventData.text || 'Event',
            start: new Date(), // Parse from eventData
            end: new Date(), // Parse from eventData
            isAllDay: false,
          });
        }
      }
    } catch (error) {
      console.error('[MeetingAgent] Error extracting calendar events:', error);
    }

    return events;
  }

  /**
   * Find available time slots between existing calendar events
   */
  findAvailableSlots(
    existingEvents: CalendarEvent[],
    startDate: Date,
    endDate: Date,
    duration: number = 60,
    workingHoursStart: number = 8,
    workingHoursEnd: number = 17
  ): Date[] {
    const availableSlots: Date[] = [];
    const slotDuration = duration; // in minutes

    // Iterate through each day
    let currentDay = new Date(startDate);
    while (currentDay <= endDate) {
      // Skip weekends
      const dayOfWeek = currentDay.getDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        currentDay.setDate(currentDay.getDate() + 1);
        continue;
      }

      // Check each time slot during working hours
      for (let hour = workingHoursStart; hour < workingHoursEnd; hour++) {
        for (let minute = 0; minute < 60; minute += 30) {
          const slotStart = new Date(currentDay);
          slotStart.setHours(hour, minute, 0, 0);

          const slotEnd = new Date(slotStart);
          slotEnd.setMinutes(slotEnd.getMinutes() + slotDuration);

          // Check if slot end time exceeds working hours
          if (slotEnd.getHours() >= workingHoursEnd) {
            break;
          }

          // Check if slot conflicts with existing events
          const hasConflict = existingEvents.some((event) => {
            return (
              (slotStart >= event.start && slotStart < event.end) ||
              (slotEnd > event.start && slotEnd <= event.end) ||
              (slotStart <= event.start && slotEnd >= event.end)
            );
          });

          if (!hasConflict) {
            availableSlots.push(new Date(slotStart));
          }
        }
      }

      currentDay.setDate(currentDay.getDate() + 1);
    }

    return availableSlots;
  }

  /**
   * Generate meeting time suggestions based on calendar availability
   */
  async generateMeetingSuggestions(
    intent: MeetingIntent,
    checkCalendar: boolean = true
  ): Promise<MeetingSuggestion> {
    console.log('[MeetingAgent] Generating meeting suggestions...');

    let availableSlots: Date[] = [];

    if (checkCalendar) {
      // Check calendar for the next 7 days
      const startDate = new Date();
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + 7);

      const existingEvents = await this.checkCalendarAvailability(startDate, endDate);
      availableSlots = this.findAvailableSlots(
        existingEvents,
        startDate,
        endDate,
        intent.duration || 60,
        8, // 8 AM
        17 // 5 PM
      );
    } else {
      // Generate generic suggestions for next 7 days
      availableSlots = this.generateGenericSlots(7, intent.duration || 60);
    }

    // Select top 3-5 suggestions
    const suggestions = availableSlots.slice(0, 5);

    return {
      emailId: intent.emailId,
      suggestedTimes: suggestions,
      duration: intent.duration || 60,
      topic: intent.topic || 'Meeting',
      participants: intent.participants,
      meetingType: intent.meetingType,
      confidence: intent.confidence,
    };
  }

  /**
   * Generate generic time slots when calendar check is not possible
   */
  private generateGenericSlots(daysAhead: number, _duration: number): Date[] {
    const slots: Date[] = [];
    const now = new Date();

    for (let day = 1; day <= daysAhead; day++) {
      const date = new Date(now);
      date.setDate(date.getDate() + day);

      // Skip weekends
      const dayOfWeek = date.getDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        continue;
      }

      // Suggest times at 10 AM, 2 PM, and 4 PM
      const times = [10, 14, 16];
      for (const hour of times) {
        const slot = new Date(date);
        slot.setHours(hour, 0, 0, 0);
        slots.push(slot);
      }
    }

    return slots;
  }

  /**
   * Create a draft reply email with meeting suggestions
   */
  async draftMeetingReply(
    originalEmail: Email | CategorizedEmail,
    suggestions: MeetingSuggestion
  ): Promise<string> {
    const prompt = `Draft a professional email reply suggesting meeting times.

Original Email:
From: ${originalEmail.from.name} <${originalEmail.from.email}>
Subject: ${originalEmail.subject}
Body: ${originalEmail.body.substring(0, 500)}...

Meeting Suggestions:
${suggestions.suggestedTimes
  .map(
    (time, i) =>
      `${i + 1}. ${time.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })} at ${time.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })}`
  )
  .join('\n')}

Duration: ${suggestions.duration} minutes
Meeting Type: ${suggestions.meetingType}

Draft a warm, professional reply that:
1. Acknowledges their request
2. Suggests the available times
3. Asks them to pick a time that works best
4. Mentions the duration
5. Is concise and friendly

Return only the email body text, no subject line.`;

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }],
      });

      const response = message.content[0];
      return response.type === 'text' ? response.text : '';
    } catch (error) {
      console.error('[MeetingAgent] Error drafting reply:', error);
      return this.generateFallbackReply(originalEmail, suggestions);
    }
  }

  /**
   * Generate fallback meeting reply
   */
  private generateFallbackReply(
    originalEmail: Email | CategorizedEmail,
    suggestions: MeetingSuggestion
  ): string {
    const timeList = suggestions.suggestedTimes
      .map(
        (time, i) =>
          `${i + 1}. ${time.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })} at ${time.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          })}`
      )
      .join('\n');

    return `Hi ${originalEmail.from.name},

Thank you for reaching out! I'd be happy to meet with you.

Here are some times that work for me:

${timeList}

Each slot is ${suggestions.duration} minutes. Please let me know which time works best for you, and I'll send over a calendar invite.

Looking forward to connecting!

Best regards`;
  }

  /**
   * Generate ICS calendar invite
   */
  generateICSInvite(
    meetingTime: Date,
    duration: number,
    topic: string,
    participants: string[],
    description?: string,
    location?: string
  ): string {
    const endTime = new Date(meetingTime);
    endTime.setMinutes(endTime.getMinutes() + duration);

    return generateICS({
      title: topic,
      start: meetingTime,
      end: endTime,
      description: description || `Meeting: ${topic}`,
      location: location || '',
      attendees: participants,
      organizer: 'me@example.com', // This should be replaced with actual user email
    });
  }

  /**
   * Create calendar invite attachment for confirmed meetings
   */
  async createCalendarInvite(
    intent: MeetingIntent,
    originalEmail: Email | CategorizedEmail
  ): Promise<{ icsContent: string; fileName: string }> {
    if (!intent.agreedTime) {
      throw new Error('No agreed meeting time found');
    }

    const icsContent = this.generateICSInvite(
      intent.agreedTime,
      intent.duration || 60,
      intent.topic || originalEmail.subject,
      intent.participants,
      `Meeting requested by ${originalEmail.from.name}`,
      intent.meetingType === 'VIDEO_CALL' ? 'Google Meet / Zoom' : ''
    );

    const fileName = `meeting-${intent.agreedTime.getTime()}.ics`;

    return {
      icsContent,
      fileName,
    };
  }

  /**
   * Helper delay function
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

