import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  FiAlertCircle,
  FiCheckCircle,
  FiEye,
  FiEyeOff,
  FiFeather,
  FiLock,
  FiLogIn,
  FiMail,
} from 'react-icons/fi';
import Button from '../components/common/Button';
import LanguageSelector from '../components/common/LanguageSelector';
import SupportedCropsBar from '../components/common/SupportedCropsBar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { ROUTES } from '../utils/constants';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const { showToast } = useToast();
  const { t } = useLanguage();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError(t('auth.loginRequiredError'));
      return;
    }

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setError(t('auth.invalidEmailError'));
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: normalizedEmail, password });
      showToast(t('auth.loginSuccess'), 'success');
      const destination = location.state?.from?.pathname || ROUTES.HOME;
      navigate(destination, { replace: true });
    } catch (err) {
      setError(err.message || t('auth.loginFailedError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="kv-auth-page">
      <section className="kv-auth-hero">
        <div className="kv-auth-brand">
          <span className="kv-brand-mark">
            <FiFeather size={20} />
          </span>
          <div>
            <div className="kv-auth-brand-title">{t('common.appName')}</div>
            <div className="kv-auth-brand-sub">{t('common.agenticTagline')}</div>
          </div>
        </div>

        <div className="kv-auth-hero-copy">
          <h1>{t('auth.loginHeroTitle')}</h1>
          <p>{t('auth.loginHeroDesc')}</p>

          <div className="kv-auth-highlights">
            <div className="kv-auth-highlight-item">
              <FiCheckCircle size={16} />
              <span>{t('auth.loginHighlight1')}</span>
            </div>
            <div className="kv-auth-highlight-item">
              <FiCheckCircle size={16} />
              <span>{t('auth.loginHighlight2')}</span>
            </div>
          </div>
        </div>

        <SupportedCropsBar label={t('common.supportedCrops')} />
      </section>

      <section className="kv-auth-panel">
        <div className="kv-auth-card">
          <div
            className="kv-auth-card-header"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h2>{t('auth.signInTitle')}</h2>
              <p>{t('auth.signInSub')}</p>
            </div>
            <LanguageSelector compact />
          </div>

          {error && (
            <div className="kv-alert kv-alert-danger" role="alert">
              <FiAlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="kv-form" noValidate>
            <div className="kv-form-field">
              <label htmlFor="login-email" className="kv-form-label">
                {t('auth.emailLabel')}
              </label>
              <div className="kv-input-icon-wrap">
                <FiMail size={16} className="kv-input-icon" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  className="kv-input kv-input-with-icon"
                  placeholder={t('auth.emailPlaceholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="kv-form-field">
              <label htmlFor="login-password" className="kv-form-label">
                {t('auth.passwordLabel')}
              </label>
              <div className="kv-password-wrap kv-input-icon-wrap">
                <FiLock size={16} className="kv-input-icon" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="kv-input kv-input-with-icon kv-input-with-toggle"
                  placeholder={t('auth.passwordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="kv-password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                >
                  {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              fullWidth
              icon={FiLogIn}
              loading={submitting}
            >
              {t('auth.signInBtn')}
            </Button>
          </form>

          <p className="kv-auth-footer">
            {t('auth.noAccount')}{' '}
            <Link to={ROUTES.REGISTER} className="kv-auth-link">
              {t('auth.createAccountLink')}
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
};

export default LoginPage;
