import { useEffect, useState } from 'react';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiCalendar,
  FiCheckCircle,
  FiCloud,
  FiCloudDrizzle,
  FiCloudRain,
  FiCompass,
  FiDroplet,
  FiInfo,
  FiLoader,
  FiMapPin,
  FiNavigation,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiSun,
  FiThermometer,
  FiWind,
  FiZap,
} from 'react-icons/fi';
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import EmptyState from '../components/common/EmptyState';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  fetchWeatherIntelligence,
  searchWeatherLocations,
} from '../services/weatherService';
import { SUPPORTED_CROPS } from '../utils/constants';

const formatMetric = (value, unit = '', unavailable = 'Unavailable') => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return unavailable;
  }
  return `${value}${unit ? ` ${unit}` : ''}`;
};

const formatDateShort = (dateStr, locale = 'en-IN', unavailable = 'Unavailable') => {
  if (!dateStr) return { weekday: 'Day', label: unavailable };
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { weekday: 'Day', label: dateStr };
  }
  return {
    weekday: parsed.toLocaleDateString(locale, { weekday: 'short' }),
    label: parsed.toLocaleDateString(locale, { day: 'numeric', month: 'short' }),
  };
};

const formatTimestamp = (value, locale = 'en-IN', unavailable = 'Unavailable') => {
  if (!value) return unavailable;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const getWeatherConditionIcon = (condition) => {
  const lower = String(condition || '').toLowerCase();
  if (lower.includes('thunder') || lower.includes('storm')) return FiZap;
  if (lower.includes('heavy rain') || lower.includes('rain') || lower.includes('shower')) {
    return FiCloudRain;
  }
  if (lower.includes('drizzle')) return FiCloudDrizzle;
  if (lower.includes('cloud') || lower.includes('overcast') || lower.includes('fog')) {
    return FiCloud;
  }
  return FiSun;
};

const getSuitabilityBadgeVariant = (category) => {
  if (category === 'Highly Suitable') return 'success';
  if (category === 'Suitable') return 'info';
  if (category === 'Moderate') return 'warning';
  return 'danger';
};

const getRiskAlertStyle = (level) => {
  if (level === 'high') return { alertClass: 'kv-alert-danger', badgeVariant: 'danger' };
  if (level === 'moderate') return { alertClass: 'kv-alert-warning', badgeVariant: 'warning' };
  return { alertClass: 'kv-alert-info', badgeVariant: 'success' };
};

const WeatherPredictionPage = () => {
  const { showToast } = useToast();
  const { language, locale, t, tCrop, tStatus } = useLanguage();

  const [locationQuery, setLocationQuery] = useState('');
  const [matchingLocations, setMatchingLocations] = useState([]);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [weatherBundle, setWeatherBundle] = useState(null);

  const [searchingLocations, setSearchingLocations] = useState(false);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  const [locationError, setLocationError] = useState('');
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState(null);
  const [weatherError, setWeatherError] = useState('');
  const [lastRequestParams, setLastRequestParams] = useState(null);

  const loadIntelligenceForParams = async (params, toastTitle) => {
    setWeatherError('');
    setLoadingWeather(true);
    setLastRequestParams(params);

    try {
      const res = await fetchWeatherIntelligence(params);
      const data = res?.data;
      setWeatherBundle(data || null);
      if (data?.location) {
        setSelectedLocation(data.location);
      }
      if (toastTitle) {
        showToast(toastTitle, 'success');
      }
    } catch (err) {
      setWeatherError(err.message || t('weather.fetchFailedToast'));
      showToast(err.message || t('weather.fetchFailedToast'), 'error');
    } finally {
      setLoadingWeather(false);
    }
  };

  // Re-evaluate deterministic crop suitability insights in the new language automatically when toggled
  useEffect(() => {
    if (lastRequestParams) {
      loadIntelligenceForParams(lastRequestParams);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  const handleSelectMatchedLocation = async (loc) => {
    setGpsAccuracyMeters(null);
    setSelectedLocation(loc);
    await loadIntelligenceForParams(
      {
        lat: loc.latitude,
        lon: loc.longitude,
        name: loc.name,
        district: loc.district || undefined,
        state: loc.state || undefined,
        country: loc.country || undefined,
        displayName: loc.displayName,
      },
      loc.displayName
    );
  };

  const handleManualSearch = async (e) => {
    e.preventDefault();
    const cleaned = locationQuery.trim();
    if (cleaned.length < 2) {
      setLocationError(t('weather.searchRequiredError'));
      return;
    }

    setLocationError('');
    setGpsAccuracyMeters(null);
    setWeatherError('');
    setSearchingLocations(true);

    try {
      const geoRes = await searchWeatherLocations(cleaned, 5);
      const matches = geoRes?.data?.locations || [];
      setMatchingLocations(matches);

      if (matches.length === 0) {
        setWeatherBundle(null);
        setSelectedLocation(null);
        setLocationError(t('weather.noMatchesError', { q: cleaned }));
        return;
      }

      const topMatch = matches[0];
      setSelectedLocation(topMatch);
      await loadIntelligenceForParams(
        {
          lat: topMatch.latitude,
          lon: topMatch.longitude,
          name: topMatch.name,
          district: topMatch.district || undefined,
          state: topMatch.state || undefined,
          country: topMatch.country || undefined,
          displayName: topMatch.displayName,
        },
        topMatch.displayName
      );
    } catch (err) {
      setLocationError(err.message || t('weather.fetchFailedToast'));
      showToast(err.message || t('weather.fetchFailedToast'), 'error');
    } finally {
      setSearchingLocations(false);
    }
  };

  const handleUseMyLocation = () => {
    if (locatingGps || loadingWeather) return;
    setLocationError('');
    setWeatherError('');
    setGpsAccuracyMeters(null);

    if (!navigator.geolocation) {
      setLocationError(t('weather.geoUnsupported'));
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        setLocatingGps(false);
        const lat = Number(position.coords.latitude.toFixed(4));
        const lon = Number(position.coords.longitude.toFixed(4));
        const accuracyM = Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : null;
        setGpsAccuracyMeters(accuracyM);
        setMatchingLocations([]);

        await loadIntelligenceForParams(
          { lat, lon },
          `${lat}, ${lon}`
        );
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError(t('weather.geoDenied'));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setLocationError(t('weather.geoUnavailable'));
        } else if (err.code === err.TIMEOUT) {
          setLocationError(t('weather.geoTimeout'));
        } else {
          setLocationError(t('weather.geoUnavailable'));
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handleRetry = () => {
    if (lastRequestParams) {
      loadIntelligenceForParams(lastRequestParams);
    }
  };

  const current = weatherBundle?.current || null;
  const forecast = weatherBundle?.forecast || [];
  const activeLocation = weatherBundle?.location || selectedLocation;
  const intelligence = weatherBundle?.intelligence || null;
  const cropRecommendations = intelligence?.cropRecommendations || [];
  const weatherInsights = intelligence?.weatherInsights || null;

  const CurrentIcon = getWeatherConditionIcon(current?.condition);

  return (
    <div className="kv-page-stack">
      <Card
        title={t('weather.inputTitle')}
        subtitle={t('weather.inputSub')}
        icon={FiMapPin}
      >
        <form onSubmit={handleManualSearch} className="kv-weather-controls">
          <div className="kv-input-icon-wrap kv-weather-search">
            <FiSearch size={16} className="kv-input-icon" />
            <input
              type="text"
              className="kv-input kv-input-with-icon"
              placeholder={t('weather.searchPlaceholder')}
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              aria-label={t('weather.inputTitle')}
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            icon={FiSearch}
            loading={searchingLocations || (loadingWeather && !locatingGps)}
          >
            {t('weather.getWeatherBtn')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            icon={FiNavigation}
            loading={locatingGps}
            onClick={handleUseMyLocation}
          >
            {t('weather.useLocationBtn')}
          </Button>
        </form>

        {matchingLocations.length > 1 && (
          <div className="kv-weather-matches">
            <span className="kv-weather-matches-label">
              {t('weather.matchingLocations', { count: matchingLocations.length })}
            </span>
            <div className="kv-weather-match-chips">
              {matchingLocations.map((loc) => {
                const isSelected =
                  selectedLocation &&
                  selectedLocation.latitude === loc.latitude &&
                  selectedLocation.longitude === loc.longitude;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    className={`kv-weather-match-btn ${isSelected ? 'active' : ''}`}
                    onClick={() => handleSelectMatchedLocation(loc)}
                    disabled={loadingWeather}
                  >
                    <FiMapPin size={13} />
                    <span>{loc.displayName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeLocation && (
          <div className="kv-weather-location-meta">
            <Badge variant="success" icon={FiMapPin}>
              {activeLocation.displayName}
            </Badge>
            <Badge variant="info" icon={FiCompass}>
              {activeLocation.latitude}, {activeLocation.longitude}
            </Badge>
            {activeLocation.elevationMeters !== null &&
              activeLocation.elevationMeters !== undefined && (
                <Badge variant="neutral">
                  {t('weather.elevation', { val: activeLocation.elevationMeters })}
                </Badge>
              )}
            {weatherBundle?.provider && (
              <Badge variant="neutral">
                {t('weather.source', { val: weatherBundle.provider })}
              </Badge>
            )}
          </div>
        )}

        {gpsAccuracyMeters !== null && gpsAccuracyMeters > 25000 && (
          <div className="kv-alert kv-alert-warning" style={{ marginTop: 10 }} role="status">
            <FiAlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Browser reported coarse network location (±{Math.round(gpsAccuracyMeters / 1000)} km accuracy) instead of precise GPS/Wi-Fi. If your ISP routes through another city, search your exact city/town above.
            </span>
          </div>
        )}

        {locationError && (
          <div className="kv-alert kv-alert-warning" style={{ marginTop: 12 }} role="alert">
            <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{locationError}</span>
          </div>
        )}

        {weatherError && (
          <div
            className="kv-alert kv-alert-danger"
            style={{ marginTop: 12, justifyContent: 'space-between', alignItems: 'center' }}
            role="alert"
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <FiAlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{weatherError}</span>
            </div>
            {lastRequestParams && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={FiRefreshCw}
                onClick={handleRetry}
                loading={loadingWeather}
              >
                {t('common.retry')}
              </Button>
            )}
          </div>
        )}
      </Card>

      {loadingWeather && (
        <Card>
          <div className="kv-weather-loading">
            <FiLoader size={24} className="kv-spin" color="var(--kv-primary)" />
            <div>
              <strong>{t('weather.fetchingLabel')}</strong>
            </div>
          </div>
        </Card>
      )}

      <div className="kv-grid-2">
        <Card
          title={t('weather.currentTitle')}
          subtitle={t('weather.forecastSub')}
          icon={FiSun}
          action={
            weatherBundle?.fetchedAt ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={FiRefreshCw}
                onClick={handleRetry}
                loading={loadingWeather}
              >
                {t('common.refresh')}
              </Button>
            ) : null
          }
        >
          {!current ? (
            <EmptyState
              icon={FiCloudRain}
              title={t('weather.emptyTitle')}
              description={t('weather.emptyDesc')}
            />
          ) : (
            <div className="kv-weather-current-wrap">
              <div className="kv-weather-hero-row">
                <div className="kv-weather-temp-block">
                  <span className="kv-weather-icon-box">
                    <CurrentIcon size={28} />
                  </span>
                  <div>
                    <div className="kv-weather-main-temp">
                      {formatMetric(current.temperatureC, '°C', t('common.unavailable'))}
                    </div>
                    <div className="kv-weather-cond-label">
                      {current.condition || t('weather.currentTitle')}
                      {current.description ? ` — ${current.description}` : ''}
                    </div>
                  </div>
                </div>
                <div className="kv-weather-obs-time">
                  {t('weather.updatedPrefix', {
                    val: formatTimestamp(
                      current.observedAt || weatherBundle?.fetchedAt,
                      locale,
                      t('common.unavailable')
                    ),
                  })}
                </div>
              </div>

              <div className="kv-weather-metrics-grid">
                <div className="kv-weather-metric-tile">
                  <span className="kv-weather-metric-label">
                    <FiThermometer size={14} /> {t('weather.feelsLike', { val: '' }).trim()}
                  </span>
                  <strong className="kv-weather-metric-val">
                    {formatMetric(current.feelsLikeC, '°C', t('common.unavailable'))}
                  </strong>
                </div>

                <div className="kv-weather-metric-tile">
                  <span className="kv-weather-metric-label">
                    <FiDroplet size={14} /> {t('weather.humidityLabel')}
                  </span>
                  <strong className="kv-weather-metric-val">
                    {formatMetric(current.humidityPercent, '%', t('common.unavailable'))}
                  </strong>
                </div>

                <div className="kv-weather-metric-tile">
                  <span className="kv-weather-metric-label">
                    <FiWind size={14} /> {t('weather.windSpeedLabel')}
                  </span>
                  <strong className="kv-weather-metric-val">
                    {formatMetric(current.windSpeedKmh, 'km/h', t('common.unavailable'))}
                  </strong>
                </div>

                <div className="kv-weather-metric-tile">
                  <span className="kv-weather-metric-label">
                    <FiCloudRain size={14} /> {t('weather.precipitationLabel')}
                  </span>
                  <strong className="kv-weather-metric-val">
                    {formatMetric(current.rainfallMm, 'mm', t('common.unavailable'))}
                  </strong>
                </div>

                <div className="kv-weather-metric-tile">
                  <span className="kv-weather-metric-label">
                    <FiCompass size={14} /> {t('weather.pressureCloudLabel')}
                  </span>
                  <strong className="kv-weather-metric-val">
                    {formatMetric(current.pressureHpa, 'hPa', t('common.unavailable'))} /{' '}
                    {formatMetric(current.cloudCoverPercent, '%', t('common.unavailable'))}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card
          title={t('weather.forecastTitle')}
          subtitle={t('weather.forecastSub')}
          icon={FiCalendar}
        >
          {forecast.length === 0 ? (
            <EmptyState
              icon={FiCalendar}
              title={t('weather.emptyTitle')}
              description={t('weather.emptyDesc')}
            />
          ) : (
            <div className="kv-forecast-list">
              {forecast.map((day) => {
                const { weekday, label } = formatDateShort(day.date, locale, t('common.unavailable'));
                const DayIcon = getWeatherConditionIcon(day.condition);
                return (
                  <div key={day.date} className="kv-forecast-row">
                    <div className="kv-forecast-day">
                      <strong>{weekday}</strong>
                      <span>{label}</span>
                    </div>

                    <div className="kv-forecast-cond">
                      <DayIcon size={18} color="var(--kv-primary)" />
                      <span>{day.condition || t('weather.forecastTitle')}</span>
                    </div>

                    <div className="kv-forecast-rain">
                      <span>
                        {day.rainProbabilityPercent !== null &&
                        day.rainProbabilityPercent !== undefined
                          ? t('weather.chanceUnit', { val: day.rainProbabilityPercent })
                          : t('common.unavailable')}
                      </span>
                      <span className="kv-forecast-rain-mm">
                        {day.rainfallMm !== null && day.rainfallMm !== undefined
                          ? t('weather.rainUnit', { val: day.rainfallMm })
                          : t('common.unavailable')}
                      </span>
                    </div>

                    <div className="kv-forecast-temps">
                      <span className="kv-temp-max">
                        {formatMetric(day.tempMaxC, '°C', t('common.unavailable'))}
                      </span>
                      <span className="kv-temp-sep">/</span>
                      <span className="kv-temp-min">
                        {formatMetric(day.tempMinC, '°C', t('common.unavailable'))}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Card
        title={t('weather.insightsTitle')}
        subtitle={t('weather.insightsSub')}
        icon={FiDroplet}
      >
        {!weatherInsights ? (
          <EmptyState
            icon={FiDroplet}
            title={t('weather.emptyTitle')}
            description={t('weather.emptyDesc')}
          />
        ) : (
          <div className="kv-page-stack" style={{ gap: 14 }}>
            <div className="kv-alert kv-alert-info">
              <FiInfo size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{weatherInsights.suitabilityScopeNotice}</span>
            </div>

            <p style={{ fontSize: 14, color: 'var(--kv-text)' }}>{weatherInsights.summary}</p>

            <div className="kv-grid-2">
              <div className="kv-weather-insight-box">
                <h4>
                  <FiDroplet size={15} color="var(--kv-primary)" /> {t('weather.moistureSoilLabel')}
                </h4>
                <p>{weatherInsights.moistureAndSoilSummary}</p>
              </div>

              <div className="kv-weather-insight-box">
                <h4>
                  <FiCloudRain size={15} color="var(--kv-primary)" /> {t('weather.drainageIrrigationLabel')}
                </h4>
                <p>{weatherInsights.drainageAndIrrigationOutlook}</p>
              </div>

              <div className="kv-weather-insight-box">
                <h4>
                  <FiShield size={15} color="var(--kv-primary)" /> {t('weather.pestDiseaseRiskLabel')}
                </h4>
                <p>{weatherInsights.pestAndDiseaseWeatherRisk}</p>
              </div>

              <div className="kv-weather-insight-box">
                <h4>
                  <FiCalendar size={15} color="var(--kv-primary)" /> {t('weather.fieldworkWindowLabel')}
                </h4>
                <p>{weatherInsights.fieldworkAdvisory}</p>
              </div>
            </div>

            {Array.isArray(weatherInsights.riskAlerts) && weatherInsights.riskAlerts.length > 0 && (
              <div className="kv-weather-risks-stack">
                {weatherInsights.riskAlerts.map((alert, idx) => {
                  const style = getRiskAlertStyle(alert.level);
                  return (
                    <div key={`${alert.title}-${idx}`} className={`kv-alert ${style.alertClass}`}>
                      <FiAlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong>{alert.title}</strong>
                          <Badge variant={style.badgeVariant}>{tStatus(alert.level)}</Badge>
                        </div>
                        <p style={{ marginTop: 3 }}>{alert.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card
        title={t('weather.suitabilityTitle')}
        subtitle={t('weather.suitabilitySub')}
        icon={FiCheckCircle}
        action={<Badge variant="info">{t('common.supportedCrops')}: {SUPPORTED_CROPS.length}</Badge>}
      >
        {cropRecommendations.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {SUPPORTED_CROPS.map((crop) => (
              <div
                key={crop}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  border: '1px solid var(--kv-border)',
                  borderRadius: 'var(--kv-radius-sm)',
                  backgroundColor: 'var(--kv-surface-subtle)',
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 14 }}>{tCrop(crop)}</span>
                <Badge variant="neutral">{t('weather.emptyTitle')}</Badge>
              </div>
            ))}
          </div>
        ) : (
          <div className="kv-crop-rec-grid">
            {cropRecommendations.map((rec) => {
              const badgeVariant = getSuitabilityBadgeVariant(rec.suitabilityCategory);
              return (
                <div key={rec.crop} className="kv-crop-rec-card">
                  <div className="kv-crop-rec-header">
                    <div>
                      <h3 className="kv-crop-rec-title">{tCrop(rec.crop)}</h3>
                      <span className="kv-crop-rec-sci">{rec.scientificName}</span>
                    </div>
                    <div className="kv-crop-rec-score-wrap">
                      <Badge variant={badgeVariant}>{tStatus(rec.suitabilityCategory)}</Badge>
                      <span className="kv-crop-rec-score">{rec.suitabilityScore} / 100</span>
                    </div>
                  </div>

                  <div className="kv-score-bar-track" aria-label={`${tCrop(rec.crop)} ${t('weather.scoreLabel')}`}>
                    <div
                      className={`kv-score-bar-fill kv-score-${badgeVariant}`}
                      style={{ width: `${rec.suitabilityScore}%` }}
                    />
                  </div>

                  {rec.missingMetrics?.length > 0 && (
                    <div className="kv-alert kv-alert-warning" style={{ padding: '8px 10px', fontSize: 12 }}>
                      <FiInfo size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>
                        {t('weather.missingMetrics', { list: rec.missingMetrics.join(', ') })}
                      </span>
                    </div>
                  )}

                  <div className="kv-crop-rec-section">
                    <h5>{t('weather.weatherDrivers')}</h5>
                    <ul>
                      {rec.reasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="kv-crop-rec-section">
                    <h5>{t('weather.weatherRisks')}</h5>
                    <ul>
                      {rec.weatherRisks.map((risk, idx) => (
                        <li key={idx}>{risk}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="kv-crop-rec-section">
                    <h5>{t('weather.fieldRecommendations')}</h5>
                    <ul>
                      {rec.recommendations.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="kv-crop-irrigation-note">
                    <FiDroplet size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <strong>{t('weather.irrigationGuidance')}:</strong> {rec.irrigationGuidance}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
};

export default WeatherPredictionPage;
