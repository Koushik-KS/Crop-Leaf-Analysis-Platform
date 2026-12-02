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

const SystemSettingsModal = ({ isOpen, onClose, apiHealth, onRefreshHealth }) => {
  const { showToast } = useToast();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [settingsData, setSettingsData] = useState(null);

  const [selectedProvider, setSelectedProvider] = useState('google-gemini');
  const [selectedModel, setSelectedModel] = useState('gemini-3.5-flash');
  const [customKeyInput, setCustomKeyInput] = useState('');
  const [showCustomKey, setShowCustomKey] = useState(false);

  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState('');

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
        setSelectedModel(
          data.userSettings.selectedModel ||
            data.gemini?.backendDefaultModel ||
            'gemini-3.5-flash'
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
      setTestError('');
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

  const handleTestKey = async () => {
    if (testingKey) return;
    setTestingKey(true);
    setTestResult(null);
    setTestError('');
    setSaveSuccessMsg('');

    try {
      const trimmed = customKeyInput.trim();
      const res = await testActiveGeminiKey({
        apiKey: trimmed || undefined,
        model: selectedModel || undefined,
      });
      setTestResult(res?.data || null);
      showToast(res?.message || 'Gemini connection test succeeded.', 'success');
    } catch (err) {
      const msg = err.message || 'Gemini connection test failed.';
      setTestError(msg);
    } finally {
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
        model: selectedModel,
      };
      if (trimmedKey) {
        payload.customGeminiKey = trimmedKey;
      }

      const res = await updateSystemSettings(payload);
      const updated = res?.data || settingsData;
      setSettingsData(updated);
      if (updated?.userSettings?.selectedModel || updated?.gemini?.effectiveModel) {
        setSelectedModel(
          updated.userSettings?.selectedModel || updated.gemini?.effectiveModel
        );
      }
      setCustomKeyInput('');
      setShowCustomKey(false);
      setTestResult(null);
      setTestError('');
      if (onRefreshHealth) {
        onRefreshHealth().catch(() => {});
      }

      const successText = trimmedKey
        ? `Personal custom Gemini API key encrypted and saved (${updated?.userSettings?.maskedCustomKey || 'Active'}).`
        : `LLM model preference saved (${updated?.userSettings?.effectiveModel || selectedModel}).`;
      setSaveSuccessMsg(successText);
      showToast(successText, 'success');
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
      setSettingsData(res?.data || settingsData);
      setCustomKeyInput('');
      setTestResult(null);
      setTestError('');
      setConfirmRemoveOpen(false);
      setSaveSuccessMsg('Personal custom key removed. Account reverted to backend default key.');
      showToast('Custom Gemini key removed. Reverted to backend default key.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to remove custom key.', 'error');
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

                  <div className="kv-settings-status-grid">
                    <div className="kv-settings-status-tile">
                      <span className="kv-settings-tile-label">{t('settings.activeKeySource')}</span>
                      <div className="kv-settings-tile-row">
                        <Badge variant={gemini?.backendKeyConfigured ? 'info' : 'warning'}>
                          {gemini?.backendKeyConfigured
                            ? t('settings.configured')
                            : t('settings.notConfigured')}
                        </Badge>
                        <span className="kv-settings-tile-meta">
                          {gemini?.backendDefaultModel}
                        </span>
                      </div>
                    </div>

                    <div className="kv-settings-status-tile">
                      <span className="kv-settings-tile-label">{t('settings.healthCheck')}</span>
                      <div className="kv-settings-tile-row">
                        {testingKey ? (
                          <Badge variant="neutral">{t('settings.checking')}</Badge>
                        ) : testResult?.connected ? (
                          <Badge variant="success" icon={FiCheckCircle}>
                            {t('settings.connected')} ({testResult.latencyMs} ms)
                          </Badge>
                        ) : testError ? (
                          <Badge variant="danger" icon={FiAlertTriangle}>
                            {t('settings.offline')}
                          </Badge>
                        ) : (
                          <Badge variant="neutral">{t('settings.testKeyBtn')}</Badge>
                        )}
                        <span className="kv-settings-tile-meta">
                          {userSettings?.hasCustomKey
                            ? t('settings.personalKeyActive')
                            : t('settings.defaultKeyActive')}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 3: LLM Provider & Model */}
                <div className="kv-settings-section">
                  <h3 className="kv-settings-section-title">
                    <FiShield size={15} color="var(--kv-primary)" /> {t('settings.providerLabel')} &amp; {t('settings.modelLabel')}
                  </h3>

                  <div className="kv-grid-2">
                    <div className="kv-form-field">
                      <label htmlFor="llm-provider-select" className="kv-form-label">
                        {t('settings.providerLabel')}
                      </label>
                      <select
                        id="llm-provider-select"
                        className="kv-select"
                        value={selectedProvider}
                        onChange={(e) => setSelectedProvider(e.target.value)}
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
                        {t('settings.modelLabel')}
                      </label>
                      <select
                        id="llm-model-select"
                        className="kv-select"
                        value={selectedModel}
                        onChange={(e) => {
                          setSelectedModel(e.target.value);
                          setTestResult(null);
                          setTestError('');
                          setSaveError('');
                          setSaveSuccessMsg('');
                        }}
                        disabled={busy}
                      >
                        {(gemini?.supportedModels || []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({m.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <p style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                    <strong>{userSettings?.effectiveModel}</strong>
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
                        {t('settings.personalKeyActive')} ({userSettings.maskedCustomKey})
                      </Badge>
                    ) : (
                      <Badge variant="neutral">{t('settings.defaultKeyActive')}</Badge>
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
                        <strong>{testResult.testedSourceLabel}:</strong> <code>{testResult.modelTested}</code> ({testResult.latencyMs} ms).
                      </span>
                    </div>
                  )}

                  {testError && (
                    <div className="kv-alert kv-alert-danger" role="alert">
                      <FiAlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{testError}</span>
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
                        onClick={handleTestKey}
                      >
                        {t('settings.testKeyBtn')}
                      </Button>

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
