export const SUPPORTED_LANGUAGES = ['en', 'kn'];

export const normalizeLanguage = (lang) => {
  if (typeof lang !== 'string') return 'en';
  const cleaned = lang.trim().toLowerCase();
  return cleaned === 'kn' || cleaned.startsWith('kn-') ? 'kn' : 'en';
};

export const resolveRequestLanguage = (req) => {
  const candidates = [
    req?.body?.language,
    req?.query?.lang,
    req?.query?.language,
    req?.headers?.['x-language'],
    req?.user?.preferredLanguage,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return normalizeLanguage(candidate);
    }
  }

  return 'en';
};

export const buildKannadaPromptRule = (fieldListText) =>
  `LANGUAGE REQUIREMENT (KANNADA): Write all descriptive text values (${fieldListText}) in simple, clear, natural farmer-friendly Kannada script (ಕನ್ನಡ). Use everyday rural agricultural Kannada rather than stiff literal translation. Keep all required JSON keys, enum tokens, canonical crop names, Latin scientific names, numbers, percentages, dates, temperatures, and common chemical/organic medicine names accurate and unchanged.`;
