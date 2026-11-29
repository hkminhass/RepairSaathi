import { useCallback } from 'react';
import { useI18n } from './I18nProvider';
import type { UiLanguage } from './messages';

function localeFor(lang: UiLanguage): string {
  if (lang === 'hi') return 'hi-IN';
  if (lang === 'mr') return 'mr-IN';
  return 'en-IN';
}

export function useLocalizedFormat() {
  const { lang, t } = useI18n();

  const formatIndianDateTime = useCallback(
    (iso: string | null | undefined): string => {
      if (!iso) return t('format.notScheduled');
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return new Intl.DateTimeFormat(localeFor(lang), {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(d);
    },
    [lang, t]
  );

  const formatIndianDate = useCallback(
    (iso: string | null | undefined): string => {
      if (!iso) return t('format.dateDash');
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return new Intl.DateTimeFormat(localeFor(lang), {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(d);
    },
    [lang, t]
  );

  return { formatIndianDateTime, formatIndianDate };
}