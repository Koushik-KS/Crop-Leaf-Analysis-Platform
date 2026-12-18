import { useRef, useState } from 'react';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiBookOpen,
  FiCheckCircle,
  FiCpu,
  FiHelpCircle,
  FiInfo,
  FiList,
  FiMessageSquare,
  FiRefreshCw,
  FiSearch,
  FiXCircle,
} from 'react-icons/fi';
import ContextAiChat from '../components/ai/ContextAiChat';
import Card from '../components/common/Card';
import ImageUploader from '../components/common/ImageUploader';
import Tabs from '../components/common/Tabs';
import EmptyState from '../components/common/EmptyState';
import SupportedCropsBar from '../components/common/SupportedCropsBar';
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  createClientRequestId,
  runPlantIdentification,
} from '../services/aiService';

const PLANT_TAB_DEFS = [
  { id: 'info', labelKey: 'plant.tabInfo', icon: FiInfo },
  { id: 'details', labelKey: 'plant.tabDetails', icon: FiList },
  { id: 'uses', labelKey: 'plant.tabUses', icon: FiBookOpen },
  { id: 'chat', labelKey: 'plant.tabChat', icon: FiMessageSquare },
];

const VALIDATION_META = {
  VALID: {
    badgeVariant: 'success',
    icon: FiCheckCircle,
    toneClass: 'kv-alert-info',
  },
  UNSUPPORTED_CROP: {
    badgeVariant: 'danger',
    icon: FiXCircle,
    toneClass: 'kv-alert-danger',
  },
  NOT_A_PLANT: {
    badgeVariant: 'danger',
    icon: FiXCircle,
    toneClass: 'kv-alert-danger',
  },
  UNCLEAR_IMAGE: {
    badgeVariant: 'warning',
    icon: FiAlertTriangle,
    toneClass: 'kv-alert-warning',
  },
  UNCERTAIN: {
    badgeVariant: 'warning',
    icon: FiHelpCircle,
    toneClass: 'kv-alert-warning',
  },
};

const QUALITY_BADGE = {
  GOOD: 'success',
  FAIR: 'info',
  POOR: 'danger',
};

const renderBulletList = (items, emptyText) => {
  if (!items || !items.length) {
    return <p style={{ fontSize: 13, color: 'var(--kv-text-muted)' }}>{emptyText}</p>;
  }
  return (
    <ul
      style={{
        margin: 0,
        paddingLeft: 18,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontSize: 13,
        color: 'var(--kv-text-secondary)',
      }}
    >
      {items.map((item, idx) => (
        <li key={`${idx}-${item.slice(0, 20)}`}>{item}</li>
      ))}
    </ul>
  );
};

const PlantIdentificationPage = () => {
  const { showToast } = useToast();
  const { t, tCrop, tStatus } = useLanguage();
  const [files, setFiles] = useState([]);
  const [activeTab, setActiveTab] = useState('info');
  const [analyzing, setAnalyzing] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [plantIdentification, setPlantIdentification] = useState(null);
  const [savedRecord, setSavedRecord] = useState(null);
  const [apiError, setApiError] = useState('');
  const analyzingRef = useRef(false);
  const pendingRequestIdRef = useRef('');

  const plantTabs = PLANT_TAB_DEFS.map((tab) => ({
    ...tab,
    label: t(tab.labelKey),
  }));

  const handleFilesChange = (nextFiles) => {
    setFiles(nextFiles);
    setValidationResult(null);
    setPlantIdentification(null);
    setSavedRecord(null);
    setApiError('');
    pendingRequestIdRef.current = '';
  };

  const handleIdentifyClick = async () => {
    if (!files.length || analyzingRef.current || analyzing) return;

    analyzingRef.current = true;
    const requestId = pendingRequestIdRef.current || createClientRequestId();
    pendingRequestIdRef.current = requestId;

    setAnalyzing(true);
    setApiError('');
    setValidationResult(null);
    setPlantIdentification(null);
    setSavedRecord(null);

    try {
      const response = await runPlantIdentification(files[0].file, requestId);
      const data = response?.data;
      pendingRequestIdRef.current = '';

      setValidationResult(data?.validation || null);
      setPlantIdentification(data?.plantIdentification || null);
      setSavedRecord(data?.record || null);

      if (data?.validation?.status !== 'VALID') {
        showToast(data?.validation?.message || t('plant.rejectedTitle'), 'info');
      } else if (data?.plantIdentification?.status === 'IDENTIFIED') {
        showToast(
          `${data.plantIdentification.commonName || tCrop(data.plantIdentification.crop)} — ${tStatus('IDENTIFIED')}`,
          'success'
        );
      } else {
        showToast(tStatus('UNCERTAIN'), 'info');
      }
    } catch (err) {
      const displayMessage = err.message || t('plant.identifyError');
      setApiError(displayMessage);
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const handleReset = () => {
    if (analyzingRef.current || analyzing) return;
    files.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setFiles([]);
    setValidationResult(null);
    setPlantIdentification(null);
    setSavedRecord(null);
    setApiError('');
    pendingRequestIdRef.current = '';
    setActiveTab('info');
  };

  const validationMeta = validationResult
    ? VALIDATION_META[validationResult.status] || VALIDATION_META.UNCERTAIN
    : null;
  const ValidationIcon = validationMeta?.icon || FiInfo;

  return (
    <div className="kv-page-stack">
      <Card>
        <SupportedCropsBar />
      </Card>

      <div className="kv-split-layout">
        <Card
          title={t('plant.uploadCardTitle')}
          subtitle={t('plant.uploadCardSub')}
          icon={FiSearch}
        >
          <ImageUploader
            files={files}
            onFilesChange={handleFilesChange}
            title={t('plant.uploaderTitle')}
            hint={t('plant.uploaderHint')}
            primaryActionLabel={
              analyzing ? t('plant.identifyingBtn') : t('plant.identifyBtn')
            }
            onPrimaryAction={handleIdentifyClick}
            actionLoading={analyzing}
            actionDisabled={analyzing}
          />
        </Card>

        <div className="kv-page-stack">
          <Card
            title={t('plant.tabInfo')}
            subtitle={t('plant.uploadCardSub')}
            icon={FiCpu}
            action={
              (validationResult || apiError) && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={FiRefreshCw}
                  disabled={analyzing}
                  onClick={handleReset}
                >
                  {t('plant.newIdentification')}
                </Button>
              )
            }
          >
            {apiError && !analyzing && (
              <div
                className="kv-alert kv-alert-danger"
                style={{ justifyContent: 'space-between', alignItems: 'center' }}
                role="alert"
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{apiError}</span>
                </div>
                {files.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={FiRefreshCw}
                    onClick={handleIdentifyClick}
                  >
                    {t('common.retry')}
                  </Button>
                )}
              </div>
            )}

            {!validationResult && !apiError && (
              <EmptyState
                icon={FiCpu}
                title={analyzing ? t('plant.identifyingBtn') : t('plant.emptyTitle')}
                description={analyzing ? t('plant.progressText') : t('plant.emptyDesc')}
              />
            )}

            {validationResult && validationMeta && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ValidationIcon
                      size={19}
                      color={
                        validationResult.status === 'VALID'
                          ? 'var(--kv-success)'
                          : validationMeta.badgeVariant === 'danger'
                            ? 'var(--kv-danger)'
                            : 'var(--kv-warning)'
                      }
                    />
                    <h3 style={{ fontSize: 15, fontWeight: 700 }}>
                      {tStatus(validationResult.status)}
                    </h3>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Badge variant={validationMeta.badgeVariant}>
                      {tStatus(validationResult.status)}
                    </Badge>
                    {validationResult.crop && (
                      <Badge variant="success">
                        {t('common.crop')}: {tCrop(validationResult.crop)}
                      </Badge>
                    )}
                    <Badge variant={QUALITY_BADGE[validationResult.imageQuality] || 'neutral'}>
                      {t('common.quality')}: {tStatus(validationResult.imageQuality)}
                    </Badge>
                    <Badge variant="info">
                      {t('common.confidence')}: {validationResult.confidence}%
                    </Badge>
                  </div>
                </div>

                {validationResult.status !== 'VALID' && (
                  <div className={`kv-alert ${validationMeta.toneClass}`}>
                    <ValidationIcon size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontWeight: 600 }}>{validationResult.message}</span>
                      {validationResult.reason && (
                        <span style={{ fontSize: 12 }}>{validationResult.reason}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {(!validationResult || validationResult.status === 'VALID') && (
            <Card
              title={t('plant.tabInfo')}
              subtitle={
                plantIdentification
                  ? `${plantIdentification.agent}`
                  : t('plant.emptyDesc')
              }
              icon={FiInfo}
              action={
                plantIdentification && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Badge
                      variant={
                        plantIdentification.status === 'IDENTIFIED' ? 'success' : 'warning'
                      }
                      icon={
                        plantIdentification.status === 'IDENTIFIED'
                          ? FiCheckCircle
                          : FiHelpCircle
                      }
                    >
                      {tStatus(plantIdentification.status)}
                    </Badge>
                    {savedRecord?.id && (
                      <Badge
                        variant={
                          savedRecord.storageStatus === 'STORED' ? 'neutral' : 'warning'
                        }
                      >
                        {t('common.savedRecordId')}: {savedRecord.id.slice(-6)}
                      </Badge>
                    )}
                  </div>
                )
              }
            >
              {!plantIdentification ? (
                <EmptyState
                  icon={FiInfo}
                  title={t('plant.emptyTitle')}
                  description={t('plant.emptyDesc')}
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '14px 16px',
                      borderRadius: 'var(--kv-radius-md)',
                      backgroundColor: 'var(--kv-surface-subtle)',
                      border: '1px solid var(--kv-border)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                        {plantIdentification.scientificName || t('common.scientificName')}
                      </div>
                      <h3 style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
                        {plantIdentification.status === 'IDENTIFIED'
                          ? plantIdentification.commonName
                          : tStatus('UNCERTAIN')}
                      </h3>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {plantIdentification.crop && (
                        <Badge variant="success">
                          {t('common.crop')}: {tCrop(plantIdentification.crop)}
                        </Badge>
                      )}
                      <Badge variant="info">
                        {t('common.confidence')}: {plantIdentification.confidence}%
                      </Badge>
                    </div>
                  </div>

                  <Tabs tabs={plantTabs} activeTab={activeTab} onChange={setActiveTab} />

                  {activeTab === 'info' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div className="kv-grid-3">
                        <div
                          style={{
                            padding: '12px 14px',
                            border: '1px solid var(--kv-border)',
                            borderRadius: 'var(--kv-radius-sm)',
                            backgroundColor: 'var(--kv-surface-subtle)',
                          }}
                        >
                          <div style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                            {t('common.crop')}
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                            {plantIdentification.crop
                              ? tCrop(plantIdentification.crop)
                              : tStatus('UNCERTAIN')}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: '12px 14px',
                            border: '1px solid var(--kv-border)',
                            borderRadius: 'var(--kv-radius-sm)',
                            backgroundColor: 'var(--kv-surface-subtle)',
                          }}
                        >
                          <div style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                            {t('common.commonName')}
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                            {plantIdentification.commonName || tStatus('UNCERTAIN')}
                          </div>
                        </div>

                        <div
                          style={{
                            padding: '12px 14px',
                            border: '1px solid var(--kv-border)',
                            borderRadius: 'var(--kv-radius-sm)',
                            backgroundColor: 'var(--kv-surface-subtle)',
                          }}
                        >
                          <div style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                            {t('common.scientificName')}
                          </div>
                          <div
                            style={{
                              fontSize: 15,
                              fontWeight: 700,
                              fontStyle: plantIdentification.scientificName ? 'italic' : 'normal',
                              marginTop: 2,
                            }}
                          >
                            {plantIdentification.scientificName || t('common.unavailable')}
                          </div>
                        </div>
                      </div>

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('plant.botanicalDescription')}
                        </h4>
                        <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                          {plantIdentification.plantDescription}
                        </p>
                      </div>
                    </div>
                  )}

                  {activeTab === 'details' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div className="kv-grid-2">
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('plant.visualCharacteristics')}
                          </h4>
                          {renderBulletList(
                            plantIdentification.visualCharacteristics,
                            t('plant.noCharacteristics')
                          )}
                        </div>

                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('plant.keyTraits')}
                          </h4>
                          {renderBulletList(
                            plantIdentification.keyTraits,
                            t('plant.noKeyTraits')
                          )}
                        </div>
                      </div>

                      {plantIdentification.suitableGrowingInfo && (
                        <div className="kv-alert kv-alert-info">
                          <FiInfo size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>
                            <strong>{t('plant.suitableGrowing')}:</strong>{' '}
                            {plantIdentification.suitableGrowingInfo}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === 'uses' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('plant.agriculturalImportance')}
                        </h4>
                        <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                          {plantIdentification.agriculturalImportance}
                        </p>
                      </div>

                      <div className="kv-grid-2">
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('plant.commonUses')}
                          </h4>
                          {renderBulletList(
                            plantIdentification.commonUses,
                            t('plant.noCommonUses')
                          )}
                        </div>

                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('plant.usefulCropInfo')}
                          </h4>
                          {renderBulletList(
                            plantIdentification.usefulCropInfo,
                            t('plant.noUsefulInfo')
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === 'chat' && (
                    <ContextAiChat
                      contextType="plant_identification"
                      recordId={savedRecord?.id || null}
                      analysisContext={plantIdentification}
                      sessionKey={`plant-live:${savedRecord?.id || `${plantIdentification.crop}-${plantIdentification.status}`}`}
                    />
                  )}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

export default PlantIdentificationPage;
