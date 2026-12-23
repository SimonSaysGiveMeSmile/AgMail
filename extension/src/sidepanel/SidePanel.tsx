import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Send,
  Settings,
  Loader2,
  Bot,
  User,
  Home,
  Code,
  AlertCircle,
  CheckCircle,
  Zap,
  StopCircle,
  Moon,
  Sun,
  FileText,
  ListTodo,
  File,
  Settings2,
  Menu,
  X,
} from 'lucide-react';
import './sidepanel.css';
import MailboxPanel from './MailboxPanel';
import { CONFIG } from '../utils/config';
import { initializeTheme, saveThemePreference, getEffectiveThemeMode, type ThemeMode } from '../utils/theme';
import { StorageService } from '../utils/storage';

const CONNECTION_ERROR_REGEX = /(Receiving end does not exist|Could not establish connection)/i;
const MAX_CONNECTION_ATTEMPTS = 3;
const CONNECTION_RETRY_DELAY_MS = 800;

const wait = (duration: number) => new Promise<void>((resolve) => setTimeout(resolve, duration));

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  status?: 'pending' | 'running' | 'completed' | 'error';
  actions?: ActionLog[];
}

interface ActionLog {
  type: string;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  timestamp: Date;
}

interface AgentStatus {
  isRunning: boolean;
  currentTask?: string;
  progress?: number;
}

const SidePanel: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [agentStatus, setAgentStatus] = useState<AgentStatus>({ isRunning: false });
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');

  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [thoughtProcess, setThoughtProcess] = useState<string>('');
  const [showShortcutsMenu, setShowShortcutsMenu] = useState<boolean>(false);
  const [workflowState, setWorkflowState] = useState<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Initialize theme
    initializeTheme().then(({ mode }) => {
      setThemeMode(mode);
    });


    // Check for API key
    const checkApiKey = async () => {
      const keys = await StorageService.getApiKeys();
      setHasApiKey(Boolean(keys?.anthropicApiKey?.trim()));
    };
    void checkApiKey();

    // Load chat history from storage
    loadChatHistory();

    // Set up message listener for agent updates
    chrome.runtime.onMessage.addListener(handleAgentMessage);

    // Set up storage change listener for theme synchronization
    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
      if (areaName === 'local' && changes[CONFIG.STORAGE_KEYS.API_KEYS]) void checkApiKey();
      if (areaName === 'local' && changes.theme_mode) {
        const newPreference = changes.theme_mode.newValue as ThemeMode;

        const mode = getEffectiveThemeMode(newPreference);
        setThemeMode(mode);
        // Re-apply theme
        (async () => {
          const themeUtils = await import('../utils/theme');
          const accentColor = await themeUtils.getColorPreset();
          const colors = themeUtils.generateThemeColors(mode, accentColor);
          themeUtils.applyTheme(colors, mode);
          // Extension icon update is handled by background script via storage listener
        })();
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);

    // Focus input on mount
    inputRef.current?.focus();

    return () => {
      chrome.runtime.onMessage.removeListener(handleAgentMessage);
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  useEffect(() => {
    // Scroll to bottom when messages change
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const loadChatHistory = async () => {
    try {
      const result = await chrome.storage.local.get('chatHistory');
      if (result.chatHistory) {
        const hydratedHistory = result.chatHistory.map((msg: any) => ({
          ...msg,
          timestamp: new Date(msg.timestamp),
          actions: msg.actions?.map((action: any) => ({
            ...action,
            timestamp: new Date(action.timestamp)
          }))
        }));
        setMessages(hydratedHistory);
      } else {
        // Add welcome message
        setMessages([
          {
            id: 'welcome',
            role: 'system',
            content:
              '👋 Welcome to AgMail AI Agent! I can help you automate email tasks, search for information, and perform actions on web pages. Try asking me to:\n\n• "Scan my inbox and categorize emails"\n• "Find all unread emails from this week"\n• "Draft a reply to the latest email"\n• "Archive all promotional emails"',
            timestamp: new Date(),
            status: 'completed',
          },
        ]);
      }
    } catch (error) {
      console.error('Error loading chat history:', error);
    }
  };

  const saveChatHistory = async (newMessages: Message[]) => {
    try {
      await chrome.storage.local.set({ chatHistory: newMessages });
    } catch (error) {
      console.error('Error saving chat history:', error);
    }
  };

  const handleAgentMessage = (
    message: any,
    _sender: chrome.runtime.MessageSender,
    _sendResponse: (response?: any) => void
  ) => {
    if (message.type === 'THOUGHT_PROCESS') {
      setThoughtProcess(message.content);
    } else if (message.type === 'AGENT_STATUS_UPDATE') {
      setAgentStatus(message.status);
    } else if (message.type === 'AGENT_ACTION_UPDATE') {
      // Update the last assistant message with action logs
      setMessages((prev) => {
        const updated = [...prev];
        const lastAssistantIdx = updated
          .map((m, i) => (m.role === 'assistant' ? i : -1))
          .filter((i) => i !== -1)
          .pop();

        if (lastAssistantIdx !== undefined) {
          const lastMessage = updated[lastAssistantIdx];
          updated[lastAssistantIdx] = {
            ...lastMessage,
            actions: message.actions,
            status: message.status,
          };
        }
        return updated;
      });
    } else if (message.type === 'AGENT_MESSAGE') {
      // Add new message from agent
      const newMessage: Message = {
        id: Date.now().toString(),
        role: 'assistant',
        content: message.content,
        timestamp: new Date(),
        status: 'completed',
      };
      setMessages((prev) => {
        const updated = [...prev, newMessage];
        saveChatHistory(updated);
        return updated;
      });
      setIsLoading(false);
    } else if (message.type === 'API_KEY_WORKFLOW_MESSAGE') {
      // Add workflow progress message
      const workflowMessage: Message = {
        id: `workflow-${Date.now()}`,
        role: 'system',
        content: message.content,
        timestamp: new Date(),
        status: 'completed',
      };
      setMessages((prev) => {
        const updated = [...prev, workflowMessage];
        saveChatHistory(updated);
        return updated;
      });
    } else if (message.type === 'API_KEY_WORKFLOW_UPDATE') {
      // Update workflow status display
      const state = message.state;
      setWorkflowState(state); // Store workflow state for manual confirmation
      
      if (state && state.steps) {
        // Create or update workflow status message
        const workflowStatusMessage: Message = {
          id: 'workflow-status',
          role: 'system',
          content: `**API Key Setup Progress:**\n\n${state.steps
            .map((step: any) => {
              const icon =
                step.status === 'completed'
                  ? '✅'
                  : step.status === 'in_progress'
                  ? '⏳'
                  : step.status === 'waiting'
                  ? '⏸️'
                  : step.status === 'error'
                  ? '❌'
                  : '⏺️';
              return `${icon} ${step.description}`;
            })
            .join('\n')}`,
          timestamp: new Date(),
          status: state.isComplete ? 'completed' : 'running',
        };

        setMessages((prev) => {
          const updated = [...prev];
          const existingIdx = updated.findIndex((m) => m.id === 'workflow-status');
          if (existingIdx !== -1) {
            updated[existingIdx] = workflowStatusMessage;
          } else {
            updated.push(workflowStatusMessage);
          }
          saveChatHistory(updated);
          return updated;
        });
      }
    }
  };

  const sendAgentTaskWithRetries = async (task: string) => {
    const payload = { action: 'AGENT_TASK', task };
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= MAX_CONNECTION_ATTEMPTS; attempt++) {
      try {
        return await chrome.runtime.sendMessage(payload);
      } catch (error) {
        lastError = error;
        const errorMessage = error instanceof Error ? error.message : String(error);
        const isConnectionIssue = CONNECTION_ERROR_REGEX.test(errorMessage);

        if (!isConnectionIssue || attempt === MAX_CONNECTION_ATTEMPTS) {
          throw error;
        }

        await wait(CONNECTION_RETRY_DELAY_MS);
      }
    }

    throw lastError ?? new Error('Failed to send agent task.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || isLoading) return;

    if (!hasApiKey) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: prompt,
      timestamp: new Date(),
    };

    const updatedMessages = [...messages, userMessage];
    setMessages(updatedMessages);
    saveChatHistory(updatedMessages);
    setInput('');
    setIsLoading(true);

    try {
      const response = await sendAgentTaskWithRetries(prompt);

      if (response.success) {
        // Agent will send updates via message listener
      } else {
        // Add error message
        const errorMessage: Message = {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `Error: ${response.error || 'Failed to process your request'}`,
          timestamp: new Date(),
          status: 'error',
        };
        const withError = [...updatedMessages, errorMessage];
        setMessages(withError);
        saveChatHistory(withError);
        setIsLoading(false);
      }
    } catch (error) {
      console.error('Error sending message:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
        timestamp: new Date(),
        status: 'error',
      };
      const withError = [...updatedMessages, errorMessage];
      setMessages(withError);
      saveChatHistory(withError);
      setIsLoading(false);
    }
  };

  const handleStop = async () => {
    try {
      await chrome.runtime.sendMessage({ action: 'STOP_AGENT' });
      setIsLoading(false);
      setAgentStatus({ isRunning: false });
    } catch (error) {
      console.error('Error stopping agent:', error);
    }
  };

  const openOptions = () => {
    chrome.runtime.openOptionsPage();
  };

  const clearHistory = async () => {
    if (confirm('Are you sure you want to clear the chat history?')) {
      setMessages([]);
      await chrome.storage.local.remove('chatHistory');
    }
  };

  const toggleTheme = async () => {
    const newPreference: ThemeMode = themeMode === 'dark' ? 'light' : 'dark';
    await saveThemePreference(newPreference);
    const mode = getEffectiveThemeMode(newPreference);
    setThemeMode(mode);
    const themeUtils = await import('../utils/theme');
    const accentColor = await themeUtils.getColorPreset();
    const colors = themeUtils.generateThemeColors(mode, accentColor);
    themeUtils.applyTheme(colors, mode);
    // Extension icon update is handled by background script via storage listener
  };

  const handleShortcutClick = (shortcut: string) => {
    setShowShortcutsMenu(false);
    // Set the input field with the shortcut command
    let command = '';
    switch (shortcut) {
      case 'daily-summary':
        command = 'Generate my daily email summary';
        break;
      case 'daily-todo':
        command = 'Show my daily to-do list from emails';
        break;
      case 'templates':
        command = 'Show available email templates';
        break;
      case 'automation':
        command = 'Show automation and customization options';
        break;
    }
    if (command) {
      setInput(command);
      inputRef.current?.focus();
    }
  };

  const handleReturnHome = () => {
    setShowShortcutsMenu(false);
  };

  const handleConfirmLogin = async () => {
    try {
      await chrome.runtime.sendMessage({ action: 'CONFIRM_LOGIN' });
      // Clear the workflow state to hide the button
      setWorkflowState((prev: any) => prev ? { ...prev, canManuallyConfirm: false } : null);
    } catch (error) {
      console.error('Error confirming login:', error);
    }
  };

  const renderMessage = (message: Message) => {
    const isUser = message.role === 'user';
    const isSystem = message.role === 'system';

    return (
      <div
        key={message.id}
        className={`message ${isUser ? 'user-message' : isSystem ? 'system-message' : 'assistant-message'}`}
      >
        <div className="message-header">
          <div className="message-avatar">
            {isUser ? <User size={18} /> : isSystem ? (themeMode === 'dark' ? <Code size={18} /> : <Home size={18} />) : <Bot size={18} />}
          </div>
          <div className="message-info">
            <span className="message-role">
              {isUser ? 'You' : isSystem ? 'System' : 'AgMail Agent'}
            </span>
            <span className="message-time">
              {message.timestamp.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
          {message.status && (
            <div className={`message-status status-${message.status}`}>
              {message.status === 'completed' && <CheckCircle size={16} />}
              {message.status === 'running' && <Loader2 size={16} className="spin" />}
              {message.status === 'error' && <AlertCircle size={16} />}
            </div>
          )}
        </div>
        <div className="message-content">{message.content}</div>
        {message.actions && message.actions.length > 0 && (
          <div className="message-actions">
            <div className="actions-title">Actions:</div>
            {message.actions.map((action, idx) => (
              <div key={idx} className={`action-item action-${action.status}`}>
                <div className="action-icon">
                  {action.status === 'completed' && <CheckCircle size={14} />}
                  {action.status === 'running' && <Loader2 size={14} className="spin" />}
                  {action.status === 'error' && <AlertCircle size={14} />}
                  {action.status === 'pending' && <Zap size={14} />}
                </div>
                <div className="action-description">{action.description}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="sidepanel-container">
      {/* Header */}
      <div className="sidepanel-header">
        <div className="header-content">
          <img src={chrome.runtime.getURL('icons/image.svg')} alt="" className="header-icon" />
          <div className="header-title">
            <h1>AgMail</h1>
          </div>
        </div>
        <div className="header-actions">
          <button className="icon-button theme-toggle" onClick={toggleTheme} title="Toggle theme">
            {themeMode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {hasApiKey && <button className="icon-button" onClick={clearHistory} title="Clear history">
            <AlertCircle size={20} />
          </button>}
          <button className="icon-button" onClick={openOptions} title="Settings">
            <Settings size={20} />
          </button>
        </div>
      </div>

      {hasApiKey === null ? <div role="status">Loading AgMail…</div> : !hasApiKey ? (
        <MailboxPanel />
      ) : (
      <>
      {/* Messages */}
      <div className="messages-container">
        {messages.map((message) => renderMessage(message))}
        {isLoading && !agentStatus.isRunning && (
          <div className="message assistant-message">
            <div className="message-header">
              <div className="message-avatar">
                <Bot size={18} />
              </div>
              <div className="message-info">
                <span className="message-role">AgMail Agent</span>
              </div>
            </div>
            <div className="message-content">
              <Loader2 size={18} className="spin" style={{ display: 'inline-block' }} />
              <span style={{ marginLeft: '8px' }}>Thinking...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Shortcuts Menu Overlay */}
      {showShortcutsMenu && (
        <div className="shortcuts-overlay" onClick={handleReturnHome}>
          <div className="shortcuts-menu" onClick={(e) => e.stopPropagation()}>
            <div className="shortcuts-header">
              <h2>Quick Shortcuts</h2>
              <button className="shortcuts-close" onClick={handleReturnHome}>
                <X size={20} />
              </button>
            </div>
            <div className="shortcuts-grid">
              <button
                className="shortcut-item"
                onClick={() => handleShortcutClick('daily-summary')}
              >
                <div className="shortcut-icon">
                  <FileText size={24} />
                </div>
                <div className="shortcut-content">
                  <h3>Daily Summary</h3>
                  <p>Get a summary of your emails</p>
                </div>
              </button>
              <button
                className="shortcut-item"
                onClick={() => handleShortcutClick('daily-todo')}
              >
                <div className="shortcut-icon">
                  <ListTodo size={24} />
                </div>
                <div className="shortcut-content">
                  <h3>Daily To-Do List</h3>
                  <p>View tasks from your emails</p>
                </div>
              </button>
              <button
                className="shortcut-item"
                onClick={() => handleShortcutClick('templates')}
              >
                <div className="shortcut-icon">
                  <File size={24} />
                </div>
                <div className="shortcut-content">
                  <h3>Templates</h3>
                  <p>Access email templates</p>
                </div>
              </button>
              <button
                className="shortcut-item"
                onClick={() => handleShortcutClick('automation')}
              >
                <div className="shortcut-icon">
                  <Settings2 size={24} />
                </div>
                <div className="shortcut-content">
                  <h3>Automation & Customization</h3>
                  <p>Configure automation settings</p>
                </div>
              </button>
            </div>
            <div className="shortcuts-footer">
              <button className="return-home-button" onClick={handleReturnHome}>
                <Home size={18} />
                Return to Chat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Input */}
      <div className="input-container">
        {agentStatus.isRunning && (
          <button className="stop-button" onClick={handleStop}>
            <StopCircle size={18} />
            Stop Agent
          </button>
        )}
        {workflowState?.canManuallyConfirm && (
          <div className="confirm-login-banner">
            <div className="confirm-login-content">
              <AlertCircle size={18} />
              <span>Having trouble detecting login?</span>
            </div>
            <button className="confirm-login-button" onClick={handleConfirmLogin}>
              <CheckCircle size={16} />
              I'm Logged In
            </button>
          </div>
        )}
        {thoughtProcess && (
          <div className="thought-process">
            <Bot size={14} />
            <span className="thought-text">{thoughtProcess}</span>
          </div>
        )}
        <button
          className="shortcuts-button"
          onClick={() => setShowShortcutsMenu(true)}
          title="Open shortcuts menu"
        >
          <Menu size={20} />
          Shortcuts
        </button>
        <form onSubmit={handleSubmit} className="input-form">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask AgMail to help you with email tasks..."
            className="input-field"
            disabled={isLoading}
          />
          <button
            type="submit"
            className="send-button"
            disabled={isLoading || !input.trim()}
          >
            {isLoading ? <Loader2 size={20} className="spin" /> : <Send size={20} />}
          </button>
        </form>
      </div>
      </>
      )}
    </div>
  );
};

// Mount the app
const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(<SidePanel />);
}

