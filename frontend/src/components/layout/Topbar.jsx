import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiArrowLeft,
  FiCheckCircle,
  FiMenu,
  FiServer,
  FiUser,
  FiAlertTriangle,
} from 'react-icons/fi';
import { ROUTES } from '../../utils/constants';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import LanguageSelector from '../common/LanguageSelector';

const Topbar = ({ title, showBack, onMenuClick, apiHealth, onApiStatusClick }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useLanguage();
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [user?.avatar]);

  const isOnline = apiHealth?.status === 'online';
  const isChecking = apiHealth?.status === 'checking';

  return (
    <header className="kv-topbar">
      <div className="kv-topbar-left">
        <button
          type="button"
          className="kv-menu-trigger"
          onClick={onMenuClick}
          aria-label={t('nav.openMenu')}
        >
          <FiMenu size={20} />
        </button>

        {showBack && (
          <button
            type="button"
            className="kv-back-btn"
            onClick={() => navigate(ROUTES.HOME)}
            aria-label={t('common.backToDashboard')}
          >
            <FiArrowLeft size={16} />
          </button>
        )}

        <h1 className="kv-page-title">{title}</h1>
      </div>

      <div className="kv-topbar-right">
        <LanguageSelector compact />

        <button
          type="button"
          className={`kv-api-pill kv-api-pill-btn ${isOnline ? 'online' : isChecking ? '' : 'offline'}`}
          title={t('nav.openSettings')}
          aria-label={t('nav.openSettings')}
          onClick={onApiStatusClick}
        >
          {isOnline ? (
            <FiCheckCircle size={14} />
          ) : isChecking ? (
            <FiServer size={14} />
          ) : (
            <FiAlertTriangle size={14} />
          )}
          <span className="kv-api-pill-label">
            {isOnline
              ? t('nav.apiConnected')
              : isChecking
                ? t('nav.checkingApi')
                : t('nav.apiDisconnected')}
          </span>
        </button>

        <button
          type="button"
          className="kv-user-chip"
          onClick={() => navigate(ROUTES.PROFILE)}
          aria-label={t('nav.openProfile')}
        >
          <span className="kv-user-avatar-sm">
            {user?.avatar && !avatarLoadFailed ? (
              <img
                src={user.avatar}
                alt={user.name || 'User avatar'}
                style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                onError={() => setAvatarLoadFailed(true)}
              />
            ) : (
              <FiUser size={15} />
            )}
          </span>
          <span className="kv-user-chip-name">{user?.name || t('nav.profile')}</span>
        </button>
      </div>
    </header>
  );
};

export default Topbar;
