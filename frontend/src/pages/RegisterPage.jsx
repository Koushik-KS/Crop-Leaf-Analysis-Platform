import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FiAlertCircle,
  FiCheckCircle,
  FiEye,
  FiEyeOff,
  FiFeather,
  FiLock,
  FiMail,
  FiUser,
  FiUserPlus,
} from 'react-icons/fi';
import Button from '../components/common/Button';
import LanguageSelector from '../components/common/LanguageSelector';
import SupportedCropsBar from '../components/common/SupportedCropsBar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { ROUTES } from '../utils/constants';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RegisterPage = () => {
  const navigate = useNavigate();
  const { register } = useAuth();
  const { showToast } = useToast();
  const { language, t } = useLanguage();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (!trimmedName || !normalizedEmail || !password || !confirmPassword) {
      setError(t('auth.allFieldsRequired'));
      return;
    }

    if (trimmedName.length < 2) {
      setError(t('auth.nameTooShort'));
      return;
    }

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setError(t('auth.invalidEmailError'));
      return;
    }

    if (password.length < 6) {
      setError(t('auth.passwordTooShort'));
      return;
    }

    if (password !== confirmPassword) {
      setError(t('auth.passwordsMismatch'));
      return;
    }

    setSubmitting(true);
    try {
      await register({
        name: trimmedName,
        email: normalizedEmail,
        password,
        preferredLanguage: language,
      });
      showToast(t('auth.registerSuccess'), 'success');
      navigate(ROUTES.HOME, { replace: true });
    } catch (err) {
      setError(err.message || t('auth.registerFailedError'));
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
          <h1>{t('auth.registerHeroTitle')}</h1>
          <p>{t('auth.registerHeroDesc')}</p>

          <div className="kv-auth-highlights">
            <div className="kv-auth-highlight-item">
              <FiCheckCircle size={16} />
              <span>{t('auth.registerHighlight1')}</span>
            </div>
            <div className="kv-auth-highlight-item">
              <FiCheckCircle size={16} />
              <span>{t('auth.registerHighlight2')}</span>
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
              <h2>{t('auth.createAccountTitle')}</h2>
              <p>{t('auth.createAccountSub')}</p>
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
              <label htmlFor="register-name" className="kv-form-label">
                {t('auth.fullNameLabel')}
              </label>
              <div className="kv-input-icon-wrap">
                <FiUser size={16} className="kv-input-icon" />
                <input
                  id="register-name"
                  type="text"
                  autoComplete="name"
                  className="kv-input kv-input-with-icon"
                  placeholder={t('auth.fullNamePlaceholder')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="kv-form-field">
              <label htmlFor="register-email" className="kv-form-label">
                {t('auth.emailLabel')}
              </label>
              <div className="kv-input-icon-wrap">
                <FiMail size={16} className="kv-input-icon" />
                <input
                  id="register-email"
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
              <label htmlFor="register-password" className="kv-form-label">
                {t('auth.passwordLabel')}
              </label>
              <div className="kv-password-wrap kv-input-icon-wrap">
                <FiLock size={16} className="kv-input-icon" />
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="kv-input kv-input-with-icon kv-input-with-toggle"
                  placeholder={t('auth.newPasswordPlaceholder')}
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

            <div className="kv-form-field">
              <label htmlFor="register-confirm-password" className="kv-form-label">
                {t('auth.confirmPasswordLabel')}
              </label>
              <div className="kv-password-wrap kv-input-icon-wrap">
                <FiLock size={16} className="kv-input-icon" />
                <input
                  id="register-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="kv-input kv-input-with-icon kv-input-with-toggle"
                  placeholder={t('auth.confirmPasswordPlaceholder')}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="kv-password-toggle"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')
                  }
                >
                  {showConfirmPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              fullWidth
              icon={FiUserPlus}
              loading={submitting}
            >
              {t('auth.registerBtn')}
            </Button>
          </form>

          <p className="kv-auth-footer">
            {t('auth.haveAccount')}{' '}
            <Link to={ROUTES.LOGIN} className="kv-auth-link">
              {t('auth.signInLink')}
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
};

export default RegisterPage;
