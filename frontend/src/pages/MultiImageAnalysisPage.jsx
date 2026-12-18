import { useRef, useState } from 'react';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiBarChart2,
  FiCheckCircle,
  FiHelpCircle,
  FiInfo,
  FiLayers,
  FiPieChart,
  FiRefreshCw,
  FiSlash,
  FiUpload,
  FiXCircle,
} from 'react-icons/fi';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Card from '../components/common/Card';
import ImageUploader from '../components/common/ImageUploader';
import StatCard from '../components/common/StatCard';
import EmptyState from '../components/common/EmptyState';
import SupportedCropsBar from '../components/common/SupportedCropsBar';
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import { MAX_BATCH_IMAGES } from '../utils/constants';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  createClientRequestId,
  runMultiImageAnalysis,
} from '../services/aiService';

const getItemBadge = (item, tStatus) => {
  if (item.processingStatus === 'REJECTED') {
    return { variant: 'danger', label: tStatus('REJECTED'), icon: FiXCircle };
  }
  if (item.processingStatus === 'NOT_PROCESSED' || item.processingStatus === 'FAILED') {
    return { variant: 'warning', label: tStatus('NOT_PROCESSED'), icon: FiSlash };
  }
  if (item.diseaseStatus === 'HEALTHY') {
    return { variant: 'success', label: tStatus('HEALTHY'), icon: FiCheckCircle };
  }
  if (item.diseaseStatus === 'DISEASED') {
    return { variant: 'danger', label: tStatus('DISEASED'), icon: FiAlertTriangle };
  }
  return { variant: 'warning', label: tStatus('UNCERTAIN'), icon: FiHelpCircle };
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
        <li key={`${idx}-${item.slice(0, 18)}`}>{item}</li>
      ))}
    </ul>
  );
};

const MultiImageAnalysisPage = () => {
  const { showToast } = useToast();
  const { t, tCrop, tStatus } = useLanguage();
  const [files, setFiles] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [batchResult, setBatchResult] = useState(null);
  const [previewMap, setPreviewMap] = useState({});
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [apiError, setApiError] = useState('');
  const analyzingRef = useRef(false);
  const pendingRequestIdRef = useRef('');

  const handleFilesChange = (nextFiles) => {
    setFiles(nextFiles);
    setBatchResult(null);
    setPreviewMap({});
    setSelectedIndex(null);
    setApiError('');
    pendingRequestIdRef.current = '';
  };

  const handleBatchAnalyze = async () => {
    if (!files.length || analyzingRef.current || analyzing) return;

    analyzingRef.current = true;
    const requestId = pendingRequestIdRef.current || createClientRequestId();
    pendingRequestIdRef.current = requestId;

    const currentPreviews = {};
    files.forEach((entry, idx) => {
      currentPreviews[idx] = entry.previewUrl;
    });

    setAnalyzing(true);
    setApiError('');
    setBatchResult(null);
    setSelectedIndex(null);
    setPreviewMap(currentPreviews);

    try {
      const response = await runMultiImageAnalysis(
        files.map((entry) => entry.file),
        requestId
      );
      const batch = response?.data?.batch;
      pendingRequestIdRef.current = '';
      setBatchResult(batch);

      if (batch?.items?.length) {
        setSelectedIndex(batch.items[0].index);
      }

      if (batch?.quotaExceeded) {
        showToast(
          batch.quotaErrorMessage || t('multi.quotaWarning'),
          'error'
        );
      } else {
        showToast(
          t('multi.batchCompletedToast', {
            analyzed: batch?.summary?.successfullyAnalyzed || 0,
            rejected: batch?.summary?.rejected || 0,
          }),
          'success'
        );
      }
    } catch (err) {
      const partialBatch = err.data?.error?.batch || null;
      if (partialBatch) {
        setBatchResult(partialBatch);
        if (partialBatch.items?.length) {
          setSelectedIndex(partialBatch.items[0].index);
        }
      }
      const msg = err.message || t('multi.batchError');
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
    setBatchResult(null);
    setPreviewMap({});
    setSelectedIndex(null);
    setApiError('');
    pendingRequestIdRef.current = '';
  };

  const summary = batchResult?.summary || null;
  const items = batchResult?.items || [];
  const selectedItem = items.find((item) => item.index === selectedIndex) || null;

  const healthChartData =
    summary && summary.healthy + summary.diseased > 0
      ? [
          { name: tStatus('HEALTHY'), value: summary.healthy, color: '#16a34a' },
          { name: tStatus('DISEASED'), value: summary.diseased, color: '#dc2626' },
        ]
      : [];

  const cropChartData = summary
    ? Object.entries(summary.cropDistribution || {}).map(([crop, count]) => ({
        crop: tCrop(crop),
        count,
      }))
    : [];

  const diseaseChartData = summary
    ? Object.entries(summary.diseaseDistribution || {}).map(([disease, count]) => ({
        disease,
        count,
      }))
    : [];

  return (
    <div className="kv-page-stack">
      <Card>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <SupportedCropsBar label={t('multi.supportedLabel')} />
          {(batchResult || apiError) && (
            <Button
              variant="secondary"
              size="sm"
              icon={FiRefreshCw}
              disabled={analyzing}
              onClick={handleReset}
            >
              {t('multi.newBatch')}
            </Button>
          )}
        </div>
      </Card>

      <div className="kv-split-layout">
        <Card
          title={t('multi.uploadTitle')}
          subtitle={t('multi.uploadSub', { max: MAX_BATCH_IMAGES })}
          icon={FiLayers}
        >
          <ImageUploader
            multiple
            maxFiles={MAX_BATCH_IMAGES}
            files={files}
            onFilesChange={handleFilesChange}
            title={t('multi.uploaderTitle')}
            hint={t('multi.uploaderHint')}
            primaryActionLabel={
              analyzing
                ? t('multi.processingBtn', { count: files.length, max: MAX_BATCH_IMAGES })
                : t('multi.analyzeBtn', { count: files.length, max: MAX_BATCH_IMAGES })
            }
            onPrimaryAction={handleBatchAnalyze}
            actionLoading={analyzing}
            actionDisabled={analyzing}
          />
        </Card>

        <div className="kv-page-stack">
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
                  onClick={handleBatchAnalyze}
                >
                  {t('common.retry')}
                </Button>
              )}
            </div>
          )}

          {batchResult?.quotaExceeded && !apiError && (
            <div className="kv-alert kv-alert-warning" role="alert">
              <FiAlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {batchResult.quotaErrorMessage || t('multi.quotaWarning')}
              </span>
            </div>
          )}

          {batchResult?.items?.some((item) => item.imageStorageError) && (
            <div className="kv-alert kv-alert-warning" role="alert">
              <FiAlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t('multi.cloudinaryWarning')}</span>
            </div>
          )}

          <section className="kv-grid-4" aria-label="Batch Overview Statistics">
            <StatCard
              label={t('multi.totalUploaded')}
              value={summary ? summary.totalUploaded : files.length}
              icon={FiUpload}
              tone="blue"
            />
            <StatCard
              label={t('multi.successfullyAnalyzed')}
              value={summary ? summary.successfullyAnalyzed : 0}
              icon={FiCheckCircle}
              tone="green"
            />
            <StatCard
              label={t('multi.rejected')}
              value={summary ? summary.rejected : 0}
              icon={FiXCircle}
              tone="red"
            />
            <StatCard
              label={t('multi.notProcessed')}
              value={summary ? summary.notProcessed : 0}
              icon={FiSlash}
              tone="amber"
            />
          </section>

          <section className="kv-grid-3" aria-label="Health Breakdown">
            <StatCard
              label={
                summary && summary.healthy + summary.diseased > 0
                  ? `${tStatus('HEALTHY')} (${summary.healthyPercentage}%)`
                  : tStatus('HEALTHY')
              }
              value={summary ? summary.healthy : 0}
              icon={FiCheckCircle}
              tone="green"
            />
            <StatCard
              label={
                summary && summary.healthy + summary.diseased > 0
                  ? `${tStatus('DISEASED')} (${summary.diseasedPercentage}%)`
                  : tStatus('DISEASED')
              }
              value={summary ? summary.diseased : 0}
              icon={FiAlertTriangle}
              tone="red"
            />
            <StatCard
              label={tStatus('UNCERTAIN')}
              value={summary ? summary.uncertain : 0}
              icon={FiHelpCircle}
              tone="amber"
            />
          </section>

          <div className="kv-grid-2">
            <Card
              title={t('multi.healthyDiseasedSplit')}
              subtitle={t('home.breakdownSub')}
              icon={FiPieChart}
            >
              {healthChartData.length > 0 ? (
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={healthChartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={78}
                        paddingAngle={3}
                      >
                        {healthChartData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState
                  icon={FiPieChart}
                  title={t('multi.emptyTitle')}
                  description={analyzing ? t('multi.processingBtn', { count: files.length, max: MAX_BATCH_IMAGES }) : t('multi.emptyDesc')}
                />
              )}
            </Card>

            <Card
              title={t('multi.cropDistribution')}
              subtitle={t('home.cropBreakdownSub')}
              icon={FiBarChart2}
            >
              {cropChartData.length > 0 ? (
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cropChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e1e8e3" />
                      <XAxis dataKey="crop" tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#15803d" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState
                  icon={FiBarChart2}
                  title={t('multi.noChartData')}
                  description={t('multi.emptyDesc')}
                />
              )}
            </Card>
          </div>

          {diseaseChartData.length > 0 && (
            <Card
              title={t('multi.diseaseDistribution')}
              subtitle={t('home.frequentDiseasesSub')}
              icon={FiAlertTriangle}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {diseaseChartData.map((entry) => (
                  <Badge key={entry.disease} variant="danger" icon={FiAlertTriangle}>
                    {entry.disease}: {entry.count}
                  </Badge>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      <div className="kv-split-layout">
        <Card
          title={t('multi.resultsTitle')}
          subtitle={t('multi.resultsSub')}
          icon={FiLayers}
        >
          {items.length === 0 ? (
            <EmptyState
              icon={FiLayers}
              title={analyzing ? t('multi.processingBtn', { count: files.length, max: MAX_BATCH_IMAGES }) : t('multi.emptyTitle')}
              description={t('multi.emptyDesc')}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {items.map((item) => {
                const badgeMeta = getItemBadge(item, tStatus);
                const BadgeIcon = badgeMeta.icon;
                const thumbSrc = item.imageUrl || previewMap[item.index];
                const isSelected = selectedIndex === item.index;

                return (
                  <button
                    key={`${item.index}-${item.fileName}`}
                    type="button"
                    onClick={() => setSelectedIndex(item.index)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: 12,
                      borderRadius: 'var(--kv-radius-md)',
                      border: isSelected
                        ? '2px solid var(--kv-primary)'
                        : '1px solid var(--kv-border)',
                      backgroundColor: isSelected
                        ? 'var(--kv-primary-light)'
                        : 'var(--kv-surface)',
                      textAlign: 'left',
                      width: '100%',
                    }}
                  >
                    <div
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: 'var(--kv-radius-sm)',
                        overflow: 'hidden',
                        backgroundColor: 'var(--kv-surface-subtle)',
                        border: '1px solid var(--kv-border)',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={item.fileName}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <FiLayers size={20} color="var(--kv-text-muted)" />
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.fileName}
                        </span>
                        <Badge variant={badgeMeta.variant} icon={BadgeIcon}>
                          {badgeMeta.label}
                        </Badge>
                      </div>

                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--kv-text-secondary)',
                          marginTop: 4,
                        }}
                      >
                        {item.processingStatus === 'ANALYZED'
                          ? `${tCrop(item.crop)} — ${
                              item.diseaseName ||
                              (item.diseaseStatus === 'HEALTHY'
                                ? tStatus('HEALTHY')
                                : tStatus('UNCERTAIN'))
                            }${typeof item.confidence === 'number' ? ` (${item.confidence}%)` : ''}`
                          : item.rejectionReason || tStatus(item.validationStatus)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        <Card
          title={t('multi.itemInspectionTitle', { num: selectedItem ? selectedItem.index + 1 : '-' })}
          subtitle={selectedItem ? selectedItem.fileName : t('multi.resultsSub')}
          icon={FiInfo}
        >
          {!selectedItem ? (
            <EmptyState
              icon={FiInfo}
              title={t('multi.emptyTitle')}
              description={t('multi.resultsSub')}
            />
          ) : selectedItem.processingStatus !== 'ANALYZED' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Badge variant={getItemBadge(selectedItem, tStatus).variant}>
                  {getItemBadge(selectedItem, tStatus).label}
                </Badge>
                <Badge variant="neutral">
                  {t('common.status')}: {tStatus(selectedItem.validationStatus)}
                </Badge>
              </div>
              <div
                className={`kv-alert ${
                  selectedItem.processingStatus === 'REJECTED'
                    ? 'kv-alert-danger'
                    : 'kv-alert-warning'
                }`}
              >
                <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  {selectedItem.rejectionReason || tStatus('NOT_PROCESSED')}
                </span>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Badge variant={getItemBadge(selectedItem, tStatus).variant}>
                  {getItemBadge(selectedItem, tStatus).label}
                </Badge>
                {selectedItem.crop && <Badge variant="success">{tCrop(selectedItem.crop)}</Badge>}
                {typeof selectedItem.confidence === 'number' && (
                  <Badge variant="info">
                    {t('common.confidence')}: {selectedItem.confidence}%
                  </Badge>
                )}
                {selectedItem.severity && (
                  <Badge variant="neutral">
                    {t('common.severity')}: {tStatus(selectedItem.severity)}
                  </Badge>
                )}
                {typeof selectedItem.estimatedAffectedAreaPercent === 'number' && (
                  <Badge variant="neutral">
                    {t('multi.affectedAreaLabel')}: {selectedItem.estimatedAffectedAreaPercent}%
                  </Badge>
                )}
              </div>

              {selectedItem.diseaseName && (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                    {t('common.diseaseName')}
                  </div>
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>{selectedItem.diseaseName}</h3>
                </div>
              )}

              {selectedItem.summary && (
                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('multi.summaryLabel')}
                  </h4>
                  <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                    {selectedItem.summary}
                  </p>
                </div>
              )}

              {selectedItem.diseaseExplanation && (
                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('disease.explanation')}
                  </h4>
                  <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                    {selectedItem.diseaseExplanation}
                  </p>
                </div>
              )}

              <div className="kv-grid-2">
                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('multi.symptomsLabel')}
                  </h4>
                  {renderBulletList(
                    selectedItem.symptoms,
                    t('disease.noSymptoms')
                  )}
                </div>

                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('disease.visualEvidence')}
                  </h4>
                  {renderBulletList(
                    selectedItem.visualEvidence,
                    t('disease.noVisualEvidence')
                  )}
                </div>
              </div>

              <div className="kv-grid-2">
                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('multi.managementLabel')}
                  </h4>
                  {renderBulletList(
                    selectedItem.managementRecommendations,
                    t('common.noItemsRecorded')
                  )}
                </div>

                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('disease.preventiveMeasures')}
                  </h4>
                  {renderBulletList(
                    selectedItem.preventiveMeasures,
                    t('disease.noPrevention')
                  )}
                </div>
              </div>

              {selectedItem.treatmentGuidance?.length > 0 && (
                <div>
                  <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                    {t('disease.treatmentGuidance')}
                  </h4>
                  {renderBulletList(
                    selectedItem.treatmentGuidance,
                    t('disease.noTreatment')
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default MultiImageAnalysisPage;
