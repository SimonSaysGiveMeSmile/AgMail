/**
 * Task Chatbot Component
 * Simple natural language input for creating automated tasks
 */

import React, { useState, useRef, useEffect } from 'react';
import { Send, Zap, Loader2 } from 'lucide-react';
import { NLPParser } from '../utils/nlpParser';
import { TaskConfigurator } from '../utils/taskConfigurator';
import type { Schedule } from '../types/schedule';

interface TaskChatbotProps {
  onTaskCreated: (schedule: Schedule) => void;
}

export const TaskChatbot: React.FC<TaskChatbotProps> = ({ onTaskCreated }) => {
  const [input, setInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  
  useEffect(() => {
    // Focus input on mount
    inputRef.current?.focus();
  }, []);

  // Clear feedback after 3 seconds
  useEffect(() => {
    if (feedback) {
      const timer = setTimeout(() => setFeedback(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [feedback]);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isProcessing) return;
    
    const userInput = input.trim();
    setInput('');
    setIsProcessing(true);
    setFeedback(null);
    
    console.log('[TaskChatbot] User input:', userInput);
    
    // Parse the input
    let parsedTask = NLPParser.parse(userInput);
    console.log('[TaskChatbot] Parsed task:', parsedTask);
    
    // Handle different confidence levels
    if (parsedTask.confidence === 0) {
      console.log('[TaskChatbot] Confidence is 0');
      setFeedback({
        type: 'error',
        message: "Couldn't understand that. Try something like: \"Scan inbox daily at 9 AM\""
      });
      setIsProcessing(false);
      return;
    }
    
    // Try to auto-complete with defaults if needed
    if (!NLPParser.isTaskComplete(parsedTask)) {
      parsedTask = NLPParser.autoCompleteTask(parsedTask);
    }
    
    // Check if task is now complete
    if (NLPParser.isTaskComplete(parsedTask)) {
      try {
        console.log('[TaskChatbot] Creating schedule from parsed task');
        const schedule = TaskConfigurator.createScheduleFromParsedTask(parsedTask);
        console.log('[TaskChatbot] Schedule created:', schedule);
        
        // Automatically create the task
        onTaskCreated(schedule);
        
        setFeedback({
          type: 'success',
          message: `Created: ${schedule.name}`
        });
      } catch (error) {
        console.error('[TaskChatbot] Error creating task:', error);
        setFeedback({
          type: 'error',
          message: 'Failed to create task. Please try again.'
        });
      }
    } else {
      // Task still incomplete
      const followUp = NLPParser.generateFollowUpQuestion(parsedTask);
      setFeedback({
        type: 'error',
        message: followUp || 'Please provide more details (action, frequency, time)'
      });
    }
    
    setIsProcessing(false);
  };
  
  const handleExampleClick = (example: string) => {
    setInput(example);
    inputRef.current?.focus();
  };

  const examples = [
    'Set up daily inbox scan at 9:00 AM',
    'Filter spam emails every hour',
    'Generate daily brief at 8:00 AM',
    'Categorize emails every 30 minutes',
  ];
  
  return (
    <div className="task-input-container">
      {/* Input Form */}
      <form className="task-input-form" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          className="task-input"
          placeholder="Describe what you want to automate..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isProcessing}
        />
        <button
          type="submit"
          className="task-send-button"
          disabled={!input.trim() || isProcessing}
        >
          {isProcessing ? <Loader2 size={20} className="spin" /> : <Send size={20} />}
        </button>
      </form>

      {/* Feedback Message */}
      {feedback && (
        <div className={`task-feedback task-feedback-${feedback.type}`}>
          {feedback.message}
        </div>
      )}

      {/* Example Suggestions */}
      <div className="task-examples">
        <span className="examples-label">Try:</span>
        {examples.map((example, i) => (
          <button
            key={i}
            className="example-chip"
            onClick={() => handleExampleClick(example)}
            disabled={isProcessing}
          >
            <Zap size={12} />
            {example}
          </button>
        ))}
      </div>
    </div>
  );
};
