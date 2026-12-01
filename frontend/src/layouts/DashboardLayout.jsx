import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from '../components/layout/Sidebar';
import Topbar from '../components/layout/Topbar';
import ConfirmModal from '../components/common/ConfirmModal';
import SystemSettingsModal from '../components/settings/SystemSettingsModal';
import { ROUTES } from '../utils/constants';
import { checkBackendHealth } from '../services/healthService';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const PAGE_TITLE_KEYS = {
  [ROUTES.HOME]: 'nav.home',
  [ROUTES.DISEASE_DETECTION]: 'nav.diseaseDetection',
  [ROUTES.PLANT_IDENTIFICATION]: 'nav.plantIdentification',
  [ROUTES.MULTI_IMAGE_ANALYSIS]: 'nav.multiImageAnalysis',
  [ROUTES.WEATHER_PREDICTION]: 'nav.weatherPrediction',
  [ROUTES.HISTORY]: 'nav.history',
  [ROUTES.PROFILE]: 'nav.profile',
};

const DashboardLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { logout } = useAuth();
  const { t } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [apiHealth, setApiHealth] = useState({
    status: 'checking',
    message: 'Checking backend health...',
    data: null,
  });

  const refreshHealth = useCallback(async () => {
    setApiHealth((prev) => ({
      status: 'checking',
      message: 'Checking backend health...',
      data: prev.data,
    }));
    try {
      const res = await checkBackendHealth();
      setApiHealth({
        status: 'online',
        message: res.message,
        data: res.data,
      });
    } catch (err) {
      setApiHealth({
        status: 'offline',
        message: err.message,
        data: null,
      });
    }
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  const titleKey = PAGE_TITLE_KEYS[location.pathname];
  const currentTitle = titleKey ? t(titleKey) : t('common.appName');
  const showBack = location.pathname !== ROUTES.HOME;

  const handleConfirmLogout = async () => {
    setLogoutModalOpen(false);
    await logout();
    showToast(t('nav.logoutSuccess'), 'success');
    navigate(ROUTES.LOGIN, { replace: true });
  };

  return (
    <div className="kv-app-shell">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogoutClick={() => setLogoutModalOpen(true)}
      />

      <div className="kv-main-wrapper">
        <Topbar
          title={currentTitle}
          showBack={showBack}
          onMenuClick={() => setSidebarOpen(true)}
          apiHealth={apiHealth}
          onApiStatusClick={() => setSettingsModalOpen(true)}
        />

        <main className="kv-page-content">
          <Outlet context={{ apiHealth }} />
        </main>
      </div>

      <SystemSettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        apiHealth={apiHealth}
        onRefreshHealth={refreshHealth}
      />

      <ConfirmModal
        isOpen={logoutModalOpen}
        title={t('nav.logoutConfirmTitle')}
        message={t('nav.logoutConfirmMessage')}
        confirmLabel={t('nav.logout')}
        cancelLabel={t('common.cancel')}
        confirmVariant="danger"
        onConfirm={handleConfirmLogout}
        onCancel={() => setLogoutModalOpen(false)}
      />
    </div>
  );
};

export default DashboardLayout;
