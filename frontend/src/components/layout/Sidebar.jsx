import { NavLink } from 'react-router-dom';
import {
  FiActivity,
  FiClock,
  FiCloudRain,
  FiFeather,
  FiHome,
  FiLayers,
  FiLogOut,
  FiSearch,
  FiUser,
  FiX,
} from 'react-icons/fi';
import { ROUTES } from '../../utils/constants';
import { useLanguage } from '../../context/LanguageContext';

const NAV_ITEMS = [
  { key: 'nav.home', path: ROUTES.HOME, icon: FiHome },
  { key: 'nav.diseaseDetection', path: ROUTES.DISEASE_DETECTION, icon: FiActivity },
  { key: 'nav.plantIdentification', path: ROUTES.PLANT_IDENTIFICATION, icon: FiSearch },
  { key: 'nav.multiImageAnalysis', path: ROUTES.MULTI_IMAGE_ANALYSIS, icon: FiLayers },
  { key: 'nav.weatherPrediction', path: ROUTES.WEATHER_PREDICTION, icon: FiCloudRain },
  { key: 'nav.history', path: ROUTES.HISTORY, icon: FiClock },
  { key: 'nav.profile', path: ROUTES.PROFILE, icon: FiUser },
];

const Sidebar = ({ isOpen, onClose, onLogoutClick }) => {
  const { t } = useLanguage();

  return (
    <>
      <div
        className={`kv-sidebar-backdrop ${isOpen ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className={`kv-sidebar ${isOpen ? 'open' : ''}`} aria-label="Primary Navigation">
        <div className="kv-sidebar-brand">
          <NavLink to={ROUTES.HOME} className="kv-brand-link" onClick={onClose}>
            <span className="kv-brand-mark">
              <FiFeather size={20} />
            </span>
            <span className="kv-brand-text">
              <span className="kv-brand-title">{t('common.appName')}</span>
              <span className="kv-brand-subtitle">{t('common.agenticTagline')}</span>
            </span>
          </NavLink>

          <button
            type="button"
            className="kv-sidebar-close"
            onClick={onClose}
            aria-label={t('nav.closeMenu')}
          >
            <FiX size={20} />
          </button>
        </div>

        <nav className="kv-sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === ROUTES.HOME}
                onClick={onClose}
                className={({ isActive }) =>
                  `kv-nav-item ${isActive ? 'active' : ''}`
                }
              >
                <Icon className="kv-nav-icon" />
                <span>{t(item.key)}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="kv-sidebar-footer">
          <button
            type="button"
            className="kv-nav-item kv-nav-logout"
            onClick={onLogoutClick}
          >
            <FiLogOut className="kv-nav-icon" />
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
