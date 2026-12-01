import { useEffect, useRef, useState } from 'react';
import {
  FiAlertCircle,
  FiCpu,
  FiLoader,
  FiMessageSquare,
  FiSend,
  FiTrash2,
  FiUser,
} from 'react-icons/fi';
import Badge from '../common/Badge';
import Button from '../common/Button';
import { useLanguage } from '../../context/LanguageContext';
import { sendContextualChatMessage } from '../../services/aiService';

// Preserve conversation turns across tab switches while keeping sessions isolated per analysis
const chatSessions = new Map();
const MAX_CACHED_SESSIONS = 25;

const getSessionMessages = (sessionKey) => chatSessions.get(sessionKey) || [];

const setSessionMessages = (sessionKey, messages) => {
  if (!sessionKey) return;
  if (chatSessions.size >= MAX_CACHED_SESSIONS && !chatSessions.has(sessionKey)) {
    const oldestKey = chatSessions.keys().next().value;
    chatSessions.delete(oldestKey);
  }
  chatSessions.set(sessionKey, messages);
};

const ContextAiChat = ({
  contextType,
  recordId = null,
  analysisContext = null,
  weatherSummary = null,
  sessionKey = null,
}) => {
  const { language, t, tCrop, tStatus } = useLanguage();
  const effectiveKey =
    sessionKey ||
    `${contextType}:${recordId || analysisContext?.crop || 'live'}:${analysisContext?.diseaseName || analysisContext?.commonName || analysisContext?.status || 'default'}`;

  const [messages, setMessages] = useState(() => getSessionMessages(effectiveKey));
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    setMessages(getSessionMessages(effectiveKey));
    setChatError('');
  }, [effectiveKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, sending]);

  const starterQuestions =
    contextType === 'disease_detection'
      ? t('chat.diseaseStarters')
      : t('chat.plantStarters');

  const updateMessages = (nextList) => {
    setMessages(nextList);
    setSessionMessages(effectiveKey, nextList);
  };

  const handleSend = async (explicitText) => {
    const text = String(explicitText !== undefined ? explicitText : draft).trim();
    if (!text || sending) return;

    const priorTurns = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    const nextWithUser = [...messages, userMsg];
    updateMessages(nextWithUser);
    if (explicitText === undefined) {
      setDraft('');
    }
    setChatError('');
    setSending(true);

    try {
      const res = await sendContextualChatMessage({
        contextType,
        recordId,
        analysisContext,
        weatherSummary,
        message: text,
        messages: priorTurns,
        language,
      });

      const replyText = res?.data?.reply;
      if (!replyText) {
        throw new Error(t('chat.errorFallback'));
      }

      const assistantMsg = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: replyText,
        createdAt: res?.data?.generatedAt || new Date().toISOString(),
      };

      updateMessages([...nextWithUser, assistantMsg]);
    } catch (err) {
      setChatError(err?.message || t('chat.errorFallback'));
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleClear = () => {
    if (sending) return;
    updateMessages([]);
    setChatError('');
  };

  const contextLabel =
    contextType === 'disease_detection'
      ? `${tCrop(analysisContext?.crop)}${
          analysisContext?.diseaseName
            ? ` — ${analysisContext.diseaseName}`
            : analysisContext?.status
              ? ` — ${tStatus(analysisContext.status)}`
              : ''
        }`
      : `${tCrop(analysisContext?.crop)}${
          analysisContext?.commonName ? ` — ${analysisContext.commonName}` : ''
        }`;

  return (
    <div className="kv-chat-shell">
      <div className="kv-chat-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <FiMessageSquare size={16} color="var(--kv-primary)" />
            <strong style={{ fontSize: 14 }}>{t('chat.title')}</strong>
            <Badge variant="success">{contextLabel}</Badge>
          </div>
          <span style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
            {contextType === 'disease_detection'
              ? t('chat.subtitleDisease')
              : t('chat.subtitlePlant')}
          </span>
        </div>

        {messages.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={FiTrash2}
            disabled={sending}
            onClick={handleClear}
          >
            {t('chat.clearChat')}
          </Button>
        )}
      </div>

      <div className="kv-chat-messages" aria-live="polite">
        {messages.length === 0 ? (
          <div className="kv-chat-empty">
            <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)', marginBottom: 10 }}>
              {t('chat.emptyPrompt')}
            </p>
            {Array.isArray(starterQuestions) && starterQuestions.length > 0 && (
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--kv-text-muted)',
                    marginBottom: 8,
                    textTransform: 'uppercase',
                    letterSpacing: '0.03em',
                  }}
                >
                  {t('chat.starterTitle')}
                </div>
                <div className="kv-chat-starters">
                  {starterQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="kv-chat-starter-btn"
                      disabled={sending}
                      onClick={() => handleSend(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`kv-chat-row ${msg.role === 'user' ? 'user' : 'assistant'}`}
            >
              <div className="kv-chat-avatar" aria-hidden="true">
                {msg.role === 'user' ? <FiUser size={14} /> : <FiCpu size={14} />}
              </div>
              <div className={`kv-chat-bubble ${msg.role === 'user' ? 'user' : 'assistant'}`}>
                <div className="kv-chat-bubble-text">{msg.content}</div>
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="kv-chat-row assistant">
            <div className="kv-chat-avatar" aria-hidden="true">
              <FiCpu size={14} />
            </div>
            <div className="kv-chat-bubble assistant typing">
              <FiLoader size={14} className="kv-spin" />
              <span>{t('chat.sending')}</span>
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {chatError && (
        <div className="kv-alert kv-alert-danger" role="alert" style={{ padding: '8px 12px', fontSize: 12 }}>
          <FiAlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{chatError}</span>
        </div>
      )}

      <div className="kv-chat-composer">
        <textarea
          rows={2}
          className="kv-textarea kv-chat-input"
          placeholder={t('chat.placeholder')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={sending}
          maxLength={1500}
        />
        <div className="kv-chat-composer-footer">
          <span style={{ fontSize: 11, color: 'var(--kv-text-muted)' }}>
            {t('chat.enterHint')}
          </span>
          <Button
            type="button"
            variant="primary"
            size="sm"
            icon={FiSend}
            loading={sending}
            disabled={!draft.trim() || sending}
            onClick={() => handleSend()}
          >
            {t('chat.send')}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default ContextAiChat;
