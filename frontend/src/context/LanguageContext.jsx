import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  CROP_NAMES_KN,
  STATUS_LABELS,
  TRANSLATIONS,
  formatTemplate,
} from '../i18n/translations';
import { useAuth } from './AuthContext';

const STORAGE_KEY = 'kv_preferred_language';
const LanguageContext = createContext(null);

const normalizeLanguageCode = (lang) =>
  typeof lang === 'string' && (lang.trim().toLowerCase() === 'kn' || lang.trim().toLowerCase().startsWith('kn-'))
    ? 'kn'
    : 'en';

const readStoredLanguage = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeLanguageCode(raw) : 'en';
  } catch {
    return 'en';
  }
};

const writeStoredLanguage = (lang) => {
  try {
    localStorage.setItem(STORAGE_KEY, normalizeLanguageCode(lang));
  } catch {
    // Ignore storage quota or private-mode restrictions safely
  }
};

export const LanguageProvider = ({ children }) => {
  const { user, token, updateProfile } = useAuth();
  const [language, setLanguageState] = useState(() => readStoredLanguage());
  const [savingLanguage, setSavingLanguage] = useState(false);

  // Synchronize authenticated user's persisted MongoDB language preference
  useEffect(() => {
    if (user?.preferredLanguage) {
      const normalized = normalizeLanguageCode(user.preferredLanguage);
      setLanguageState(normalized);
      writeStoredLanguage(normalized);
    }
  }, [user?.id, user?.preferredLanguage]);

  // Keep <html lang> aligned for accessibility and font rendering
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language === 'kn' ? 'kn' : 'en';
    }
  }, [language]);

  const setLanguage = useCallback(
    async (nextLang) => {
      const normalized = normalizeLanguageCode(nextLang);
      const prev = language;

      setLanguageState(normalized);
      writeStoredLanguage(normalized);

      if (token && user && user.preferredLanguage !== normalized) {
        setSavingLanguage(true);
        try {
          await updateProfile({ preferredLanguage: normalized });
          return { ok: true, language: normalized, persisted: true };
        } catch (err) {
          setLanguageState(prev);
          writeStoredLanguage(prev);
          return { ok: false, error: err?.message || 'Failed to save language preference.' };
        } finally {
          setSavingLanguage(false);
        }
      }

      return { ok: true, language: normalized, persisted: false };
    },
    [language, token, user, updateProfile]
  );

  const t = useCallback(
    (key, params) => {
      const parts = String(key || '').split('.');
      let cursor = TRANSLATIONS[language] || TRANSLATIONS.en;
      for (const part of parts) {
        cursor = cursor?.[part];
      }

      if (cursor === undefined) {
        let fallbackCursor = TRANSLATIONS.en;
        for (const part of parts) {
          fallbackCursor = fallbackCursor?.[part];
        }
        cursor = fallbackCursor;
      }

      if (typeof cursor !== 'string') {
        return cursor !== undefined ? cursor : key;
      }

      return params ? formatTemplate(cursor, params) : cursor;
    },
    [language]
  );

  const tCrop = useCallback(
    (crop) => {
      if (!crop) return t('common.noCrop');
      if (language === 'kn') {
        return CROP_NAMES_KN[crop] || crop;
      }
      return crop;
    },
    [language, t]
  );

  const tStatus = useCallback(
    (status) => {
      if (!status) return t('common.unavailable');
      const map = STATUS_LABELS[language] || STATUS_LABELS.en;
      return map[status] || STATUS_LABELS.en[status] || status;
    },
    [language, t]
  );

  const value = useMemo(
    () => ({
      language,
      isKannada: language === 'kn',
      locale: language === 'kn' ? 'kn-IN' : 'en-IN',
      savingLanguage,
      setLanguage,
      t,
      tCrop,
      tStatus,
    }),
    [language, savingLanguage, setLanguage, t, tCrop, tStatus]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = () => {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider.');
  }
  return ctx;
};
