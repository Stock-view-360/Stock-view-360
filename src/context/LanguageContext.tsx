import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import {
  detectDeviceLanguage,
  isSupportedLanguage,
  LANGUAGE_MAP,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
  type LanguageMeta,
} from '../i18n/languages.ts';
import { translate, type TranslationKey } from '../i18n/index.ts';

export const LANGUAGE_STORAGE_KEY = 'sv360_language_v1';

interface LanguageContextValue {
  language: LanguageCode;
  languageMeta: LanguageMeta;
  dir: 'ltr' | 'rtl';
  isRtl: boolean;
  wasAutoDetected: boolean;
  languages: LanguageMeta[];
  setLanguage: (code: LanguageCode) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function resolveInitialLanguage(): { code: LanguageCode; autoDetected: boolean } {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(saved)) {
      return { code: saved, autoDetected: false };
    }
    const detected = detectDeviceLanguage();
    localStorage.setItem(LANGUAGE_STORAGE_KEY, detected);
    return { code: detected, autoDetected: true };
  } catch {
    return { code: 'en', autoDetected: false };
  }
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initial] = useState(() => resolveInitialLanguage());
  const [language, setLanguageState] = useState<LanguageCode>(initial.code);
  const [wasAutoDetected, setWasAutoDetected] = useState<boolean>(initial.autoDetected);

  const languageMeta = LANGUAGE_MAP[language] || LANGUAGE_MAP.en;
  const dir = languageMeta.dir;
  const isRtl = dir === 'rtl';

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
  }, [language, dir]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
  }, [language, dir]);

  const setLanguage = useCallback((code: LanguageCode) => {
    const valid = isSupportedLanguage(code) ? code : 'en';
    setLanguageState(valid);
    setWasAutoDetected(false);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, valid);
    } catch {
      // Ignore storage write error
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  return (
    <LanguageContext.Provider
      value={{
        language,
        languageMeta,
        dir,
        isRtl,
        wasAutoDetected,
        languages: SUPPORTED_LANGUAGES,
        setLanguage,
        t,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used inside LanguageProvider');
  }
  return ctx;
}
