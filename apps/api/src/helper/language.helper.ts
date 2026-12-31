import {
  DEFAULT_LANGUAGE_CODE,
  LANGUAGE_CODES_SUPPORTED
} from '@ghostfolio/common/config';

type SupportedLanguageCode = (typeof LANGUAGE_CODES_SUPPORTED)[number];

export function getLanguageCodeFromHeader(
  acceptLanguage?: string
): SupportedLanguageCode {
  return getSupportedLanguageCode(acceptLanguage?.split(',')[0]);
}

export function getSupportedLanguageCode(
  languageCode?: string
): SupportedLanguageCode {
  const languageCodeToUse = languageCode
    ?.split('-')[0]
    .toLowerCase() as SupportedLanguageCode;

  return LANGUAGE_CODES_SUPPORTED.includes(languageCodeToUse)
    ? languageCodeToUse
    : DEFAULT_LANGUAGE_CODE;
}
