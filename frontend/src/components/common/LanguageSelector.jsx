import { FiGlobe } from 'react-icons/fi';
import { SUPPORTED_LANGUAGES } from '../../i18n/translations';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';

const LanguageSelector = ({ compact = true, showFeedback = false }) => {
  const { language, setLanguage, savingLanguage, t } = useLanguage();
  const { showToast } = useToast();

  const handleSelect = async (code) => {
    if (code === language || savingLanguage) return;
    const res = await setLanguage(code);
    if (!res.ok) {
      showToast(res.error || t('profile.languageSaveFailedToast'), 'error');
    } else if (showFeedback) {
      showToast(t('profile.languageSavedToast'), 'success');
    }
  };

  return (
    <div
      className={`kv-lang-switch ${compact ? 'compact' : ''}`}
      role="group"
      aria-label={t('common.language')}
    >
      {compact && <FiGlobe size={13} className="kv-lang-globe" aria-hidden="true" />}
      {SUPPORTED_LANGUAGES.map((item) => {
        const active = language === item.code;
        return (
          <button
            key={item.code}
            type="button"
            className={`kv-lang-btn ${active ? 'active' : ''}`}
            disabled={savingLanguage}
            onClick={() => handleSelect(item.code)}
            aria-pressed={active}
            title={item.label}
          >
            {compact ? item.shortLabel : item.label}
          </button>
        );
      })}
    </div>
  );
};

export default LanguageSelector;
