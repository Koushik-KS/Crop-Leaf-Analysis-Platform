import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  FiActivity,
  FiAlertCircle,
  FiAlertTriangle,
  FiArrowRight,
  FiBarChart2,
  FiCheckCircle,
  FiClock,
  FiCloudRain,
  FiCpu,
  FiLayers,
  FiLoader,
  FiMapPin,
  FiRefreshCw,
  FiSearch,
  FiServer,
  FiTrendingUp,
} from 'react-icons/fi';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import EmptyState from '../components/common/EmptyState';
import StatCard from '../components/common/StatCard';
import SupportedCropsBar from '../components/common/SupportedCropsBar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { fetchAnalyticsOverview } from '../services/analyticsService';
import { fetchCurrentWeather } from '../services/weatherService';
import { ROUTES } from '../utils/constants';

const FEATURE_CARDS = [
  {
    titleKey: 'home.featureDiseaseTitle',
    descKey: 'home.featureDiseaseDesc',
    path: ROUTES.DISEASE_DETECTION,
    icon: FiActivity,
    ctaKey: 'home.featureDiseaseCta',
  },
  {
    titleKey: 'home.featurePlantTitle',
    descKey: 'home.featurePlantDesc',
    path: ROUTES.PLANT_IDENTIFICATION,
    icon: FiSearch,
    ctaKey: 'home.featurePlantCta',
  },
  {
    titleKey: 'home.featureMultiTitle',
    descKey: 'home.featureMultiDesc',
    path: ROUTES.MULTI_IMAGE_ANALYSIS,
    icon: FiLayers,
    ctaKey: 'home.featureMultiCta',
  },
  {
    titleKey: 'home.featureWeatherTitle',
    descKey: 'home.featureWeatherDesc',
    path: ROUTES.WEATHER_PREDICTION,
    icon: FiCloudRain,
    ctaKey: 'home.featureWeatherCta',
  },
];

const formatDateTime = (isoDate, locale = 'en-IN', fallback = 'Unavailable') => {
  if (!isoDate) return fallback;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const HomePage = () => {
  const { apiHealth } = useOutletContext() || {};
  const { user } = useAuth();
  const { t, tCrop, tStatus, locale } = useLanguage();
  const isApiOnline = apiHealth?.status === 'online';

  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');

  const [liveWeather, setLiveWeather] = useState(null);
  const [loadingWeather, setLoadingWeather] = useState(false);

  const loadDashboardAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    setAnalyticsError('');
    try {
      const res = await fetchAnalyticsOverview({
        days: 30,
        granularity: 'daily',
        recentLimit: 5,
      });
      setAnalytics(res?.data || null);
    } catch (err) {
      setAnalyticsError(err.message || 'Unable to load dashboard analytics.');
    } finally {
      setLoadingAnalytics(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardAnalytics();
  }, [loadDashboardAnalytics]);

  useEffect(() => {
    let active = true;
    const savedLocation = user?.location?.trim();
    if (!savedLocation) {
      setLiveWeather(null);
      return () => {
        active = false;
      };
    }

    setLoadingWeather(true);
    fetchCurrentWeather({ q: savedLocation })
      .then((res) => {
        if (active) setLiveWeather(res?.data || null);
      })
      .catch(() => {
        if (active) setLiveWeather(null);
      })
      .finally(() => {
        if (active) setLoadingWeather(false);
      });

    return () => {
      active = false;
    };
  }, [user?.location]);

  const overview = analytics?.overview || {
    totalAnalyses: 0,
    diseaseDetections: 0,
    plantIdentifications: 0,
    multiImageBatches: 0,
    totalImagesProcessed: 0,
    healthyDetections: 0,
    diseasedDetections: 0,
    uncertainResults: 0,
    rejectedImages: 0,
  };

  const cropAnalytics = analytics?.cropAnalytics || [];
  const hasCropActivity = cropAnalytics.some((c) => c.totalCount > 0);
  const timeline = analytics?.activityAnalytics?.timeline || [];
  const mostFrequentDisease = analytics?.diseaseAnalytics?.mostFrequentDisease || null;
  const diseaseDistribution = analytics?.diseaseAnalytics?.diseaseDistribution || [];
  const recentActivity = analytics?.recentActivity || [];

  return (
    <div className="kv-page-stack">
      <section className="kv-hero-banner">
        <span className="kv-hero-badge">
          <FiCpu size={14} />
          <span>{t('home.heroBadge')}</span>
        </span>
        <h2 className="kv-hero-title">
          {user?.name
            ? t('home.welcomeUser', { name: user.name })
            : t('home.welcomeGuest')}
        </h2>
        <p className="kv-hero-desc">{t('home.heroDesc')}</p>
      </section>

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
          <SupportedCropsBar label={t('common.strictlySupportedCrops')} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {liveWeather?.current && (
              <Link to={ROUTES.WEATHER_PREDICTION}>
                <Badge variant="info" icon={FiMapPin}>
                  {liveWeather.location?.name}:{' '}
                  {liveWeather.current.temperatureC !== null
                    ? `${liveWeather.current.temperatureC}°C`
                    : t('home.liveWeather')}
                  {liveWeather.current.condition ? ` (${liveWeather.current.condition})` : ''}
                </Badge>
              </Link>
            )}
            {loadingWeather && user?.location && (
              <Badge variant="neutral">
                {t('home.loadingWeather', { location: user.location })}
              </Badge>
            )}
            <Badge
              variant={isApiOnline ? 'success' : 'warning'}
              icon={isApiOnline ? FiServer : FiAlertTriangle}
            >
              {isApiOnline ? t('home.healthOk') : t('home.healthOffline')}
            </Badge>
          </div>
        </div>
      </Card>

      <section className="kv-grid-4" aria-label="Core Features">
        {FEATURE_CARDS.map((feature) => {
          const Icon = feature.icon;
          return (
            <Link key={feature.path} to={feature.path} className="kv-feature-card">
              <div className="kv-feature-icon">
                <Icon size={22} />
              </div>
              <h3 className="kv-feature-title">{t(feature.titleKey)}</h3>
              <p className="kv-feature-desc">{t(feature.descKey)}</p>
              <span className="kv-feature-link">
                <span>{t(feature.ctaKey)}</span>
                <FiArrowRight size={14} />
              </span>
            </Link>
          );
        })}
      </section>

      {analyticsError && (
        <div
          className="kv-alert kv-alert-danger"
          style={{ justifyContent: 'space-between', alignItems: 'center' }}
          role="alert"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FiAlertCircle size={17} />
            <span>{analyticsError}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={FiRefreshCw}
            onClick={loadDashboardAnalytics}
            loading={loadingAnalytics}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}

      <section className="kv-grid-4" aria-label="Database Activity Summary">
        <StatCard
          label={t('home.totalAnalyses')}
          value={overview.totalAnalyses}
          icon={FiClock}
          tone="green"
        />
        <StatCard
          label={t('home.diseaseDetections')}
          value={overview.diseaseDetections}
          icon={FiActivity}
          tone="red"
        />
        <StatCard
          label={t('home.plantIdentifications')}
          value={overview.plantIdentifications}
          icon={FiSearch}
          tone="blue"
        />
        <StatCard
          label={t('home.multiImageBatches')}
          value={overview.multiImageBatches}
          icon={FiLayers}
          tone="amber"
        />
      </section>

      <Card
        title={t('home.breakdownTitle')}
        subtitle={t('home.breakdownSub')}
        icon={FiCheckCircle}
        action={
          <Button
            variant="ghost"
            size="sm"
            icon={FiRefreshCw}
            onClick={loadDashboardAnalytics}
            loading={loadingAnalytics}
          >
            {t('common.refresh')}
          </Button>
        }
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Badge variant="info">
            {t('home.totalImagesSubmitted')}: {overview.totalImagesProcessed}
          </Badge>
          <Badge variant="success">
            {t('home.healthyDetections')}: {overview.healthyDetections}
          </Badge>
          <Badge variant="danger">
            {t('home.diseasedDetections')}: {overview.diseasedDetections}
          </Badge>
          <Badge variant="warning">
            {t('home.uncertainResults')}: {overview.uncertainResults}
          </Badge>
          <Badge variant="neutral">
            {t('home.rejectedImages')}: {overview.rejectedImages}
          </Badge>
          {mostFrequentDisease && (
            <Badge variant="danger" icon={FiAlertTriangle}>
              {t('home.mostFrequentPrefix')}: {mostFrequentDisease.diseaseName} (
              {tCrop(mostFrequentDisease.crop)}, {mostFrequentDisease.count})
            </Badge>
          )}
        </div>
      </Card>

      <div className="kv-grid-2">
        <Card
          title={t('home.trendTitle')}
          subtitle={t('home.trendSub')}
          icon={FiTrendingUp}
        >
          {loadingAnalytics ? (
            <div className="kv-weather-loading">
              <FiLoader size={20} className="kv-spin" color="var(--kv-primary)" />
              <span>{t('home.loadingAnalytics')}</span>
            </div>
          ) : timeline.length === 0 ? (
            <EmptyState
              icon={FiTrendingUp}
              title={t('home.noTrendTitle')}
              description={t('home.noTrendDesc')}
            />
          ) : (
            <div style={{ height: 230 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e1e8e3" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => String(v).slice(5)}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="totalAnalyses"
                    name={t('home.totalAnalyses')}
                    stroke="#15803d"
                    fill="#bbf7d0"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card
          title={t('home.cropBreakdownTitle')}
          subtitle={t('home.cropBreakdownSub')}
          icon={FiBarChart2}
        >
          {loadingAnalytics ? (
            <div className="kv-weather-loading">
              <FiLoader size={20} className="kv-spin" color="var(--kv-primary)" />
              <span>{t('home.loadingAnalytics')}</span>
            </div>
          ) : !hasCropActivity ? (
            <EmptyState
              icon={FiBarChart2}
              title={t('home.noCropTitle')}
              description={t('home.noCropDesc')}
            />
          ) : (
            <div style={{ height: 230 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cropAnalytics.map((c) => ({ ...c, cropLabel: tCrop(c.crop) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e1e8e3" />
                  <XAxis dataKey="cropLabel" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar
                    dataKey="totalCount"
                    name={t('home.totalAnalyses')}
                    fill="#15803d"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {diseaseDistribution.length > 0 && (
        <Card
          title={t('home.frequentDiseasesTitle')}
          subtitle={t('home.frequentDiseasesSub')}
          icon={FiAlertTriangle}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {diseaseDistribution.map((item) => (
              <Badge
                key={`${item.crop}-${item.diseaseName}`}
                variant="danger"
                icon={FiAlertTriangle}
              >
                {item.diseaseName} ({tCrop(item.crop)}): {item.count}
              </Badge>
            ))}
          </div>
        </Card>
      )}

      <Card
        title={t('home.recentTitle')}
        subtitle={t('home.recentSub')}
        icon={FiClock}
        action={
          <Link to={ROUTES.HISTORY}>
            <Button variant="secondary" size="sm" icon={FiArrowRight}>
              {t('home.viewAllHistory')}
            </Button>
          </Link>
        }
      >
        {loadingAnalytics ? (
          <div className="kv-weather-loading">
            <FiLoader size={20} className="kv-spin" color="var(--kv-primary)" />
            <span>{t('home.loadingAnalytics')}</span>
          </div>
        ) : recentActivity.length === 0 ? (
          <EmptyState
            icon={FiClock}
            title={t('home.noRecentTitle')}
            description={t('home.noRecentDesc')}
            action={
              <Link to={ROUTES.DISEASE_DETECTION}>
                <Button variant="primary" size="sm" icon={FiActivity}>
                  {t('home.featureDiseaseCta')}
                </Button>
              </Link>
            }
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {recentActivity.map((item) => (
              <Link
                key={`${item.analysisType}-${item.id}`}
                to={`${ROUTES.HISTORY}?type=${item.analysisType}&id=${item.id}`}
                className="kv-home-recent-row"
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {tCrop(item.crop)} — {item.title}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--kv-text-secondary)' }}>
                    {formatDateTime(item.createdAt, locale, t('common.unavailable'))}
                    {typeof item.confidence === 'number'
                      ? ` • ${item.confidence}% ${t('common.confidence')}`
                      : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Badge
                    variant={
                      item.status === 'DISEASED'
                        ? 'danger'
                        : item.status === 'HEALTHY' ||
                            item.status === 'IDENTIFIED' ||
                            item.status === 'COMPLETED'
                          ? 'success'
                          : 'warning'
                    }
                  >
                    {tStatus(item.status)}
                  </Badge>
                  <FiArrowRight size={14} color="var(--kv-text-muted)" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

export default HomePage;
