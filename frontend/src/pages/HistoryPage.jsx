import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FiActivity,
  FiAlertCircle,
  FiAlertTriangle,
  FiArrowLeft,
  FiBarChart2,
  FiBookOpen,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiEye,
  FiFileText,
  FiHelpCircle,
  FiImage,
  FiInfo,
  FiLayers,
  FiList,
  FiLoader,
  FiMessageSquare,
  FiPieChart,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiSlash,
  FiTrash2,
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
import ContextAiChat from '../components/ai/ContextAiChat';
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import ConfirmModal from '../components/common/ConfirmModal';
import EmptyState from '../components/common/EmptyState';
import StatCard from '../components/common/StatCard';
import Tabs from '../components/common/Tabs';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  deleteHistoryRecord,
  fetchHistory,
  fetchHistoryDetail,
} from '../services/historyService';
import { SUPPORTED_CROPS } from '../utils/constants';

const DISEASE_TAB_DEFS = [
  { id: 'info', labelKey: 'disease.tabInfo', icon: FiFileText },
  { id: 'area', labelKey: 'disease.tabArea', icon: FiLayers },
  { id: 'severity', labelKey: 'disease.tabSeverity', icon: FiAlertTriangle },
  { id: 'management', labelKey: 'disease.tabManagement', icon: FiShield },
  { id: 'chat', labelKey: 'disease.tabChat', icon: FiMessageSquare },
];

const PLANT_TAB_DEFS = [
  { id: 'info', labelKey: 'plant.tabInfo', icon: FiInfo },
  { id: 'details', labelKey: 'plant.tabDetails', icon: FiList },
  { id: 'uses', labelKey: 'plant.tabUses', icon: FiBookOpen },
  { id: 'chat', labelKey: 'plant.tabChat', icon: FiMessageSquare },
];

const TYPE_META = {
  disease_detection: { labelKey: 'history.diseaseTab', variant: 'info', icon: FiActivity },
  plant_identification: { labelKey: 'history.plantTab', variant: 'success', icon: FiSearch },
  multi_image_analysis: { labelKey: 'history.multiTab', variant: 'neutral', icon: FiLayers },
};

const getStatusBadgeVariant = (status) => {
  if (status === 'HEALTHY' || status === 'IDENTIFIED' || status === 'COMPLETED') {
    return 'success';
  }
  if (status === 'DISEASED' || status === 'REJECTED') {
    return 'danger';
  }
  if (
    status === 'UNCERTAIN' ||
    status === 'COMPLETED_WITH_REJECTIONS' ||
    status === 'PARTIAL_QUOTA_EXCEEDED' ||
    status === 'NOT_PROCESSED'
  ) {
    return 'warning';
  }
  return 'neutral';
};

const formatDateTime = (value, locale = 'en-IN', fallback = 'Unavailable') => {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const formatBytes = (bytes) => {
  if (typeof bytes !== 'number' || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const SafeThumbnail = ({ src, alt, size = 46 }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className="kv-history-thumb-fallback"
        style={{ width: size, height: size }}
        aria-label="No stored image preview"
      >
        <FiImage size={Math.max(16, Math.round(size * 0.4))} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className="kv-history-thumb"
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
};

const OriginalImageViewer = ({ src, alt, storageStatus, metadata, t }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <EmptyState
        icon={FiImage}
        title={t('history.noImageStored')}
        description={t('history.noImageStored')}
      />
    );
  }

  const sizeLabel = formatBytes(metadata?.sizeBytes);

  return (
    <div className="kv-preview-box">
      <img
        src={src}
        alt={alt}
        className="kv-preview-img"
        onError={() => setFailed(true)}
      />
      <div className="kv-preview-meta">
        <span>{t('common.cloudinaryImage')} ({storageStatus || 'STORED'})</span>
        <span>
          {metadata?.mimeType || 'image'}
          {sizeLabel ? ` • ${sizeLabel}` : ''}
        </span>
      </div>
    </div>
  );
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
        <li key={`${idx}-${String(item).slice(0, 20)}`}>{item}</li>
      ))}
    </ul>
  );
};

const getBatchItemBadge = (item, tStatus) => {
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

const HistoryPage = () => {
  const { showToast } = useToast();
  const { t, tCrop, tStatus, isKannada, locale } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkType = searchParams.get('type') || '';
  const deepLinkId = searchParams.get('id') || '';

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [analysisType, setAnalysisType] = useState('all');
  const [cropFilter, setCropFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);

  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    totalItems: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [stats, setStats] = useState({
    totalAnalyses: 0,
    diseasedDetections: 0,
    healthyDetections: 0,
    plantIdentifications: 0,
    multiImageBatches: 0,
  });

  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [diseaseTab, setDiseaseTab] = useState('info');
  const [plantTab, setPlantTab] = useState('info');
  const [selectedBatchItemIndex, setSelectedBatchItemIndex] = useState(null);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [search]);

  const loadHistory = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    try {
      const response = await fetchHistory({
        type: analysisType,
        crop: cropFilter,
        status: statusFilter,
        search: debouncedSearch,
        date: dateFilter,
        page,
        limit: 10,
      });

      const data = response?.data || {};
      setRecords(data.records || []);
      if (data.pagination) setPagination(data.pagination);
      if (data.stats) setStats(data.stats);
    } catch (err) {
      setListError(err.message || 'Unable to fetch saved analysis history.');
    } finally {
      setLoadingList(false);
    }
  }, [analysisType, cropFilter, statusFilter, debouncedSearch, dateFilter, page]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleOpenDetail = useCallback(async (item) => {
    setLoadingDetail(true);
    setDetailError('');
    setDiseaseTab('info');
    setPlantTab('info');
    setSelectedBatchItemIndex(null);

    try {
      const response = await fetchHistoryDetail(item.analysisType, item.id);
      const record = response?.data?.record || null;
      setSelectedRecord(record);
      if (record?.analysisType === 'multi_image_analysis' && record.items?.length) {
        setSelectedBatchItemIndex(record.items[0].index);
      }
    } catch (err) {
      const msg = err.message || 'Unable to load analysis details.';
      setDetailError(msg);
      showToast(msg, 'error');
    } finally {
      setLoadingDetail(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (deepLinkId) {
      handleOpenDetail({
        id: deepLinkId,
        analysisType: deepLinkType || undefined,
      });
    }
  }, [deepLinkId, deepLinkType, handleOpenDetail]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);

    try {
      const res = await deleteHistoryRecord(deleteTarget.analysisType, deleteTarget.id);
      const deletedCount = res?.data?.cloudinary?.deletedCount ?? 0;

      if (selectedRecord?.id === deleteTarget.id) {
        setSelectedRecord(null);
        setDetailError('');
        if (deepLinkId) {
          setSearchParams({}, { replace: true });
        }
      }

      showToast(
        deletedCount > 0
          ? `Record and ${deletedCount} Cloudinary image(s) permanently deleted.`
          : 'History record permanently deleted.',
        'success'
      );
      setDeleteTarget(null);
      await loadHistory();
    } catch (err) {
      showToast(err.message || 'Permanent deletion failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setAnalysisType('all');
    setCropFilter('all');
    setStatusFilter('all');
    setDateFilter('');
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(debouncedSearch) ||
    analysisType !== 'all' ||
    cropFilter !== 'all' ||
    statusFilter !== 'all' ||
    Boolean(dateFilter);

  // Render full Detail View when a record is opened
  if (selectedRecord || loadingDetail) {
    const diseaseAnalysis = selectedRecord?.aiResult?.diseaseAnalysis || null;
    const plantIdentification = selectedRecord?.aiResult?.plantIdentification || null;
    const batchItems = selectedRecord?.items || [];
    const selectedBatchItem =
      batchItems.find((item) => item.index === selectedBatchItemIndex) || null;

    const hasAreaEstimate =
      diseaseAnalysis &&
      typeof diseaseAnalysis.estimatedAffectedAreaPercent === 'number';
    const affectedPercent = hasAreaEstimate ? diseaseAnalysis.estimatedAffectedAreaPercent : 0;
    const healthyPercent = hasAreaEstimate ? Math.max(0, 100 - affectedPercent) : 0;
    const areaChartData = hasAreaEstimate
      ? [
          { name: tStatus('HEALTHY'), value: healthyPercent, color: '#16a34a' },
          { name: t('disease.estimatedAffectedArea'), value: affectedPercent, color: '#dc2626' },
        ]
      : [];

    const batchSummary = selectedRecord?.summary || null;
    const batchHealthData =
      batchSummary && batchSummary.healthy + batchSummary.diseased > 0
        ? [
            { name: tStatus('HEALTHY'), value: batchSummary.healthy, color: '#16a34a' },
            { name: tStatus('DISEASED'), value: batchSummary.diseased, color: '#dc2626' },
          ]
        : [];
    const batchCropData = batchSummary
      ? Object.entries(batchSummary.cropDistribution || {}).map(([crop, count]) => ({
          crop,
          count,
        }))
      : [];

    const diseaseTabs = DISEASE_TAB_DEFS.map((tab) => ({ ...tab, label: t(tab.labelKey) }));
    const plantTabs = PLANT_TAB_DEFS.map((tab) => ({ ...tab, label: t(tab.labelKey) }));

    return (
      <div className="kv-page-stack">
        <Card>
          <div className="kv-history-detail-bar">
            <Button
              variant="secondary"
              size="sm"
              icon={FiArrowLeft}
              onClick={() => {
                setSelectedRecord(null);
                setDetailError('');
                if (deepLinkId) {
                  setSearchParams({}, { replace: true });
                }
              }}
            >
              {t('history.closeDetail')}
            </Button>

            {selectedRecord && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Badge variant={TYPE_META[selectedRecord.analysisType]?.variant || 'neutral'}>
                  {TYPE_META[selectedRecord.analysisType]?.labelKey
                    ? t(TYPE_META[selectedRecord.analysisType].labelKey)
                    : selectedRecord.analysisType}
                </Badge>
                <Badge variant="neutral" icon={FiClock}>
                  {formatDateTime(selectedRecord.createdAt, locale, t('common.unavailable'))}
                </Badge>
                <Button
                  variant="danger"
                  size="sm"
                  icon={FiTrash2}
                  onClick={() =>
                    setDeleteTarget({
                      id: selectedRecord.id,
                      analysisType: selectedRecord.analysisType,
                      title:
                        selectedRecord.diseaseName ||
                        selectedRecord.commonName ||
                        tCrop(selectedRecord.crop) ||
                        selectedRecord.id,
                    })
                  }
                >
                  {t('uploader.remove')}
                </Button>
              </div>
            )}
          </div>
        </Card>

        {isKannada && !loadingDetail && selectedRecord && (
          <div className="kv-alert kv-alert-info">
            <FiInfo size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{t('history.legacyEnglishNote')}</span>
          </div>
        )}

        {loadingDetail && (
          <Card>
            <div className="kv-weather-loading">
              <FiLoader size={22} className="kv-spin" color="var(--kv-primary)" />
              <span>{t('history.detailLoading')}</span>
            </div>
          </Card>
        )}

        {detailError && (
          <div className="kv-alert kv-alert-danger" role="alert">
            <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{detailError}</span>
          </div>
        )}

        {!loadingDetail && selectedRecord?.analysisType === 'disease_detection' && diseaseAnalysis && (
          <div className="kv-split-layout">
            <Card title={t('common.cloudinaryImage')} icon={FiImage}>
              <OriginalImageViewer
                src={selectedRecord.imageUrl}
                alt={`${selectedRecord.crop} analysis`}
                storageStatus={selectedRecord.imageStorageStatus}
                metadata={selectedRecord.imageMetadata}
                t={t}
              />
            </Card>

            <Card
              title={`${tCrop(selectedRecord.crop)} — ${t('history.diseaseDetailTitle')}`}
              subtitle={`${t('common.savedRecordId')}: ${selectedRecord.id}`}
              icon={FiActivity}
              action={
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Badge variant={getStatusBadgeVariant(selectedRecord.status)}>
                    {tStatus(selectedRecord.status)}
                  </Badge>
                  <Badge variant="info">
                    {t('common.confidence')}: {selectedRecord.confidence}%
                  </Badge>
                </div>
              }
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <Tabs tabs={diseaseTabs} activeTab={diseaseTab} onChange={setDiseaseTab} />

                {diseaseTab === 'info' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className="kv-grid-3">
                      <div className="kv-weather-metric-tile">
                        <span className="kv-weather-metric-label">{t('common.crop')}</span>
                        <strong>{tCrop(diseaseAnalysis.crop)}</strong>
                      </div>
                      <div className="kv-weather-metric-tile">
                        <span className="kv-weather-metric-label">{t('common.diseaseName')}</span>
                        <strong>
                          {diseaseAnalysis.diseaseName ||
                            (diseaseAnalysis.status === 'HEALTHY'
                              ? tStatus('HEALTHY')
                              : tStatus('UNCERTAIN'))}
                        </strong>
                      </div>
                      <div className="kv-weather-metric-tile">
                        <span className="kv-weather-metric-label">{t('common.severity')}</span>
                        <strong>{tStatus(diseaseAnalysis.severity)}</strong>
                      </div>
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                        {t('multi.summaryLabel')}
                      </h4>
                      <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                        {diseaseAnalysis.summary}
                      </p>
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                        {t('disease.explanation')}
                      </h4>
                      <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                        {diseaseAnalysis.diseaseExplanation}
                      </p>
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                        {t('disease.symptomsObserved')}
                      </h4>
                      {renderBulletList(diseaseAnalysis.symptoms, t('disease.noSymptoms'))}
                    </div>
                  </div>
                )}

                {diseaseTab === 'area' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {hasAreaEstimate ? (
                      <div className="kv-grid-2" style={{ alignItems: 'center' }}>
                        <div style={{ height: 210 }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={areaChartData}
                                dataKey="value"
                                nameKey="name"
                                cx="50%"
                                cy="50%"
                                innerRadius={48}
                                outerRadius={78}
                                paddingAngle={2}
                              >
                                {areaChartData.map((entry) => (
                                  <Cell key={entry.name} fill={entry.color} />
                                ))}
                              </Pie>
                              <Tooltip formatter={(val) => `${val}%`} />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <div className="kv-weather-metric-tile">
                            <span className="kv-weather-metric-label">{tStatus('HEALTHY')}</span>
                            <strong>{healthyPercent}%</strong>
                          </div>
                          <div className="kv-weather-metric-tile">
                            <span className="kv-weather-metric-label">
                              {t('disease.estimatedAffectedArea')}
                            </span>
                            <strong>{affectedPercent}%</strong>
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
                  </div>
                )}

                {diseaseTab === 'severity' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className="kv-weather-metric-tile">
                      <span className="kv-weather-metric-label">{t('disease.severityLabel')}</span>
                      <strong>{tStatus(diseaseAnalysis.severity)}</strong>
                    </div>
                    <div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                        {t('disease.visualEvidence')}
                      </h4>
                      {renderBulletList(
                        diseaseAnalysis.visualEvidence,
                        t('disease.noVisualEvidence')
                      )}
                    </div>
                  </div>
                )}

                {diseaseTab === 'management' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                        {t('disease.managementRecommendations')}
                      </h4>
                      {renderBulletList(
                        diseaseAnalysis.managementRecommendations,
                        t('common.noItemsRecorded')
                      )}
                    </div>
                    {diseaseAnalysis.treatmentGuidance?.length > 0 && (
                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                          {t('disease.treatmentGuidance')}
                        </h4>
                        {renderBulletList(
                          diseaseAnalysis.treatmentGuidance,
                          t('disease.noTreatment')
                        )}
                      </div>
                    )}
                    <div>
                      <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                        {t('disease.preventiveMeasures')}
                      </h4>
                      {renderBulletList(
                        diseaseAnalysis.preventiveMeasures,
                        t('disease.noPrevention')
                      )}
                    </div>
                  </div>
                )}

                {diseaseTab === 'chat' && (
                  <ContextAiChat
                    contextType="disease_detection"
                    recordId={selectedRecord.id}
                    analysisContext={diseaseAnalysis}
                    sessionKey={`history-disease:${selectedRecord.id}`}
                  />
                )}
              </div>
            </Card>
          </div>
        )}

        {!loadingDetail &&
          selectedRecord?.analysisType === 'plant_identification' &&
          plantIdentification && (
            <div className="kv-split-layout">
              <Card title={t('common.cloudinaryImage')} icon={FiImage}>
                <OriginalImageViewer
                  src={selectedRecord.imageUrl}
                  alt={selectedRecord.commonName || 'Plant identification'}
                  storageStatus={selectedRecord.imageStorageStatus}
                  metadata={selectedRecord.imageMetadata}
                  t={t}
                />
              </Card>

              <Card
                title={`${plantIdentification.commonName || tCrop(selectedRecord.crop) || t('history.plantDetailTitle')}`}
                subtitle={plantIdentification.scientificName || `${t('common.savedRecordId')}: ${selectedRecord.id}`}
                icon={FiSearch}
                action={
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Badge variant={getStatusBadgeVariant(selectedRecord.status)}>
                      {tStatus(selectedRecord.status)}
                    </Badge>
                    <Badge variant="info">
                      {t('common.confidence')}: {selectedRecord.confidence}%
                    </Badge>
                  </div>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <Tabs tabs={plantTabs} activeTab={plantTab} onChange={setPlantTab} />

                  {plantTab === 'info' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="kv-grid-3">
                        <div className="kv-weather-metric-tile">
                          <span className="kv-weather-metric-label">{t('common.crop')}</span>
                          <strong>
                            {plantIdentification.crop
                              ? tCrop(plantIdentification.crop)
                              : tStatus('UNCERTAIN')}
                          </strong>
                        </div>
                        <div className="kv-weather-metric-tile">
                          <span className="kv-weather-metric-label">{t('common.commonName')}</span>
                          <strong>{plantIdentification.commonName || t('common.unavailable')}</strong>
                        </div>
                        <div className="kv-weather-metric-tile">
                          <span className="kv-weather-metric-label">
                            {t('common.scientificName')}
                          </span>
                          <strong style={{ fontStyle: 'italic' }}>
                            {plantIdentification.scientificName || t('common.unavailable')}
                          </strong>
                        </div>
                      </div>
                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                          {t('plant.botanicalDescription')}
                        </h4>
                        <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                          {plantIdentification.plantDescription}
                        </p>
                      </div>
                    </div>
                  )}

                  {plantTab === 'details' && (
                    <div className="kv-grid-2">
                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                          {t('plant.visualCharacteristics')}
                        </h4>
                        {renderBulletList(
                          plantIdentification.visualCharacteristics,
                          t('plant.noCharacteristics')
                        )}
                      </div>
                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                          {t('plant.keyTraits')}
                        </h4>
                        {renderBulletList(
                          plantIdentification.keyTraits,
                          t('plant.noKeyTraits')
                        )}
                      </div>
                    </div>
                  )}

                  {plantTab === 'uses' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div>
                        <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                          {t('plant.agriculturalImportance')}
                        </h4>
                        <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                          {plantIdentification.agriculturalImportance}
                        </p>
                      </div>
                      <div className="kv-grid-2">
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
                            {t('plant.commonUses')}
                          </h4>
                          {renderBulletList(
                            plantIdentification.commonUses,
                            t('plant.noCommonUses')
                          )}
                        </div>
                        <div>
                          <h4 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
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

                  {plantTab === 'chat' && (
                    <ContextAiChat
                      contextType="plant_identification"
                      recordId={selectedRecord.id}
                      analysisContext={plantIdentification}
                      sessionKey={`history-plant:${selectedRecord.id}`}
                    />
                  )}
                </div>
              </Card>
            </div>
          )}

        {!loadingDetail && selectedRecord?.analysisType === 'multi_image_analysis' && (
          <div className="kv-page-stack">
            <section className="kv-grid-4">
              <StatCard
                label={t('multi.totalUploaded')}
                value={batchSummary?.totalUploaded || batchItems.length}
                icon={FiLayers}
                tone="blue"
              />
              <StatCard
                label={t('multi.successfullyAnalyzed')}
                value={batchSummary?.successfullyAnalyzed || 0}
                icon={FiCheckCircle}
                tone="green"
              />
              <StatCard
                label={tStatus('DISEASED')}
                value={batchSummary?.diseased || 0}
                icon={FiAlertTriangle}
                tone="red"
              />
              <StatCard
                label={t('multi.rejected')}
                value={(batchSummary?.rejected || 0) + (batchSummary?.notProcessed || 0)}
                icon={FiXCircle}
                tone="amber"
              />
            </section>

            {(batchHealthData.length > 0 || batchCropData.length > 0) && (
              <div className="kv-grid-2">
                <Card title={t('multi.healthyDiseasedSplit')} icon={FiPieChart}>
                  {batchHealthData.length > 0 ? (
                    <div style={{ height: 200 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={batchHealthData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={45}
                            outerRadius={72}
                            paddingAngle={3}
                          >
                            {batchHealthData.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyState icon={FiPieChart} title={t('multi.emptyTitle')} description={t('multi.noChartData')} />
                  )}
                </Card>

                <Card title={t('multi.cropDistribution')} icon={FiBarChart2}>
                  {batchCropData.length > 0 ? (
                    <div style={{ height: 200 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={batchCropData.map((c) => ({ ...c, cropLabel: tCrop(c.crop) }))}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e1e8e3" />
                          <XAxis dataKey="cropLabel" tick={{ fontSize: 12 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#15803d" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyState icon={FiBarChart2} title={t('multi.noChartData')} description={t('multi.noChartData')} />
                  )}
                </Card>
              </div>
            )}

            <div className="kv-split-layout">
              <Card
                title={t('history.batchItemsLabel', { count: batchItems.length })}
                subtitle={`${t('common.savedRecordId')}: ${selectedRecord.batchId}`}
                icon={FiLayers}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {batchItems.map((item) => {
                    const bMeta = getBatchItemBadge(item, tStatus);
                    const isSelected = selectedBatchItemIndex === item.index;
                    return (
                      <button
                        key={`${item.index}-${item.fileName}`}
                        type="button"
                        onClick={() => setSelectedBatchItemIndex(item.index)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: 10,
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
                        <SafeThumbnail src={item.imageUrl} alt={item.fileName} size={52} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <strong
                              style={{
                                fontSize: 13,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.fileName}
                            </strong>
                            <Badge variant={bMeta.variant}>{bMeta.label}</Badge>
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--kv-text-secondary)', marginTop: 3 }}>
                            {item.processingStatus === 'ANALYZED'
                              ? `${tCrop(item.crop)} — ${item.diseaseName || tStatus(item.diseaseStatus)}`
                              : item.rejectionReason || tStatus(item.validationStatus)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Card>

              <Card
                title={selectedBatchItem ? selectedBatchItem.fileName : t('multi.itemInspectionTitle', { num: '-' })}
                icon={FiInfo}
              >
                {!selectedBatchItem ? (
                  <EmptyState
                    icon={FiInfo}
                    title={t('multi.emptyTitle')}
                    description={t('multi.resultsSub')}
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <OriginalImageViewer
                      src={selectedBatchItem.imageUrl}
                      alt={selectedBatchItem.fileName}
                      storageStatus={selectedBatchItem.imageStorageStatus}
                      metadata={{
                        mimeType: selectedBatchItem.mimeType,
                        sizeBytes: selectedBatchItem.sizeBytes,
                      }}
                      t={t}
                    />

                    {selectedBatchItem.processingStatus !== 'ANALYZED' ? (
                      <div
                        className={`kv-alert ${
                          selectedBatchItem.processingStatus === 'REJECTED'
                            ? 'kv-alert-danger'
                            : 'kv-alert-warning'
                        }`}
                      >
                        <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>
                          {selectedBatchItem.rejectionReason ||
                            `${t('common.status')}: ${tStatus(selectedBatchItem.validationStatus)}`}
                        </span>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <Badge variant={getStatusBadgeVariant(selectedBatchItem.diseaseStatus)}>
                            {tStatus(selectedBatchItem.diseaseStatus)}
                          </Badge>
                          {selectedBatchItem.crop && (
                            <Badge variant="success">{tCrop(selectedBatchItem.crop)}</Badge>
                          )}
                          {typeof selectedBatchItem.confidence === 'number' && (
                            <Badge variant="info">
                              {t('common.confidence')}: {selectedBatchItem.confidence}%
                            </Badge>
                          )}
                          {selectedBatchItem.severity && (
                            <Badge variant="neutral">
                              {t('common.severity')}: {tStatus(selectedBatchItem.severity)}
                            </Badge>
                          )}
                        </div>
                        {selectedBatchItem.summary && (
                          <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)' }}>
                            {selectedBatchItem.summary}
                          </p>
                        )}
                        <div>
                          <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                            {t('multi.symptomsLabel')}
                          </h4>
                          {renderBulletList(selectedBatchItem.symptoms, t('disease.noSymptoms'))}
                        </div>
                        <div>
                          <h4 style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                            {t('multi.managementLabel')}
                          </h4>
                          {renderBulletList(
                            selectedBatchItem.managementRecommendations,
                            t('common.noItemsRecorded')
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        <ConfirmModal
          isOpen={Boolean(deleteTarget)}
          title={t('uploader.remove')}
          message={`${deleteTarget?.title || ''}`}
          confirmLabel={deleting ? t('common.loading') : t('uploader.remove')}
          cancelLabel={t('common.cancel')}
          confirmLoading={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => !deleting && setDeleteTarget(null)}
        />
      </div>
    );
  }

  return (
    <div className="kv-page-stack">
      <section className="kv-grid-4" aria-label="History Summary">
        <StatCard label={t('history.totalRecords')} value={stats.totalAnalyses} icon={FiClock} tone="green" />
        <StatCard
          label={t('home.diseasedDetections')}
          value={stats.diseasedDetections}
          icon={FiAlertTriangle}
          tone="red"
        />
        <StatCard
          label={t('home.healthyDetections')}
          value={stats.healthyDetections}
          icon={FiCheckCircle}
          tone="green"
        />
        <StatCard
          label={t('history.plantRecords')}
          value={stats.plantIdentifications}
          icon={FiSearch}
          tone="blue"
        />
      </section>

      <Card
        title={t('nav.history')}
        subtitle={t('history.subtitle')}
        icon={FiSearch}
        action={
          <div style={{ display: 'flex', gap: 8 }}>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={handleResetFilters}>
                {t('uploader.clearAll')}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={FiRefreshCw}
              onClick={loadHistory}
              loading={loadingList}
            >
              {t('common.refresh')}
            </Button>
          </div>
        }
      >
        <div className="kv-filter-bar">
          <div className="kv-input-icon-wrap">
            <FiSearch size={15} className="kv-input-icon" />
            <input
              type="text"
              className="kv-input kv-input-with-icon"
              placeholder={t('history.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t('nav.history')}
            />
          </div>

          <select
            className="kv-select"
            value={analysisType}
            onChange={(e) => {
              setAnalysisType(e.target.value);
              setPage(1);
            }}
            aria-label={t('nav.history')}
          >
            <option value="all">{t('history.allTab')}</option>
            <option value="disease_detection">{t('history.diseaseTab')}</option>
            <option value="plant_identification">{t('history.plantTab')}</option>
            <option value="multi_image_analysis">{t('history.multiTab')}</option>
          </select>

          <select
            className="kv-select"
            value={cropFilter}
            onChange={(e) => {
              setCropFilter(e.target.value);
              setPage(1);
            }}
            aria-label={t('common.crop')}
          >
            <option value="all">{t('history.allCrops')}</option>
            {SUPPORTED_CROPS.map((crop) => (
              <option key={crop} value={crop}>
                {tCrop(crop)}
              </option>
            ))}
          </select>

          <select
            className="kv-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label={t('common.status')}
          >
            <option value="all">{t('history.allStatuses')}</option>
            <option value="healthy">{tStatus('HEALTHY')}</option>
            <option value="diseased">{tStatus('DISEASED')}</option>
            <option value="uncertain">{tStatus('UNCERTAIN')}</option>
            <option value="identified">{tStatus('IDENTIFIED')}</option>
          </select>

          <input
            type="date"
            className="kv-input"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            aria-label={t('common.createdAt')}
          />
        </div>
      </Card>

      <Card
        title={t('nav.history')}
        subtitle={t('history.subtitle')}
        icon={FiClock}
        action={<Badge variant="neutral">{t('history.recordsShown', { count: pagination.totalItems })}</Badge>}
      >
        {listError && (
          <div
            className="kv-alert kv-alert-danger"
            style={{ marginBottom: 14, justifyContent: 'space-between', alignItems: 'center' }}
            role="alert"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FiAlertCircle size={17} />
              <span>{listError}</span>
            </div>
            <Button variant="secondary" size="sm" icon={FiRefreshCw} onClick={loadHistory}>
              {t('common.retry')}
            </Button>
          </div>
        )}

        {loadingList ? (
          <div className="kv-weather-loading" style={{ padding: '18px 4px' }}>
            <FiLoader size={22} className="kv-spin" color="var(--kv-primary)" />
            <span>{t('history.loadingHistory')}</span>
          </div>
        ) : records.length === 0 ? (
          <EmptyState
            icon={FiClock}
            title={t('history.emptyTitle')}
            description={t('history.emptyDesc')}
            action={
              hasActiveFilters ? (
                <Button variant="secondary" size="sm" onClick={handleResetFilters}>
                  {t('uploader.clearAll')}
                </Button>
              ) : null
            }
          />
        ) : (
          <>
            <div className="kv-table-wrap">
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>{t('common.cloudinaryImage')}</th>
                    <th>{t('common.status')}</th>
                    <th>{t('common.crop')}</th>
                    <th>{t('multi.summaryLabel')}</th>
                    <th>{t('common.status')}</th>
                    <th>{t('common.createdAt')}</th>
                    <th>{t('history.openInspection')}</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((item) => {
                    const tMeta = TYPE_META[item.analysisType] || {
                      labelKey: 'nav.history',
                      variant: 'neutral',
                    };
                    return (
                      <tr key={`${item.analysisType}-${item.id}`}>
                        <td>
                          <SafeThumbnail src={item.thumbnailUrl} alt={item.title} size={46} />
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <Badge variant={tMeta.variant}>{t(tMeta.labelKey)}</Badge>
                            {item.analysisType === 'multi_image_analysis' && (
                              <span style={{ fontSize: 11, color: 'var(--kv-text-muted)' }}>
                                {item.imageCount}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{tCrop(item.crop)}</div>
                          {typeof item.confidence === 'number' && (
                            <span style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                              {item.confidence}% {t('common.confidence')}
                            </span>
                          )}
                        </td>
                        <td style={{ maxWidth: 280 }}>
                          <div style={{ fontWeight: 600 }}>{item.title}</div>
                          <div className="kv-history-summary-line">{item.resultSummary}</div>
                        </td>
                        <td>
                          <Badge variant={getStatusBadgeVariant(item.status)}>
                            {tStatus(item.status)}
                          </Badge>
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                          {formatDateTime(item.createdAt, locale, t('common.unavailable'))}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={FiEye}
                              onClick={() => handleOpenDetail(item)}
                            >
                              {t('history.openInspection')}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              icon={FiTrash2}
                              aria-label={`${t('uploader.remove')} ${item.title}`}
                              onClick={() => setDeleteTarget(item)}
                            >
                              {t('uploader.remove')}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {pagination.totalPages > 1 && (
              <div className="kv-pagination-bar">
                <span className="kv-pagination-info">
                  {pagination.page} / {pagination.totalPages} ({pagination.totalItems})
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={FiChevronLeft}
                    disabled={!pagination.hasPrevPage}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    &lt;
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={FiChevronRight}
                    disabled={!pagination.hasNextPage}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    &gt;
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title={t('uploader.remove')}
        message={`${deleteTarget?.title || ''}`}
        confirmLabel={deleting ? t('common.loading') : t('uploader.remove')}
        cancelLabel={t('common.cancel')}
        confirmLoading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
};

export default HistoryPage;
