import { CalendarClock } from 'lucide-react';
import {
  formatIndianDateTime,
  fromDatetimeLocalValue,
  getIstDatePlusDays,
  joinDatetimeLocal,
  splitDatetimeLocal,
} from '../utils/format';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

interface Props {
  value: string;
  onChange: (datetimeLocal: string) => void;
  /** Shown when empty — e.g. voice-extracted phrase */
  voiceHint?: string | null;
  compact?: boolean;
}

const QUICK_SLOTS: Array<{ labelKey: MessageKey; dayOffset: number; hour: number; minute?: number }> = [
  { labelKey: 'voice.slotTodayMorning', dayOffset: 0, hour: 10 },
  { labelKey: 'voice.slotTodayAfternoon', dayOffset: 0, hour: 14 },
  { labelKey: 'voice.slotTomorrowMorning', dayOffset: 1, hour: 10 },
  { labelKey: 'voice.slotTomorrowAfternoon', dayOffset: 1, hour: 14 },
];

export function AppointmentPicker({ value, onChange, voiceHint, compact = false }: Props) {
  const { t } = useI18n();
  const { date, time } = splitDatetimeLocal(value);
  const isoPreview = value ? fromDatetimeLocalValue(value) : null;
  const humanPreview = isoPreview ? formatIndianDateTime(isoPreview) : null;

  function setDate(nextDate: string) {
    onChange(joinDatetimeLocal(nextDate, time || '10:00'));
  }

  function setTime(nextTime: string) {
    if (!date) {
      onChange(joinDatetimeLocal(getIstDatePlusDays(0), nextTime));
      return;
    }
    onChange(joinDatetimeLocal(date, nextTime));
  }

  function applyQuick(dayOffset: number, hour: number, minute = 0) {
    const d = getIstDatePlusDays(dayOffset);
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    onChange(`${d}T${hh}:${mm}`);
  }

  return (
    <div className={`rounded-2xl border border-border-warm bg-ivory/60 ${compact ? 'p-3' : 'p-3.5'}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <label className="text-xs font-semibold text-charcoal/70">{t('voice.appointment')}</label>
        <span className="text-[10px] font-bold uppercase tracking-wide text-teal bg-teal/10 px-2 py-0.5 rounded-full">
          {t('voice.appointmentIstHint')}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <span className="text-[11px] text-charcoal/55">{t('voice.pickDate')}</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rs-input mt-0.5 text-sm py-2.5 min-h-[44px]"
          />
        </div>
        <div>
          <span className="text-[11px] text-charcoal/55">{t('voice.pickTime')}</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="rs-input mt-0.5 text-sm py-2.5 min-h-[44px]"
          />
        </div>
      </div>

      <p className="text-[11px] text-charcoal/50 mt-2 mb-1.5">{t('voice.appointmentQuick')}</p>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_SLOTS.map((slot) => (
          <button
            key={slot.labelKey}
            type="button"
            onClick={() => applyQuick(slot.dayOffset, slot.hour, slot.minute)}
            className="rounded-lg border border-border-warm bg-white px-2.5 py-1.5 text-[11px] font-semibold text-charcoal hover:border-teal hover:bg-teal/5 cursor-pointer transition-colors"
          >
            {t(slot.labelKey)}
          </button>
        ))}
      </div>

      {humanPreview ? (
        <PreviewBanner label={t('voice.appointmentPreview')} text={humanPreview} />
      ) : voiceHint ? (
        <p className="mt-2 text-xs text-charcoal/60 italic leading-relaxed">
          {t('voice.appointmentVoiceHint')}: {voiceHint}
        </p>
      ) : (
        <p className="mt-2 text-xs text-charcoal/50">{t('voice.appointmentEmpty')}</p>
      )}
    </div>
  );
}

function PreviewBanner({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-3 flex items-start gap-2 rounded-xl border border-teal/20 bg-white px-3 py-2.5">
      <CalendarClock className="w-4 h-4 text-teal shrink-0 mt-0.5" />
      <div>
        <p className="text-[10px] font-bold uppercase tracking-wide text-charcoal/50">{label}</p>
        <p className="text-sm font-semibold text-charcoal">{text}</p>
      </div>
    </div>
  );
}