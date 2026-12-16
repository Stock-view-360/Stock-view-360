export type LanguageCode =
  | 'en'
  | 'hi'
  | 'ur'
  | 'bn'
  | 'pa'
  | 'gu'
  | 'mr'
  | 'ta'
  | 'te'
  | 'kn'
  | 'ml'
  | 'or'
  | 'as'
  | 'ne'
  | 'es'
  | 'fr'
  | 'de'
  | 'ar'
  | 'zh'
  | 'ja'
  | 'ko'
  | 'pt'
  | 'ru'
  | 'id';

export interface LanguageMeta {
  code: LanguageCode;
  englishName: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  locale: string;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { code: 'en', englishName: 'English', nativeName: 'English', dir: 'ltr', locale: 'en-IN' },
  { code: 'hi', englishName: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr', locale: 'hi-IN' },
  { code: 'ur', englishName: 'Urdu', nativeName: 'اردو', dir: 'rtl', locale: 'ur-PK' },
  { code: 'bn', englishName: 'Bengali', nativeName: 'বাংলা', dir: 'ltr', locale: 'bn-IN' },
  { code: 'pa', englishName: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', dir: 'ltr', locale: 'pa-IN' },
  { code: 'gu', englishName: 'Gujarati', nativeName: 'ગુજરાતી', dir: 'ltr', locale: 'gu-IN' },
  { code: 'mr', englishName: 'Marathi', nativeName: 'मराठी', dir: 'ltr', locale: 'mr-IN' },
  { code: 'ta', englishName: 'Tamil', nativeName: 'தமிழ்', dir: 'ltr', locale: 'ta-IN' },
  { code: 'te', englishName: 'Telugu', nativeName: 'తెలుగు', dir: 'ltr', locale: 'te-IN' },
  { code: 'kn', englishName: 'Kannada', nativeName: 'ಕನ್ನಡ', dir: 'ltr', locale: 'kn-IN' },
  { code: 'ml', englishName: 'Malayalam', nativeName: 'മലയാളം', dir: 'ltr', locale: 'ml-IN' },
  { code: 'or', englishName: 'Odia', nativeName: 'ଓଡ଼ିଆ', dir: 'ltr', locale: 'or-IN' },
  { code: 'as', englishName: 'Assamese', nativeName: 'অসমীয়া', dir: 'ltr', locale: 'as-IN' },
  { code: 'ne', englishName: 'Nepali', nativeName: 'नेपाली', dir: 'ltr', locale: 'ne-NP' },
  { code: 'es', englishName: 'Spanish', nativeName: 'Español', dir: 'ltr', locale: 'es-ES' },
  { code: 'fr', englishName: 'French', nativeName: 'Français', dir: 'ltr', locale: 'fr-FR' },
  { code: 'de', englishName: 'German', nativeName: 'Deutsch', dir: 'ltr', locale: 'de-DE' },
  { code: 'ar', englishName: 'Arabic', nativeName: 'العربية', dir: 'rtl', locale: 'ar-SA' },
  { code: 'zh', englishName: 'Chinese', nativeName: '中文', dir: 'ltr', locale: 'zh-CN' },
  { code: 'ja', englishName: 'Japanese', nativeName: '日本語', dir: 'ltr', locale: 'ja-JP' },
  { code: 'ko', englishName: 'Korean', nativeName: '한국어', dir: 'ltr', locale: 'ko-KR' },
  { code: 'pt', englishName: 'Portuguese', nativeName: 'Português', dir: 'ltr', locale: 'pt-BR' },
  { code: 'ru', englishName: 'Russian', nativeName: 'Русский', dir: 'ltr', locale: 'ru-RU' },
  { code: 'id', englishName: 'Indonesian', nativeName: 'Bahasa Indonesia', dir: 'ltr', locale: 'id-ID' },
];

export const LANGUAGE_MAP: Record<LanguageCode, LanguageMeta> = SUPPORTED_LANGUAGES.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<LanguageCode, LanguageMeta>
);

export function isSupportedLanguage(code: string | null | undefined): code is LanguageCode {
  if (!code) return false;
  return Object.prototype.hasOwnProperty.call(LANGUAGE_MAP, code);
}

export function detectDeviceLanguage(): LanguageCode {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];

  for (const raw of candidates) {
    if (!raw) continue;
    const base = raw.toLowerCase().split(/[-_]/)[0];
    if (isSupportedLanguage(base)) {
      return base;
    }
  }
  return 'en';
}
