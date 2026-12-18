import { useCallback, useEffect, useState } from 'react';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiCheckCircle,
  FiCloud,
  FiCpu,
  FiDatabase,
  FiEye,
  FiEyeOff,
  FiKey,
  FiLoader,
  FiRefreshCw,
  FiSave,
  FiServer,
  FiShield,
  FiTrash2,
  FiX,
} from 'react-icons/fi';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  fetchSystemSettings,
  removeCustomGeminiKey,
  testActiveGeminiKey,
  updateSystemSettings,
} from '../../services/settingsService';
import Badge from '../common/Badge';
import Button from '../common/Button';
import ConfirmModal from '../common/ConfirmModal';

const formatUptime = (seconds, unavailable = 'Unavailable') => {
  if (typeof seconds !== 'number' || seconds < 0) return unavailable;
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ${seconds % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
};

const formatKeyPoolHealth = (poolStatus, t) => {
  if (!poolStatus || !poolStatus.configured || poolStatus.status === 'NOT_CONFIGURED') {
    return { variant: 'warning', label: t('settings.notConfigured') };
  }
  const s = poolStatus.status;
  if (s === 'HEALTHY') return { variant: 'success', label: t('settings.statusVerified') };
  if (s === 'READY' || s === 'COOLDOWN_EXPIRED') {
    return { variant: 'info', label: t('settings.configured') };
  }
  if (s === 'QUOTA_EXCEEDED') {
    const sec = Math.max(1, Math.ceil((poolStatus.cooldownRemainingMs || 0) / 1000));
    return {
      variant: 'warning',
      label: `${t('settings.statusQuotaExceeded')}${sec ? ` (${sec}s)` : ''}`,
    };
  }
  if (s === 'TIMED_OUT') {
    return { variant: 'warning', label: t('settings.statusTimedOut') };
  }
  if (s === 'INVALID_CREDENTIALS' || s === 'DECRYPTION_FAILED') {
    return { variant: 'danger', label: t('settings.statusInvalidKey') };
  }
  return { variant: 'warning', label: t('settings.statusUnavailable') };
};

const resolveGeminiStatusPresentation = ({
  t,
  testingKey,
  hasActiveKey,
  testResult,
  testErrorMeta,
}) => {
  if (testingKey) {
    return { variant: 'neutral', label: t('settings.statusTesting'), icon: FiLoader };
  }
  if (testResult?.connected && testResult?.generationVerified) {
    return {
      variant: 'success',
      label: `${t('settings.statusVerified')} (${testResult.latencyMs} ms)`,
      icon: FiCheckCircle,
    };
  }
  if (testErrorMeta) {
    const code = testErrorMeta.code;
    if (code === 'AI_UNAVAILABLE' || code === 'AI_PROVIDER_ERROR') {
      return { variant: 'warning', label: t('settings.statusUnavailable'), icon: FiAlertTriangle };
    }
    if (
      code === 'AI_AUTH_ERROR' ||
      code === 'AI_PERMISSION_DENIED' ||
      code === 'INVALID_API_KEY' ||
      code === 'DECRYPTION_FAILED'
    ) {
      return { variant: 'danger', label: t('settings.statusInvalidKey'), icon: FiAlertCircle };
    }
    if (code === 'AI_MODEL_UNAVAILABLE' || code === 'UNSUPPORTED_MODEL') {
      return { variant: 'danger', label: t('settings.statusModelUnavailable'), icon: FiAlertTriangle };
    }
    if (code === 'AI_RATE_LIMIT') {
      return { variant: 'warning', label: t('settings.statusQuotaExceeded'), icon: FiAlertTriangle };
    }
    if (code === 'AI_TIMEOUT' || code === 'CLIENT_TIMEOUT') {
      return { variant: 'warning', label: t('settings.statusTimedOut'), icon: FiAlertTriangle };
    }
    if (code === 'AI_NOT_CONFIGURED') {
      return { variant: 'warning', label: t('settings.statusNotConfigured'), icon: FiAlertTriangle };
    }
    return { variant: 'danger', label: t('settings.offline'), icon: FiAlertCircle };
  }
  if (!hasActiveKey) {
    return { variant: 'warning', label: t('settings.statusNotConfigured'), icon: FiAlertTriangle };
  }
  return { variant: 'neutral', label: t('settings.statusReadyToTest'), icon: FiCpu };
};

const SystemSettingsModal = ({ isOpen, onClose, apiHealth, onRefreshHealth }) => {
  const { showToast } = useToast();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [settingsData, setSettingsData] = useState(null);

  const [selectedProvider, setSelectedProvider] = useState('google-gemini');
  const [autoModelSelection, setAutoModelSelection] = useState(true);
  const [selectedModel, setSelectedModel] = useState('auto');
  const [customKeyInput, setCustomKeyInput] = useState('');
  const [showCustomKey, setShowCustomKey] = useState(false);

  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testErrorMeta, setTestErrorMeta] = useState(null);

  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveError, setSaveError] = useState('');

  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [removingKey, setRemovingKey] = useState(false);

  const loadSettings = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError('');

    try {
      const [settingsRes] = await Promise.all([
        fetchSystemSettings({ refresh: isManualRefresh }),
        isManualRefresh && onRefreshHealth ? onRefreshHealth() : Promise.resolve(),
      ]);

      const data = settingsRes?.data || null;
      setSettingsData(data);
      if (data?.userSettings) {
        setSelectedProvider(data.userSettings.provider || 'google-gemini');
        setAutoModelSelection(data.userSettings.autoModelSelection !== false);
        setSelectedModel(
          data.userSettings.selectedModel ||
            (data.userSettings.autoModelSelection !== false
              ? 'auto'
              : data.gemini?.backendDefaultModel || 'gemini-3.5-flash')
        );
      }
    } catch (err) {
      setLoadError(err.message || 'Unable to load system status and LLM settings.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onRefreshHealth]);

  useEffect(() => {
    if (!isOpen) {
      setCustomKeyInput('');
      setShowCustomKey(false);
      setTestResult(null);
      setTestErrorMeta(null);
      setSaveSuccessMsg('');
      setSaveError('');
      return undefined;
    }

    loadSettings(false);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, loadSettings]);

  const busy = loading || refreshing || testingKey || saving || removingKey;

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !busy && !confirmRemoveOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, busy, confirmRemoveOpen, onClose]);

  if (!isOpen) return null;

  const handleTestKey = async (keyTarget = 'auto') => {
    if (testingKey) return;
    setTestingKey(true);
    setTestResult(null);
    setTestErrorMeta(null);
    setSaveSuccessMsg('');

    try {
      const trimmed = customKeyInput.trim();
      const res = await testActiveGeminiKey({
        apiKey: keyTarget === 'auto' && trimmed ? trimmed : undefined,
        model: selectedModel !== 'auto' ? selectedModel : undefined,
        keyTarget: trimmed && keyTarget === 'auto' ? 'auto' : keyTarget,
      });
      setTestResult(res?.data || null);
    } catch (err) {
      const errDetails = err.data?.error || {};
      setTestErrorMeta({
        message: err.message || 'Gemini connection test failed.',
        code: err.code || errDetails.code || 'AI_SERVICE_ERROR',
        errorCategory: errDetails.errorCategory || null,
        testedModel: errDetails.testedModel || (selectedModel !== 'auto' ? selectedModel : null),
        keySource: errDetails.keySource || null,
      });
    } finally {
      fetchSystemSettings()
        .then((fresh) => {
          if (fresh?.data) setSettingsData(fresh.data);
        })
        .catch(() => {});
      setTestingKey(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaveError('');
    setSaveSuccessMsg('');

    const trimmedKey = customKeyInput.trim();
    if (trimmedKey && (trimmedKey.length < 16 || /\s/.test(trimmedKey))) {
      setSaveError('Gemini API key must be at least 16 characters with no spaces.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        provider: selectedProvider,
        autoModelSelection,
        model: selectedModel === 'auto' ? null : selectedModel,
      };
      if (trimmedKey) {
        payload.customGeminiKey = trimmedKey;
      }

      const res = await updateSystemSettings(payload);
      const refreshedRes = await fetchSystemSettings({ refresh: true }).catch(() => res);
      const updated = refreshedRes?.data || res?.data || settingsData;
      setSettingsData(updated);
      if (updated?.userSettings) {
        setAutoModelSelection(updated.userSettings.autoModelSelection !== false);
        setSelectedModel(
          updated.userSettings.selectedModel ||
            (updated.userSettings.autoModelSelection !== false
              ? 'auto'
              : updated.userSettings.effectiveModel || 'gemini-3.5-flash')
        );
      }
      setCustomKeyInput('');
      setShowCustomKey(false);
      setTestResult(null);
      setTestErrorMeta(null);
      if (onRefreshHealth) {
        onRefreshHealth().catch(() => {});
      }

      const successText = trimmedKey
        ? `Backup Gemini API key encrypted and saved (${updated?.userSettings?.maskedCustomKey || 'Active'}).`
        : updated?.userSettings?.autoModelSelection !== false
          ? 'Automatic Gemini model selection & settings saved.'
          : `Preferred Gemini model saved (${updated?.userSettings?.effectiveModel || selectedModel}).`;
      setSaveSuccessMsg(successText);
    } catch (err) {
      const msg = err.message || 'Unable to save settings.';
      setSaveError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemoveKey = async () => {
    if (removingKey) return;
    setRemovingKey(true);
    setSaveError('');
    setSaveSuccessMsg('');

    try {
      const res = await removeCustomGeminiKey();
      const refreshedRes = await fetchSystemSettings({ refresh: true }).catch(() => res);
      setSettingsData(refreshedRes?.data || res?.data || settingsData);
      setCustomKeyInput('');
      setTestResult(null);
      setTestErrorMeta(null);
      setConfirmRemoveOpen(false);
      setSaveSuccessMsg('Personal custom key removed. Account reverted to backend default key.');
      if (onRefreshHealth) {
        onRefreshHealth().catch(() => {});
      }
    } catch (err) {
      setSaveError(err.message || 'Failed to remove custom key.');
    } finally {
      setRemovingKey(false);
    }
  };

  const infra = settingsData?.infrastructure;
  const db = settingsData?.database;
  const cloud = settingsData?.cloudinary;
  const gemini = settingsData?.gemini;
  const userSettings = settingsData?.userSettings;

  const isBackendOnline =
    infra?.apiStatus === 'ONLINE' || apiHealth?.status === 'online';
  const dbStatusLabel =
    db?.status === 'CONNECTED'
      ? `MongoDB ${t('settings.connected')}`
      : db?.status === 'DISCONNECTED'
        ? `MongoDB ${t('settings.disconnected')}`
        : apiHealth?.data?.capabilities?.databaseConnected
          ? `MongoDB ${t('settings.connected')}`
          : t('common.unavailable');

  const cloudinaryBadge =
    cloud?.status === 'CONNECTED'
      ? { variant: 'success', label: t('settings.connected') }
      : cloud?.status === 'DISCONNECTED'
        ? { variant: 'danger', label: t('settings.offline') }
        : { variant: 'warning', label: t('settings.notConfigured') };

  const hasActiveKeyConfigured = Boolean(
    userSettings?.hasCustomKey || gemini?.backendKeyConfigured
  );
  const primaryPoolBadge = formatKeyPoolHealth(gemini?.primaryKeyStatus, t);
  const backupPoolBadge = formatKeyPoolHealth(gemini?.backupKeyStatus, t);
  const activeKeySource = gemini?.activeKeySource || userSettings?.activeKeySource || 'NONE';
  const primaryKeyStatus = gemini?.primaryKeyStatus;
  const backupKeyStatus = gemini?.backupKeyStatus;
  const runtimeInfo = gemini?.runtime;
  const geminiStatusMeta = resolveGeminiStatusPresentation({
    t,
    testingKey,
    hasActiveKey: hasActiveKeyConfigured || Boolean(customKeyInput.trim()),
    testResult,
    testErrorMeta,
  });
  const GeminiStatusIcon = geminiStatusMeta.icon;

  return (
    <>
      <div
        className="kv-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kv-settings-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy && !confirmRemoveOpen) {
            onClose();
          }
        }}
      >
        <div className="kv-modal kv-settings-modal">
          <div className="kv-modal-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="kv-settings-header-icon">
                <FiServer size={18} />
              </span>
              <div>
                <h2 id="kv-settings-modal-title" style={{ fontSize: 18, fontWeight: 700 }}>
                  {t('settings.title')}
                </h2>
                <p style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                  {t('settings.subtitle')}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={FiRefreshCw}
                loading={refreshing}
                disabled={busy}
                onClick={() => loadSettings(true)}
              >
                {t('settings.refreshStatus')}
              </Button>
              <button
                type="button"
                className="kv-btn-ghost"
                style={{ border: 'none', padding: 6, borderRadius: 8 }}
                onClick={onClose}
                disabled={busy}
                aria-label={t('common.close')}
              >
                <FiX size={18} />
              </button>
            </div>
          </div>

          <div className="kv-settings-modal-body">
            {loading && !settingsData && (
              <div className="kv-weather-loading" style={{ padding: '20px 0' }}>
                <FiLoader size={22} className="kv-spin" color="var(--kv-primary)" />
                <span>{t('common.loading')}</span>
              </div>
            )}

            {loadError && (
              <div
                className="kv-alert kv-alert-danger"
                style={{ justifyContent: 'space-between', alignItems: 'center' }}
                role="alert"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FiAlertCircle size={17} />
                  <span>{loadError}</span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={FiRefreshCw}
                  onClick={() => loadSettings(true)}
                >
                  {t('common.retry')}
                </Button>
              </div>
            )}

            {/* Section 1: Infrastructure, Database & Cloudinary Status */}
            <div className="kv-settings-section">
              <h3 className="kv-settings-section-title">
                <FiServer size={15} color="var(--kv-primary)" /> {t('settings.infraTitle')}
              </h3>

              <div className="kv-settings-infra-grid">
                <div className="kv-settings-status-tile">
                  <span className="kv-settings-tile-label">{t('settings.backendApi')}</span>
                  <div className="kv-settings-tile-row">
                    <Badge variant={isBackendOnline ? 'success' : 'danger'}>
                      {isBackendOnline ? t('settings.online') : t('settings.offline')}
                    </Badge>
                    {infra && (
                      <span className="kv-settings-tile-meta">
                        {infra.environment} • {formatUptime(infra.uptimeSeconds, t('common.unavailable'))}
                      </span>
                    )}
                  </div>
                </div>

                <div className="kv-settings-status-tile">
                  <span className="kv-settings-tile-label">
                    <FiDatabase size={13} /> {t('settings.mongodbStatus')}
                  </span>
                  <div className="kv-settings-tile-row">
                    <Badge
                      variant={
                        db?.status === 'CONNECTED'
                          ? 'success'
                          : db?.status === 'DISCONNECTED'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {dbStatusLabel}
                    </Badge>
                    {db?.host && <span className="kv-settings-tile-meta">Atlas Active</span>}
                  </div>
                </div>

                <div className="kv-settings-status-tile">
                  <span className="kv-settings-tile-label">
                    <FiCloud size={13} /> {t('settings.cloudinaryStatus')}
                  </span>
                  <div className="kv-settings-tile-row">
                    <Badge variant={cloudinaryBadge.variant}>{cloudinaryBadge.label}</Badge>
                    {typeof cloud?.latencyMs === 'number' && cloud?.connected && (
                      <span className="kv-settings-tile-meta">Ping {cloud.latencyMs} ms</span>
                    )}
                  </div>
                  {cloud?.status === 'DISCONNECTED' && cloud?.message && (
                    <span className="kv-settings-tile-meta" style={{ color: '#991b1b' }}>
                      {cloud.message}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {settingsData && (
              <form onSubmit={handleSaveSettings} className="kv-settings-form-sections">
                {/* Section 2: Backend Gemini Status */}
                <div className="kv-settings-section">
                  <h3 className="kv-settings-section-title">
                    <FiCpu size={15} color="var(--kv-primary)" /> {t('settings.aiEngineTitle')}
                  </h3>

                  <div className="kv-settings-infra-grid">
                    <div className="kv-settings-status-tile">
                      <span className="kv-settings-tile-label">{t('settings.primaryKeyLabel')}</span>
                      <div className="kv-settings-tile-row">
                        <Badge variant={primaryPoolBadge.variant}>
                          {primaryPoolBadge.label}
                        </Badge>
                        {typeof primaryKeyStatus?.eligibleModelCount === 'number' && primaryKeyStatus.configured && (
                          <span className="kv-settings-tile-meta">
                            {t('settings.eligibleModelsCount', { count: primaryKeyStatus.eligibleModelCount })}
                          </span>
                        )}
                      </div>
                      {primaryKeyStatus?.configured && (
                        <span className="kv-settings-tile-meta">
                          {t('settings.activeModelLabel')}: <strong>{primaryKeyStatus.activeModel}</strong> ({t('settings.autoSelectionEnabled')})
                        </span>
                      )}
                    </div>

                    <div className="kv-settings-status-tile">
                      <span className="kv-settings-tile-label">{t('settings.backupKeyLabel')}</span>
                      <div className="kv-settings-tile-row">
                        <Badge variant={backupPoolBadge.variant}>
                          {backupPoolBadge.label}
                        </Badge>
                        {userSettings?.maskedCustomKey && (
                          <span className="kv-settings-tile-meta">{userSettings.maskedCustomKey}</span>
                        )}
                      </div>
                      {backupKeyStatus?.configured && (
                        <span className="kv-settings-tile-meta">
                          {t('settings.activeModelLabel')}: <strong>{backupKeyStatus.activeModel}</strong> •{' '}
                          {t('settings.eligibleModelsCount', { count: backupKeyStatus.eligibleModelCount || 0 })}
                        </span>
                      )}
                    </div>

                    <div className="kv-settings-status-tile">
                      <span className="kv-settings-tile-label">{t('settings.healthCheck')}</span>
                      <div className="kv-settings-tile-row">
                        <Badge variant={geminiStatusMeta.variant} icon={GeminiStatusIcon}>
                          {geminiStatusMeta.label}
                        </Badge>
                        <span className="kv-settings-tile-meta">
                          {activeKeySource === 'PRIMARY_ENV'
                            ? t('settings.primaryActiveBadge')
                            : activeKeySource === 'BACKUP_CUSTOM'
                              ? t('settings.backupActiveBadge')
                              : t('settings.noKeyActive')}
                        </span>
                      </div>
                      {runtimeInfo?.lastModelUsed && (
                        <span className="kv-settings-tile-meta">
                          {t('settings.lastModelUsedLabel')}: <strong>{runtimeInfo.lastModelUsed}</strong>
                          {runtimeInfo.fallbackUsed ? ` • ${t('settings.failoverOccurredLabel')}${runtimeInfo.switchReason ? ` (${runtimeInfo.switchReason})` : ''}` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 3: LLM Provider, Auto Model Selection & Optional Override */}
                <div className="kv-settings-section">
                  <h3 className="kv-settings-section-title">
                    <FiShield size={15} color="var(--kv-primary)" /> {t('settings.providerLabel')} &amp; {t('settings.modelLabel')}
                  </h3>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '10px 12px',
                      borderRadius: 'var(--kv-radius-md)',
                      backgroundColor: 'var(--kv-surface-subtle)',
                      border: '1px solid var(--kv-border)',
                    }}
                  >
                    <label
                      htmlFor="auto-model-selection-toggle"
                      style={{ display: 'flex', flexDirection: 'column', gap: 3, cursor: 'pointer', flex: 1 }}
                    >
                      <span style={{ fontSize: 13, fontWeight: 600 }}>
                        {t('settings.autoSelectionLabel')}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                        {t('settings.autoSelectionHint')}
                      </span>
                    </label>
                    <input
                      id="auto-model-selection-toggle"
                      type="checkbox"
                      checked={autoModelSelection}
                      onChange={(e) => {
                        setAutoModelSelection(e.target.checked);
                        setTestResult(null);
                        setTestErrorMeta(null);
                        setSaveError('');
                        setSaveSuccessMsg('');
                      }}
                      disabled={busy}
                      style={{ width: 18, height: 18, marginTop: 2, accentColor: 'var(--kv-primary)', cursor: 'pointer' }}
                    />
                  </div>

                  <div className="kv-grid-2">
                    <div className="kv-form-field">
                      <label htmlFor="llm-provider-select" className="kv-form-label">
                        {t('settings.providerLabel')}
                      </label>
                      <select
                        id="llm-provider-select"
                        className="kv-select"
                        value={selectedProvider}
                        onChange={(e) => {
                          setSelectedProvider(e.target.value);
                          setTestResult(null);
                          setTestErrorMeta(null);
                          setSaveError('');
                          setSaveSuccessMsg('');
                        }}
                        disabled={busy}
                      >
                        {(gemini?.supportedProviders || []).map((prov) => (
                          <option key={prov.id} value={prov.id}>
                            {prov.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="kv-form-field">
                      <label htmlFor="llm-model-select" className="kv-form-label">
                        {t('settings.preferredModelLabel')}
                      </label>
                      <select
                        id="llm-model-select"
                        className="kv-select"
                        value={selectedModel}
                        onChange={(e) => {
                          setSelectedModel(e.target.value);
                          setTestResult(null);
                          setTestErrorMeta(null);
                          setSaveError('');
                          setSaveSuccessMsg('');
                        }}
                        disabled={busy}
                      >
                        <option value="auto">{t('settings.autoModelOption')}</option>
                        {(gemini?.supportedModels || []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({m.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <p style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                    {t('settings.effectiveRuntimeLabel')}: <strong>{primaryKeyStatus?.activeModel || userSettings?.effectiveModel}</strong>
                    {gemini?.fallbackModel && (
                      <>
                        {' '}• {t('settings.fallbackRuntimeLabel')}: <strong>{gemini.fallbackModel}</strong>
                      </>
                    )}
                    {gemini?.timeouts?.attemptTimeoutMs && (
                      <>
                        {' '}• Attempt/Stage Cap: <strong>{Math.round(gemini.timeouts.attemptTimeoutMs / 1000)}s / {Math.round(gemini.timeouts.stageTimeoutMs / 1000)}s</strong>
                      </>
                    )}
                  </p>
                </div>

                {/* Section 4: Custom Gemini API Key */}
                <div className="kv-settings-section">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <h3 className="kv-settings-section-title">
                      <FiKey size={15} color="var(--kv-primary)" /> {t('settings.customKeyLabel')}
                    </h3>
                    {userSettings?.hasCustomKey ? (
                      <Badge variant="success" icon={FiCheckCircle}>
                        {t('settings.backupSavedBadge')} ({userSettings.maskedCustomKey})
                      </Badge>
                    ) : (
                      <Badge variant="neutral">{t('settings.notConfigured')}</Badge>
                    )}
                  </div>

                  {!gemini?.encryptionConfigured && gemini?.encryptionRequirementNotice && (
                    <div className="kv-alert kv-alert-warning" role="alert">
                      <FiAlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{gemini.encryptionRequirementNotice}</span>
                    </div>
                  )}

                  <div className="kv-form-field">
                    <label htmlFor="custom-gemini-key-input" className="kv-form-label">
                      {t('settings.customKeyLabel')}
                    </label>
                    <div className="kv-password-wrap">
                      <input
                        id="custom-gemini-key-input"
                        type={showCustomKey ? 'text' : 'password'}
                        autoComplete="off"
                        className="kv-input kv-input-with-toggle"
                        placeholder={
                          userSettings?.hasCustomKey
                            ? t('settings.savedKeyMasked', { masked: userSettings.maskedCustomKey })
                            : t('settings.customKeyPlaceholder')
                        }
                        value={customKeyInput}
                        onChange={(e) => {
                          setCustomKeyInput(e.target.value);
                          setTestResult(null);
                          setTestErrorMeta(null);
                          setSaveError('');
                          setSaveSuccessMsg('');
                        }}
                        disabled={busy}
                      />
                      <button
                        type="button"
                        className="kv-password-toggle"
                        onClick={() => setShowCustomKey((prev) => !prev)}
                        aria-label={showCustomKey ? t('auth.hidePassword') : t('auth.showPassword')}
                        disabled={busy}
                      >
                        {showCustomKey ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                      </button>
                    </div>
                    <span style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                      {t('settings.securityNote')}
                    </span>
                  </div>

                  {testResult && (
                    <div className="kv-alert kv-alert-info" role="status">
                      <FiCheckCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>
                        <strong>{testResult.testedSourceLabel}:</strong> <code>{testResult.testedModel || testResult.modelTested}</code> ({testResult.latencyMs} ms) —{' '}
                        {t('settings.generationVerifiedLabel')}: {testResult.generationVerified ? 'Yes' : 'No'} •{' '}
                        {t('settings.structuredJsonLabel')}: {testResult.structuredJsonVerified ? 'Yes' : 'No'} •{' '}
                        {t('settings.visionProbeLabel')}: {testResult.visionVerified ? 'Yes' : 'No'}
                      </span>
                    </div>
                  )}

                  {testErrorMeta && (
                    <div className="kv-alert kv-alert-danger" role="alert">
                      <FiAlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>
                        {testErrorMeta.message}
                        {testErrorMeta.testedModel ? ` (Model: ${testErrorMeta.testedModel}` : ''}
                        {testErrorMeta.code ? ` • Code: ${testErrorMeta.code})` : testErrorMeta.testedModel ? ')' : ''}
                      </span>
                    </div>
                  )}

                  {saveSuccessMsg && (
                    <div className="kv-alert kv-alert-info" role="status">
                      <FiCheckCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{saveSuccessMsg}</span>
                    </div>
                  )}

                  {saveError && (
                    <div className="kv-alert kv-alert-danger" role="alert">
                      <FiAlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{saveError}</span>
                    </div>
                  )}

                  <div className="kv-settings-actions-row">
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={FiCheckCircle}
                        loading={testingKey}
                        disabled={busy}
                        onClick={() => handleTestKey('auto')}
                      >
                        {t('settings.testKeyBtn')}
                      </Button>

                      {userSettings?.hasCustomKey && gemini?.backendKeyConfigured && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          icon={FiKey}
                          loading={testingKey}
                          disabled={busy}
                          onClick={() => handleTestKey('backup')}
                        >
                          {t('settings.testBackupKeyBtn')}
                        </Button>
                      )}

                      {userSettings?.hasCustomKey && (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          icon={FiTrash2}
                          disabled={busy}
                          onClick={() => setConfirmRemoveOpen(true)}
                        >
                          {t('settings.removeKeyBtn')}
                        </Button>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={onClose}
                      >
                        {t('common.close')}
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        icon={FiSave}
                        loading={saving}
                        disabled={busy}
                      >
                        {t('settings.saveSettingsBtn')}
                      </Button>
                    </div>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmRemoveOpen}
        title={t('settings.removeKeyBtn')}
        message={t('settings.removeSuccess')}
        confirmLabel={t('settings.removeKeyBtn')}
        cancelLabel={t('common.cancel')}
        confirmLoading={removingKey}
        onConfirm={handleConfirmRemoveKey}
        onCancel={() => !removingKey && setConfirmRemoveOpen(false)}
      />
    </>
  );
};

export default SystemSettingsModal;
