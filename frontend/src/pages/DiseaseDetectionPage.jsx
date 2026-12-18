import { useRef, useState } from 'react';
import {
  FiActivity,
  FiAlertCircle,
  FiAlertTriangle,
  FiCheckCircle,
  FiCpu,
  FiFileText,
  FiHelpCircle,
  FiInfo,
  FiLayers,
  FiMessageSquare,
  FiRefreshCw,
  FiShield,
  FiXCircle,
} from 'react-icons/fi';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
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
  runDiseaseDetection,
} from '../services/aiService';

const RESULT_TAB_DEFS = [
  { id: 'info', labelKey: 'disease.tabInfo', icon: FiFileText },
  { id: 'area', labelKey: 'disease.tabArea', icon: FiLayers },
  { id: 'severity', labelKey: 'disease.tabSeverity', icon: FiAlertTriangle },
  { id: 'management', labelKey: 'disease.tabManagement', icon: FiShield },
  { id: 'chat', labelKey: 'disease.tabChat', icon: FiMessageSquare },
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

const DISEASE_STATUS_META = {
  HEALTHY: { variant: 'success', icon: FiCheckCircle },
  DISEASED: { variant: 'danger', icon: FiAlertTriangle },
  UNCERTAIN: { variant: 'warning', icon: FiHelpCircle },
};

const SEVERITY_BADGE = {
  None: 'success',
  Mild: 'info',
  Moderate: 'warning',
  Severe: 'danger',
  Uncertain: 'warning',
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

const DiseaseDetectionPage = () => {
  const { showToast } = useToast();
  const { t, tCrop, tStatus } = useLanguage();
  const [files, setFiles] = useState([]);
  const [activeTab, setActiveTab] = useState('info');
  const [analyzing, setAnalyzing] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [diseaseAnalysis, setDiseaseAnalysis] = useState(null);
  const [savedRecord, setSavedRecord] = useState(null);
  const [apiError, setApiError] = useState('');
  const analyzingRef = useRef(false);
  const pendingRequestIdRef = useRef('');

  const resultTabs = RESULT_TAB_DEFS.map((tab) => ({
    ...tab,
    label: t(tab.labelKey),
  }));

  const handleFilesChange = (nextFiles) => {
    setFiles(nextFiles);
    setValidationResult(null);
    setDiseaseAnalysis(null);
    setSavedRecord(null);
    setApiError('');
    pendingRequestIdRef.current = '';
  };

  const handleAnalyzeClick = async () => {
    if (!files.length || analyzingRef.current || analyzing) return;

    analyzingRef.current = true;
    const requestId = pendingRequestIdRef.current || createClientRequestId();
    pendingRequestIdRef.current = requestId;

    setAnalyzing(true);
    setApiError('');
    setValidationResult(null);
    setDiseaseAnalysis(null);
    setSavedRecord(null);

    try {
      const response = await runDiseaseDetection(files[0].file, requestId);
      const data = response?.data;
      pendingRequestIdRef.current = '';

      setValidationResult(data?.validation || null);
      setDiseaseAnalysis(data?.diseaseAnalysis || null);
      setSavedRecord(data?.record || null);

      if (data?.validation?.status !== 'VALID') {
        showToast(data?.validation?.message || t('disease.rejectedTitle'), 'info');
      } else if (data?.diseaseAnalysis?.status === 'HEALTHY') {
        showToast(`${tCrop(data.diseaseAnalysis.crop)} — ${tStatus('HEALTHY')}`, 'success');
      } else if (data?.diseaseAnalysis?.status === 'DISEASED') {
        showToast(
          `${data.diseaseAnalysis.diseaseName || tStatus('DISEASED')} (${tCrop(data.diseaseAnalysis.crop)})`,
          'info'
        );
      } else {
        showToast(tStatus('UNCERTAIN'), 'info');
      }
    } catch (err) {
      const msg = err.message || t('disease.analysisError');
      setApiError(msg);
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
    setDiseaseAnalysis(null);
    setSavedRecord(null);
    setApiError('');
    pendingRequestIdRef.current = '';
    setActiveTab('info');
  };

  const validationMeta = validationResult
    ? VALIDATION_META[validationResult.status] || VALIDATION_META.UNCERTAIN
    : null;
  const ValidationIcon = validationMeta?.icon || FiInfo;

  const diseaseStatusMeta = diseaseAnalysis
    ? DISEASE_STATUS_META[diseaseAnalysis.status] || DISEASE_STATUS_META.UNCERTAIN
    : null;
  const DiseaseStatusIcon = diseaseStatusMeta?.icon || FiInfo;

  const hasAreaEstimate =
    diseaseAnalysis &&
    typeof diseaseAnalysis.estimatedAffectedAreaPercent === 'number';
  const affectedPercent = hasAreaEstimate ? diseaseAnalysis.estimatedAffectedAreaPercent : 0;
  const healthyPercent = hasAreaEstimate ? Math.max(0, 100 - affectedPercent) : 0;

  const areaChartData = hasAreaEstimate
    ? [
        { name: tStatus('HEALTHY'), value: healthyPercent, color: '#16a34a' },
        { name: tStatus('DISEASED'), value: affectedPercent, color: '#dc2626' },
      ]
    : [];

  return (
    <div className="kv-page-stack">
      <Card>
        <SupportedCropsBar />
      </Card>

      <div className="kv-split-layout">
        <Card
          title={t('disease.uploadCardTitle')}
          subtitle={t('disease.uploadCardSub')}
          icon={FiActivity}
        >
          <ImageUploader
            files={files}
            onFilesChange={handleFilesChange}
            title={t('disease.uploaderTitle')}
            hint={t('disease.uploaderHint')}
            primaryActionLabel={
              analyzing ? t('disease.analyzingBtn') : t('disease.analyzeBtn')
            }
            onPrimaryAction={handleAnalyzeClick}
            actionLoading={analyzing}
            actionDisabled={analyzing}
          />
        </Card>

        <div className="kv-page-stack">
          <Card
            title={t('disease.validatedCropBadge')}
            subtitle={t('disease.uploadCardSub')}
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
                  {t('disease.newAnalysis')}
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
                    onClick={handleAnalyzeClick}
                  >
                    {t('common.retry')}
                  </Button>
                )}
              </div>
            )}

            {!validationResult && !apiError && (
              <EmptyState
                icon={FiCpu}
                title={analyzing ? t('disease.analyzingBtn') : t('disease.emptyTitle')}
                description={analyzing ? t('disease.progressText') : t('disease.emptyDesc')}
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
              title={t('disease.tabInfo')}
              subtitle={
                diseaseAnalysis
                  ? `${tCrop(diseaseAnalysis.crop)} — ${diseaseAnalysis.agent}`
                  : t('disease.emptyDesc')
              }
              icon={FiInfo}
              action={
                diseaseAnalysis && diseaseStatusMeta && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Badge variant={diseaseStatusMeta.variant} icon={DiseaseStatusIcon}>
                      {tStatus(diseaseAnalysis.status)}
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
              {!diseaseAnalysis ? (
                <EmptyState
                  icon={FiFileText}
                  title={t('disease.emptyTitle')}
                  description={t('disease.emptyDesc')}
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
                        {tCrop(diseaseAnalysis.crop)}
                      </div>
                      <h3 style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
                        {diseaseAnalysis.status === 'DISEASED'
                          ? diseaseAnalysis.diseaseName
                          : diseaseAnalysis.status === 'HEALTHY'
                            ? tStatus('HEALTHY')
                            : tStatus('UNCERTAIN')}
                      </h3>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <Badge variant="info">
                        {t('common.confidence')}: {diseaseAnalysis.confidence}%
                      </Badge>
                      <Badge variant={SEVERITY_BADGE[diseaseAnalysis.severity] || 'neutral'}>
                        {t('common.severity')}: {tStatus(diseaseAnalysis.severity)}
                      </Badge>
                    </div>
                  </div>

                  <Tabs tabs={resultTabs} activeTab={activeTab} onChange={setActiveTab} />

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
                            {tCrop(diseaseAnalysis.crop)}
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
                            {t('common.status')}
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                            {tStatus(diseaseAnalysis.status)}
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
                            {t('common.diseaseName')}
                          </div>
                          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                            {diseaseAnalysis.diseaseName ||
                              (diseaseAnalysis.status === 'HEALTHY'
                                ? t('common.noneDetected')
                                : tStatus('UNCERTAIN'))}
                          </div>
                        </div>
                      </div>

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('multi.summaryLabel')}
                        </h4>
                        <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                          {diseaseAnalysis.summary}
                        </p>
                      </div>

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('disease.explanation')}
                        </h4>
                        <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                          {diseaseAnalysis.diseaseExplanation}
                        </p>
                      </div>

                      <div className="kv-grid-2">
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('disease.symptomsObserved')}
                          </h4>
                          {renderBulletList(
                            diseaseAnalysis.symptoms,
                            t('disease.noSymptoms')
                          )}
                        </div>
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('disease.visualEvidence')}
                          </h4>
                          {renderBulletList(
                            diseaseAnalysis.visualEvidence,
                            t('disease.noVisualEvidence')
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === 'area' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {hasAreaEstimate ? (
                        <div className="kv-grid-2" style={{ alignItems: 'center' }}>
                          <div style={{ height: 220 }}>
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={areaChartData}
                                  dataKey="value"
                                  nameKey="name"
                                  cx="50%"
                                  cy="50%"
                                  innerRadius={52}
                                  outerRadius={82}
                                  paddingAngle={2}
                                >
                                  {areaChartData.map((entry) => (
                                    <Cell key={entry.name} fill={entry.color} />
                                  ))}
                                </Pie>
                                <Tooltip formatter={(value) => `${value}%`} />
                              </PieChart>
                            </ResponsiveContainer>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div
                              style={{
                                padding: '12px 14px',
                                border: '1px solid var(--kv-border)',
                                borderRadius: 'var(--kv-radius-sm)',
                                backgroundColor: 'var(--kv-success-bg)',
                              }}
                            >
                              <div style={{ fontSize: 12, color: 'var(--kv-primary-dark)' }}>
                                {tStatus('HEALTHY')}
                              </div>
                              <div
                                style={{
                                  fontSize: 20,
                                  fontWeight: 700,
                                  color: 'var(--kv-primary-dark)',
                                }}
                              >
                                {healthyPercent}%
                              </div>
                            </div>

                            <div
                              style={{
                                padding: '12px 14px',
                                border: '1px solid #fecaca',
                                borderRadius: 'var(--kv-radius-sm)',
                                backgroundColor: 'var(--kv-danger-bg)',
                              }}
                            >
                              <div style={{ fontSize: 12, color: '#991b1b' }}>
                                {t('disease.estimatedAffectedArea')}
                              </div>
                              <div style={{ fontSize: 20, fontWeight: 700, color: '#991b1b' }}>
                                {affectedPercent}%
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <EmptyState
                          icon={FiLayers}
                          title={t('disease.estimatedAffectedArea')}
                          description={t('disease.uncertainAreaNote')}
                        />
                      )}

                      <div className="kv-alert kv-alert-info">
                        <FiInfo size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{t('disease.disclaimer')}</span>
                      </div>
                    </div>
                  )}

                  {activeTab === 'severity' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '12px 14px',
                          border: '1px solid var(--kv-border)',
                          borderRadius: 'var(--kv-radius-sm)',
                          backgroundColor: 'var(--kv-surface-subtle)',
                        }}
                      >
                        <span style={{ fontSize: 14, fontWeight: 600 }}>
                          {t('disease.severityLabel')}
                        </span>
                        <Badge variant={SEVERITY_BADGE[diseaseAnalysis.severity] || 'neutral'}>
                          {tStatus(diseaseAnalysis.severity)}
                        </Badge>
                      </div>

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('disease.visualEvidence')}
                        </h4>
                        {renderBulletList(
                          diseaseAnalysis.visualEvidence,
                          t('disease.noVisualEvidence')
                        )}
                      </div>

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('disease.symptomsObserved')}
                        </h4>
                        {renderBulletList(
                          diseaseAnalysis.symptoms,
                          t('disease.noSymptoms')
                        )}
                      </div>
                    </div>
                  )}

                  {activeTab === 'management' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {diseaseAnalysis.possibleCauses?.length > 0 && (
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('disease.possibleCauses')}
                          </h4>
                          {renderBulletList(
                            diseaseAnalysis.possibleCauses,
                            t('disease.noCauses')
                          )}
                        </div>
                      )}

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('disease.managementRecommendations')}
                        </h4>
                        {renderBulletList(
                          diseaseAnalysis.managementRecommendations,
                          t('common.noItemsRecorded')
                        )}
                      </div>

                      {diseaseAnalysis.treatmentGuidance?.length > 0 && (
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                            {t('disease.treatmentGuidance')}
                          </h4>
                          {renderBulletList(
                            diseaseAnalysis.treatmentGuidance,
                            t('disease.noTreatment')
                          )}
                        </div>
                      )}

                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                          {t('disease.preventiveMeasures')}
                        </h4>
                        {renderBulletList(
                          diseaseAnalysis.preventiveMeasures,
                          t('disease.noPrevention')
                        )}
                      </div>
                    </div>
                  )}

                  {activeTab === 'chat' && (
                    <ContextAiChat
                      contextType="disease_detection"
                      recordId={savedRecord?.id || null}
                      analysisContext={diseaseAnalysis}
                      sessionKey={`disease-live:${savedRecord?.id || `${diseaseAnalysis.crop}-${diseaseAnalysis.status}`}`}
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

export default DiseaseDetectionPage;
