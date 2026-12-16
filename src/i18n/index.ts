import { en, type TranslationDict, type TranslationKey } from './en.ts';
import { hi, ur, bn, pa, gu, mr, ne } from './indicSouthAsia.ts';
import { ta, te, kn, ml, or, as } from './indicSouthEast.ts';
import { es, fr, de, pt, ru, ar } from './europeanMiddleEast.ts';
import { zh, ja, ko, id } from './eastSouthEastAsia.ts';
import type { LanguageCode } from './languages.ts';

export const TRANSLATIONS: Record<LanguageCode, TranslationDict> = {
  en,
  hi,
  ur,
  bn,
  pa,
  gu,
  mr,
  ta,
  te,
  kn,
  ml,
  or,
  as,
  ne,
  es,
  fr,
  de,
  ar,
  zh,
  ja,
  ko,
  pt,
  ru,
  id,
};

export function translate(
  lang: LanguageCode,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = TRANSLATIONS[lang] || en;
  let str = dict[key] || en[key] || key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

export type { TranslationKey, TranslationDict };
