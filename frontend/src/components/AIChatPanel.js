import React, { useState, useEffect, useRef } from 'react';
import { aiAPI } from '../services/api';
import AIMessageFormatter from './AIMessageFormatter';
import '../styles/AIMascot.css';

const SUBJECT_OPTIONS = [
  'General / Anything', 'Maths', 'Science', 'Physics', 'Chemistry', 'Biology',
  'Social Studies', 'English', 'Telugu', 'Hindi', 'Computer Basics', 'Coding & Tech', 'General Knowledge'
];

export default function AIChatPanel({ isOpen, onClose, initialData }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState('English');
  const [selectedSubject, setSelectedSubject] = useState('General / Anything');
  
  const [viewportStyle, setViewportStyle] = useState(null);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  // Set up initial greeting
  useEffect(() => {
    setMessages(prev => {
      if (prev.length > 0) return prev;
      return [
        {
          id: 'welcome',
          sender: 'assistant',
          text: `Hi there! I'm your LearnoQube AI Assistant! 🚀\n\nAsk me anything — school subjects, maths problems, coding, general knowledge, study tips, or translations in English, Telugu, or Hindi!\n\nWhat would you like to ask today?`,
          actions: true
        }
      ];
    });
  }, []);

  // Handle incoming global events to open chat with specific actions (e.g. summarize notes)
  useEffect(() => {
    const handleGlobalOpen = async (e) => {
      const { action, text, subject, materialId, attemptId } = e.detail || {};
      
      if (subject && SUBJECT_OPTIONS.includes(subject)) {
        setSelectedSubject(subject);
      }

      if (action === 'summarize') {
        setMessages(prev => [
          ...prev,
          {
            id: Date.now() + '-stud',
            sender: 'student',
            text: materialId 
              ? 'Can you summarize this study material notes for me?' 
              : 'Can you summarize these notes?'
          }
        ]);
        setLoading(true);
        try {
          const res = await aiAPI.summarize(materialId, text, 'summarize', selectedLanguage);
          setMessages(prev => [
            ...prev,
            {
              id: Date.now() + '-ai',
              sender: 'assistant',
              text: res.data.result || 'Here is the summary!'
            }
          ]);
        } catch (error) {
          const errMsg = error.response?.data?.error || 'Oh no, I encountered an error. Please try again.';
          setMessages(prev => [
            ...prev,
            {
              id: Date.now() + '-ai',
              sender: 'assistant',
              text: errMsg,
              isBlocked: error.response?.status === 400 && errMsg.includes("only help")
            }
          ]);
        } finally {
          setLoading(false);
        }
      } else if (action === 'translate') {
        setMessages(prev => [
          ...prev,
          {
            id: Date.now() + '-stud',
            sender: 'student',
            text: `Can you translate these notes into ${selectedLanguage}?`
          }
        ]);
        setLoading(true);
        try {
          const res = await aiAPI.summarize(materialId, text, 'translate', selectedLanguage);
          setMessages(prev => [
            ...prev,
            {
              id: Date.now() + '-ai',
              sender: 'assistant',
              text: res.data.result || 'Here is your translation!'
            }
          ]);
        } catch (error) {
          const errMsg = error.response?.data?.error || 'Oh no, I encountered an error. Please try again.';
          setMessages(prev => [
            ...prev,
            {
              id: Date.now() + '-ai',
              sender: 'assistant',
              text: errMsg,
              isBlocked: error.response?.status === 400 && errMsg.includes("only help")
            }
          ]);
        } finally {
          setLoading(false);
        }
      } else if (action === 'explain-quiz') {
        setMessages(prev => [
          ...prev,
          {
            id: Date.now() + '-stud',
            sender: 'student',
            text: 'I completed my quiz. Could you explain the questions I got wrong?'
          }
        ]);
        setLoading(true);
        try {
          const res = await aiAPI.explainAnswer(attemptId);
          setMessages(prev => [
            ...prev,
            {
              id: Date.now() + '-ai',
              sender: 'assistant',
              text: res.data.explanation || 'Here is the breakdown of your quiz attempt.'
            }
          ]);
        } catch (error) {
          setMessages(prev => [
            ...prev,
            {
              id: Date.now() + '-ai',
              sender: 'assistant',
              text: error.response?.data?.error || 'I could not retrieve the quiz attempts. Make sure you finished the attempt!'
            }
          ]);
        } finally {
          setLoading(false);
        }
      }
    };

    window.addEventListener('open-ai-chat', handleGlobalOpen);
    return () => window.removeEventListener('open-ai-chat', handleGlobalOpen);
  }, [selectedLanguage]);

  // Keep chat drawer synced to visual viewport on mobile browsers
  // (prevents browser toolbars and on-screen keyboards from hiding the input box)
  useEffect(() => {
    if (!isOpen) {
      setViewportStyle(null);
      return;
    }

    const isMobile = () =>
      window.innerWidth <= 768 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

    const prevBodyOverflow = document.body.style.overflow;
    if (isMobile()) {
      document.body.style.overflow = 'hidden';
    }

    const vv = window.visualViewport;
    if (!vv) {
      return () => {
        document.body.style.overflow = prevBodyOverflow;
      };
    }

    const updateViewport = () => {
      if (isMobile() || vv.height < window.innerHeight) {
        const nextTop = Math.max(0, Math.round(vv.offsetTop));
        const nextHeight = Math.round(vv.height);
        setViewportStyle((prev) => {
          if (prev && prev.top === `${nextTop}px` && prev.height === `${nextHeight}px`) {
            return prev;
          }
          return {
            top: `${nextTop}px`,
            height: `${nextHeight}px`,
            bottom: 'auto',
          };
        });
        if (document.activeElement === inputRef.current) {
          requestAnimationFrame(() => {
            messagesEndRef.current?.scrollIntoView({ block: 'end' });
          });
        }
      } else {
        setViewportStyle(null);
      }
    };

    updateViewport();
    vv.addEventListener('resize', updateViewport);
    vv.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);

    return () => {
      vv.removeEventListener('resize', updateViewport);
      vv.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
      document.body.style.overflow = prevBodyOverflow;
      setViewportStyle(null);
    };
  }, [isOpen]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSend = async (textToSend) => {
    const query = textToSend || input;
    if (!query.trim()) return;

    // Add user message
    const userMsg = {
      id: Date.now() + '-student',
      sender: 'student',
      text: query
    };

    setMessages(prev => [...prev, userMsg]);
    if (!textToSend) setInput('');
    setLoading(true);

    // Format chat history
    const history = messages
      .filter(m => m.id !== 'welcome')
      .map(m => ({
        role: m.sender === 'student' ? 'user' : 'assistant',
        content: m.text
      }));

    try {
      const formattedMessage = selectedSubject === 'General / Anything'
        ? query
        : `[Subject: ${selectedSubject}] ${query}`;

      const res = await aiAPI.chat(
        formattedMessage,
        history,
        selectedLanguage
      );

      setMessages(prev => [
        ...prev,
        {
          id: Date.now() + '-ai',
          sender: 'assistant',
          text: res.data.message,
          isBlocked: Boolean(res.data.offTopic)
        }
      ]);
    } catch (error) {
      console.error('Chat error:', error);
      const errMsg = error.response?.data?.error || 'Oops, connection issue! Please try again.';
      
      setMessages(prev => [
        ...prev,
        {
          id: Date.now() + '-ai',
          sender: 'assistant',
          text: errMsg,
          isBlocked: error.response?.status === 400 && errMsg.includes("only help")
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickAction = (action) => {
    let promptText = '';
    if (action === 'math') {
      setSelectedSubject('Maths');
      promptText = 'Solve 2x + 5 = 15 step-by-step';
    } else if (action === 'science') {
      setSelectedSubject('Science');
      promptText = 'Explain photosynthesis in simple terms';
    } else if (action === 'coding') {
      setSelectedSubject('Coding & Tech');
      promptText = 'How does an API work? Explain with a real-life example.';
    } else if (action === 'gk') {
      setSelectedSubject('General / Anything');
      promptText = 'How can I build a strong daily study habit?';
    }
    
    handleSend(promptText);
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="ai-chat-backdrop" onClick={onClose}></div>
      <div
        className="ai-chat-drawer"
        style={{
          transform: isOpen ? 'translateX(0)' : 'translateX(100%)',
          ...viewportStyle
        }}
      >
        
        {/* Drawer Header */}
        <div className="ai-chat-header">
          <div className="ai-chat-header-info">
            <img src="/assets/mascot.png" alt="Mascot" className="ai-chat-header-mascot" />
            <div>
              <h3 className="ai-chat-header-title">LearnoQube AI Assistant</h3>
              <span className="ai-chat-header-subtitle">Ask Anything • Online</span>
            </div>
          </div>
          <button className="ai-chat-close-btn" onClick={onClose} aria-label="Close Chat">
            ✕
          </button>
        </div>

        {/* Dynamic Language & Subject Controllers */}
        <div className="ai-chat-controls">
          <div className="ai-control-group">
            <label>Language</label>
            <select 
              value={selectedLanguage} 
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="ai-chat-select"
            >
              <option value="English">🇬🇧 English</option>
              <option value="Hindi">🇮🇳 Hindi / हिंदी</option>
              <option value="Telugu">🇮🇳 Telugu / తెలుగు</option>
            </select>
          </div>
          <div className="ai-control-group">
            <label>Topic</label>
            <select 
              value={selectedSubject} 
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="ai-chat-select"
            >
              {SUBJECT_OPTIONS.map(subj => (
                <option key={subj} value={subj}>{subj}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Chat Messages */}
        <div className="ai-chat-messages">
          {messages.map(msg => (
            <div 
              key={msg.id} 
              className={`ai-chat-bubble-wrapper ${msg.sender} ${msg.isBlocked ? 'blocked' : ''}`}
            >
              <div className={`ai-chat-bubble-avatar ${msg.sender}`}>
                {msg.sender === 'student' ? 'S' : <img src="/assets/mascot.png" alt="AI" />}
              </div>
              <div className="ai-chat-bubble-content">
                {msg.sender === 'assistant' ? (
                  <AIMessageFormatter text={msg.text} />
                ) : (
                  <div style={{ whiteSpace: 'pre-line' }}>{msg.text}</div>
                )}
                
                {/* Show Quick Action Buttons on Greeting */}
                {msg.actions && (
                  <div className="ai-quick-actions">
                    <button onClick={() => handleQuickAction('science')} className="ai-action-pill">
                      🌱 Explain Photosynthesis
                    </button>
                    <button onClick={() => handleQuickAction('math')} className="ai-action-pill">
                      📐 Solve a Maths Equation
                    </button>
                    <button onClick={() => handleQuickAction('coding')} className="ai-action-pill">
                      💻 How do APIs work?
                    </button>
                    <button onClick={() => handleQuickAction('gk')} className="ai-action-pill">
                      🎯 Daily Study Tips
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="ai-chat-bubble-wrapper assistant">
              <div className="ai-chat-bubble-avatar assistant">
                <img src="/assets/mascot.png" alt="AI Loading" />
              </div>
              <div className="ai-chat-bubble-content">
                <div className="ai-typing-indicator">
                  <div className="ai-typing-dot"></div>
                  <div className="ai-typing-dot"></div>
                  <div className="ai-typing-dot"></div>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Chat Input Footer */}
        <div className="ai-chat-footer">
          <form 
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="ai-chat-input-wrapper"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onFocus={() => {
                setTimeout(() => {
                  messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                }, 300);
              }}
              placeholder={selectedSubject === 'General / Anything' ? 'Ask me any question...' : `Ask anything about ${selectedSubject}...`}
              className="ai-chat-input"
              enterKeyHint="send"
              disabled={loading}
            />
            <button 
              type="submit" 
              className="ai-chat-send-btn"
              disabled={loading || !input.trim()}
            >
              🚀
            </button>
          </form>
        </div>

      </div>
    </>
  );
}
