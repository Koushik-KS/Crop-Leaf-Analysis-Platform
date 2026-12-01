import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FiActivity,
  FiAlertCircle,
  FiAlertTriangle,
  FiArrowRight,
  FiCalendar,
  FiCheckCircle,
  FiChevronRight,
  FiClock,
  FiEdit2,
  FiEye,
  FiEyeOff,
  FiGlobe,
  FiLoader,
  FiLock,
  FiMail,
  FiMapPin,
  FiPhone,
  FiPieChart,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiUser,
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
import Badge from '../components/common/Badge';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import EmptyState from '../components/common/EmptyState';
import StatCard from '../components/common/StatCard';
import LanguageSelector from '../components/common/LanguageSelector';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { fetchProfileAnalyticsSummary } from '../services/analyticsService';
import { ROUTES } from '../utils/constants';

const SETTINGS_SECTIONS = [
  { id: 'profile', labelKey: 'profile.editProfileTab', icon: FiUser },
  { id: 'activities', labelKey: 'profile.activitiesTab', icon: FiActivity },
  { id: 'password', labelKey: 'profile.passwordTab', icon: FiLock },
  { id: 'language', labelKey: 'profile.languageTab', icon: FiGlobe },
];

const HEALTH_COLORS = {
  Healthy: '#16a34a',
  Diseased: '#dc2626',
  Uncertain: '#d97706',
};

const formatJoinDate = (isoDate, locale = 'en-IN', fallback = 'Unavailable') => {
  if (!isoDate) return fallback;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatDateTime = (isoDate, locale = 'en-IN', fallback = 'Unavailable') => {
  if (!isoDate) return fallback;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const ProfilePage = () => {
  const { showToast } = useToast();
  const { user, updateProfile, changePassword } = useAuth();
  const { t, tCrop, tStatus, locale } = useLanguage();
  const [activeSection, setActiveSection] = useState('profile');
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  // Edit profile state
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [location, setLocation] = useState(user?.location || '');
  const [avatar, setAvatar] = useState(user?.avatar || '');
  const [profileError, setProfileError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Real user analytics & activity state
  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [analyticsError, setAnalyticsError] = useState('');

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setPhone(user.phone || '');
      setLocation(user.location || '');
      setAvatar(user.avatar || '');
      setAvatarLoadFailed(false);
    }
  }, [user]);

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    setAnalyticsError('');
    try {
      const res = await fetchProfileAnalyticsSummary();
      setAnalytics(res?.data || null);
    } catch (err) {
      setAnalyticsError(err.message || 'Unable to load activity analytics.');
    } finally {
      setLoadingAnalytics(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileError('');

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const trimmedLocation = location.trim();
    const trimmedAvatar = avatar.trim();

    if (trimmedName.length < 2) {
      setProfileError(t('profile.nameMinError'));
      return;
    }

    if (trimmedPhone && !/^[+\d\s()-]{6,20}$/.test(trimmedPhone)) {
      setProfileError('Please enter a valid phone number (6–20 characters) or leave it blank.');
      return;
    }

    if (trimmedLocation.length > 120) {
      setProfileError('Location cannot exceed 120 characters.');
      return;
    }

    if (trimmedAvatar) {
      try {
        const parsed = new URL(trimmedAvatar);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          setProfileError('Avatar URL must use http or https.');
          return;
        }
      } catch {
        setProfileError('Please enter a valid avatar URL or leave it blank.');
        return;
      }
    }

    setSavingProfile(true);
    try {
      await updateProfile({
        name: trimmedName,
        phone: trimmedPhone,
        location: trimmedLocation,
        avatar: trimmedAvatar,
      });
      setAvatarLoadFailed(false);
      showToast(t('profile.profileSavedSuccess'), 'success');
    } catch (err) {
      setProfileError(err.message || t('profile.profileSaveError'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSave = async (e) => {
    e.preventDefault();
    setPasswordError('');

    if (!currentPassword || !newPassword || !confirmNewPassword) {
      setPasswordError(t('profile.pwAllRequired'));
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError(t('auth.passwordTooShort'));
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordError(t('auth.passwordsMismatch'));
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordError(t('profile.pwDifferentError'));
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast(t('profile.pwSuccess'), 'success');
    } catch (err) {
      setPasswordError(err.message || t('profile.pwError'));
    } finally {
      setSavingPassword(false);
    }
  };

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

  const healthChartData = (analytics?.diseaseAnalytics?.healthDistribution || []).filter(
    (entry) => entry.count > 0
  );
  const cropAnalytics = analytics?.cropAnalytics || [];
  const hasCropData = cropAnalytics.some((entry) => entry.totalCount > 0);
  const recentActivity = analytics?.recentActivity || [];

  return (
    <div className="kv-page-stack">
      <div className="kv-split-layout">
        <div className="kv-page-stack">
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                {user?.avatar && !avatarLoadFailed ? (
                  <img
                    src={user.avatar}
                    alt={user.name}
                    className="kv-profile-avatar-img"
                    onError={() => setAvatarLoadFailed(true)}
                  />
                ) : (
                  <div className="kv-profile-avatar">
                    <FiUser size={28} />
                  </div>
                )}
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 700 }}>{user?.name || 'User'}</h2>
                  <p style={{ fontSize: 13, color: 'var(--kv-text-muted)' }}>
                    Authenticated Account
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={FiEdit2}
                onClick={() => setActiveSection('profile')}
              >
                Edit
              </Button>
            </div>

            <div
              style={{
                marginTop: 18,
                paddingTop: 14,
                borderTop: '1px solid var(--kv-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                fontSize: 13,
                color: 'var(--kv-text-secondary)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FiMail size={14} /> {t('auth.emailLabel')}
                </span>
                <span style={{ color: 'var(--kv-text)', fontWeight: 500 }}>{user?.email}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FiPhone size={14} /> {t('profile.phoneLabel')}
                </span>
                <span>{user?.phone || t('profile.noPhone')}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FiMapPin size={14} /> {t('profile.locationLabel')}
                </span>
                <span>{user?.location || t('profile.noLocation')}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FiCalendar size={14} /> {t('common.createdAt')}
                </span>
                <span>{formatJoinDate(user?.createdAt, locale, t('common.unavailable'))}</span>
              </div>
            </div>

            <div className="kv-settings-list">
              {SETTINGS_SECTIONS.map((section) => {
                const Icon = section.icon;
                const isActive = activeSection === section.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    className={`kv-settings-item ${isActive ? 'active' : ''}`}
                    onClick={() => setActiveSection(section.id)}
                  >
                    <span className="kv-settings-left">
                      <Icon size={16} />
                      <span>{t(section.labelKey)}</span>
                    </span>
                    <FiChevronRight size={16} />
                  </button>
                );
              })}
            </div>
          </Card>
        </div>

        <div className="kv-page-stack">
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
                onClick={loadAnalytics}
                loading={loadingAnalytics}
              >
                {t('common.retry')}
              </Button>
            </div>
          )}

          <section className="kv-grid-4" aria-label="Activity Overview">
            <StatCard label={t('profile.totalAnalyses')} value={overview.totalAnalyses} icon={FiClock} tone="green" />
            <StatCard
              label={t('profile.diseasedResults')}
              value={overview.diseasedDetections}
              icon={FiAlertTriangle}
              tone="red"
            />
            <StatCard
              label={t('profile.healthyResults')}
              value={overview.healthyDetections}
              icon={FiCheckCircle}
              tone="green"
            />
            <StatCard
              label={t('profile.plantIds')}
              value={overview.plantIdentifications}
              icon={FiSearch}
              tone="blue"
            />
          </section>

          {activeSection === 'profile' && (
            <Card
              title={t('profile.editProfileTitle')}
              subtitle={t('profile.editProfileSub')}
              icon={FiUser}
            >
              {profileError && (
                <div className="kv-alert kv-alert-danger" style={{ marginBottom: 14 }} role="alert">
                  <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{profileError}</span>
                </div>
              )}

              <form onSubmit={handleProfileSave} className="kv-form" noValidate>
                <div className="kv-grid-2">
                  <div className="kv-form-field">
                    <label htmlFor="profile-name" className="kv-form-label">
                      {t('profile.fullNameLabel')}
                    </label>
                    <input
                      id="profile-name"
                      type="text"
                      className="kv-input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={savingProfile}
                    />
                  </div>

                  <div className="kv-form-field">
                    <label htmlFor="profile-email" className="kv-form-label">
                      {t('profile.emailLabel')}
                    </label>
                    <input
                      id="profile-email"
                      type="email"
                      className="kv-input"
                      value={user?.email || ''}
                      disabled
                    />
                  </div>

                  <div className="kv-form-field">
                    <label htmlFor="profile-phone" className="kv-form-label">
                      {t('profile.phoneLabel')}
                    </label>
                    <input
                      id="profile-phone"
                      type="text"
                      className="kv-input"
                      placeholder={t('profile.phonePlaceholder')}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      disabled={savingProfile}
                    />
                  </div>

                  <div className="kv-form-field">
                    <label htmlFor="profile-location" className="kv-form-label">
                      {t('profile.locationLabel')}
                    </label>
                    <input
                      id="profile-location"
                      type="text"
                      className="kv-input"
                      placeholder={t('profile.locationPlaceholder')}
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      disabled={savingProfile}
                    />
                  </div>
                </div>

                <div className="kv-form-field">
                  <label htmlFor="profile-avatar" className="kv-form-label">
                    {t('profile.avatarLabel')}
                  </label>
                  <input
                    id="profile-avatar"
                    type="url"
                    className="kv-input"
                    placeholder={t('profile.avatarPlaceholder')}
                    value={avatar}
                    onChange={(e) => setAvatar(e.target.value)}
                    disabled={savingProfile}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    type="submit"
                    variant="primary"
                    icon={FiSave}
                    loading={savingProfile}
                  >
                    {t('profile.saveChangesBtn')}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {activeSection === 'password' && (
            <Card
              title={t('profile.changePasswordTitle')}
              subtitle={t('profile.changePasswordSub')}
              icon={FiLock}
            >
              {passwordError && (
                <div className="kv-alert kv-alert-danger" style={{ marginBottom: 14 }} role="alert">
                  <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{passwordError}</span>
                </div>
              )}

              <form onSubmit={handlePasswordSave} className="kv-form" noValidate>
                <div className="kv-form-field">
                  <label htmlFor="current-password" className="kv-form-label">
                    {t('profile.currentPwLabel')}
                  </label>
                  <div className="kv-password-wrap">
                    <input
                      id="current-password"
                      type={showCurrentPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      className="kv-input kv-input-with-toggle"
                      placeholder={t('profile.currentPwPlaceholder')}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      disabled={savingPassword}
                    />
                    <button
                      type="button"
                      className="kv-password-toggle"
                      onClick={() => setShowCurrentPw((p) => !p)}
                      aria-label={showCurrentPw ? t('auth.hidePassword') : t('auth.showPassword')}
                    >
                      {showCurrentPw ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="kv-grid-2">
                  <div className="kv-form-field">
                    <label htmlFor="new-password" className="kv-form-label">
                      {t('profile.newPwLabel')}
                    </label>
                    <div className="kv-password-wrap">
                      <input
                        id="new-password"
                        type={showNewPw ? 'text' : 'password'}
                        autoComplete="new-password"
                        className="kv-input kv-input-with-toggle"
                        placeholder={t('profile.newPwPlaceholder')}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        disabled={savingPassword}
                      />
                      <button
                        type="button"
                        className="kv-password-toggle"
                        onClick={() => setShowNewPw((p) => !p)}
                        aria-label={showNewPw ? t('auth.hidePassword') : t('auth.showPassword')}
                      >
                        {showNewPw ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="kv-form-field">
                    <label htmlFor="confirm-new-password" className="kv-form-label">
                      {t('profile.confirmNewPwLabel')}
                    </label>
                    <div className="kv-password-wrap">
                      <input
                        id="confirm-new-password"
                        type={showConfirmPw ? 'text' : 'password'}
                        autoComplete="new-password"
                        className="kv-input kv-input-with-toggle"
                        placeholder={t('profile.confirmNewPwPlaceholder')}
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        disabled={savingPassword}
                      />
                      <button
                        type="button"
                        className="kv-password-toggle"
                        onClick={() => setShowConfirmPw((p) => !p)}
                        aria-label={
                          showConfirmPw ? t('auth.hidePassword') : t('auth.showPassword')
                        }
                      >
                        {showConfirmPw ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    type="submit"
                    variant="primary"
                    icon={FiLock}
                    loading={savingPassword}
                  >
                    {t('profile.updatePwBtn')}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {activeSection === 'activities' && (
            <Card
              title={t('profile.activitiesTitle')}
              subtitle={t('profile.activitiesSub')}
              icon={FiActivity}
              action={
                <Link to={ROUTES.HISTORY}>
                  <Button variant="secondary" size="sm" icon={FiArrowRight}>
                    {t('profile.fullHistoryBtn')}
                  </Button>
                </Link>
              }
            >
              {loadingAnalytics ? (
                <div className="kv-weather-loading">
                  <FiLoader size={20} className="kv-spin" color="var(--kv-primary)" />
                  <span>{t('profile.loadingActivities')}</span>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Badge variant="info">
                      {t('home.diseaseDetections')}: {overview.diseaseDetections}
                    </Badge>
                    <Badge variant="success">
                      {t('home.plantIdentifications')}: {overview.plantIdentifications}
                    </Badge>
                    <Badge variant="neutral">
                      {t('home.multiImageBatches')}: {overview.multiImageBatches}
                    </Badge>
                    <Badge variant="neutral">
                      {t('home.totalImagesSubmitted')}: {overview.totalImagesProcessed}
                    </Badge>
                    {overview.rejectedImages > 0 && (
                      <Badge variant="warning">
                        {t('home.rejectedImages')}: {overview.rejectedImages}
                      </Badge>
                    )}
                  </div>

                  {recentActivity.length === 0 ? (
                    <EmptyState
                      icon={FiActivity}
                      title={t('profile.noActivitiesTitle')}
                      description={t('profile.noActivitiesDesc')}
                    />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                            <div style={{ fontSize: 12, color: 'var(--kv-text-muted)' }}>
                              {formatDateTime(item.createdAt, locale, t('common.unavailable'))}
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
                </div>
              )}
            </Card>
          )}

          {activeSection === 'language' && (
            <Card
              title={t('profile.languageTitle')}
              subtitle={t('profile.languageSub')}
              icon={FiGlobe}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                    padding: '12px 14px',
                    border: '1px solid var(--kv-border)',
                    borderRadius: 'var(--kv-radius-sm)',
                    backgroundColor: 'var(--kv-surface-subtle)',
                  }}
                >
                  <span style={{ fontSize: 14, fontWeight: 600 }}>
                    {t('profile.interfaceLanguageLabel')}
                  </span>
                  <LanguageSelector compact={false} showFeedback />
                </div>
                <p style={{ fontSize: 13, color: 'var(--kv-text-secondary)', lineHeight: 1.5 }}>
                  {t('profile.languageHelper')}
                </p>
              </div>
            </Card>
          )}

          <div className="kv-grid-2">
            <Card
              title={t('profile.healthDistTitle')}
              subtitle={t('home.breakdownSub')}
              icon={FiPieChart}
            >
              {loadingAnalytics ? (
                <div className="kv-weather-loading">
                  <FiLoader size={20} className="kv-spin" color="var(--kv-primary)" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : healthChartData.length === 0 ? (
                <EmptyState
                  icon={FiPieChart}
                  title={t('home.noTrendTitle')}
                  description={t('profile.noActivitiesDesc')}
                />
              ) : (
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={healthChartData}
                        dataKey="count"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={78}
                        paddingAngle={3}
                      >
                        {healthChartData.map((entry) => (
                          <Cell
                            key={entry.name}
                            fill={HEALTH_COLORS[entry.name] || '#64748b'}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card
              title={t('profile.cropDistTitle')}
              subtitle={t('home.cropBreakdownSub')}
              icon={FiActivity}
            >
              {loadingAnalytics ? (
                <div className="kv-weather-loading">
                  <FiLoader size={20} className="kv-spin" color="var(--kv-primary)" />
                  <span>{t('common.loading')}</span>
                </div>
              ) : !hasCropData ? (
                <EmptyState
                  icon={FiActivity}
                  title={t('home.noCropTitle')}
                  description={t('home.noCropDesc')}
                />
              ) : (
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cropAnalytics.map((c) => ({ ...c, cropLabel: tCrop(c.crop) }))}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e1e8e3" />
                      <XAxis dataKey="cropLabel" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar
                        dataKey="totalCount"
                        name={t('profile.totalAnalyses')}
                        fill="#15803d"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;
