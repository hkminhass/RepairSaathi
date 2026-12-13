import { useState } from 'react';
import { CheckCircle2, RotateCcw, Save, Volume2 } from 'lucide-react';
import { api } from '../api';
import type { BusinessSettings, ResponseLanguage, VoiceLanguage } from '../types';
import { useI18n } from '../i18n/I18nProvider';
import type { UiLanguage } from '../i18n/messages';

interface Props {
  settings: BusinessSettings;
  onUpdated: (next: BusinessSettings) => void;
  onDemoReset: () => void;
}

function FieldHint({ text }: { text: string }) {
  return <p className="text-xs text-charcoal/55 mt-1 leading-relaxed">{text}</p>;
}

export function SettingsView({ settings, onUpdated, onDemoReset }: Props) {
  const { t, lang, setLang } = useI18n();
  const [form, setForm] = useState<{
    business_name: string;
    owner_name: string;
    business_type: string;
    phone: string;
    preferred_language: VoiceLanguage;
    response_language: ResponseLanguage;
    voice_tts_enabled: boolean;
  }>({
    business_name: settings.business_name,
    owner_name: settings.owner_name,
    business_type: settings.business_type,
    phone: settings.phone,
    preferred_language: settings.preferred_language === 'mr-IN' ? 'hi-IN' : settings.preferred_language,
    response_language: settings.response_language === 'mr' ? 'hi' : settings.response_language,
    voice_tts_enabled: settings.voice_tts_enabled,
  });

  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const updated = await api.updateSettings(form);
      onUpdated(updated);
      setSavedMsg(t('settings.saved'));
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDemo() {
    setResetting(true);
    setSavedMsg(null);
    try {
      await api.resetDemo();
      onDemoReset();
      setSavedMsg(t('settings.saved'));
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-4 w-full">
      <form onSubmit={(e) => void handleSave(e)} className="rs-card p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-charcoal">{t('settings.title')}</h2>
          <p className="text-sm text-charcoal/60 mt-1">{t('settings.subtitle')}</p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.uiLanguage')}</label>
          <select value={lang} onChange={(e) => setLang(e.target.value as UiLanguage)} className="rs-input">
            <option value="hi">हिन्दी</option>
            <option value="mr">मराठी</option>
            <option value="en">English</option>
          </select>
          <FieldHint text={t('settings.uiLanguageHint')} />
        </div>

        <div>
          <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.spokenLanguage')}</label>
          <select
            value={form.preferred_language}
            onChange={(e) => setForm({ ...form, preferred_language: e.target.value as VoiceLanguage })}
            className="rs-input"
          >
            <option value="hinglish">Hinglish</option>
            <option value="hi-IN">हिन्दी</option>
            <option value="en-IN">English</option>
          </select>
          <FieldHint text={t('settings.spokenLanguageHint')} />
        </div>

        <div>
          <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.responseLanguage')}</label>
          <select
            value={form.response_language}
            onChange={(e) => setForm({ ...form, response_language: e.target.value as ResponseLanguage })}
            className="rs-input"
          >
            <option value="hinglish">Hinglish</option>
            <option value="hi">हिन्दी</option>
            <option value="en">English</option>
          </select>
          <FieldHint text={t('settings.responseLanguageHint')} />
        </div>

        <hr className="border-border-warm" />

        <div className="space-y-3">
          <div>
            <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.businessName')}</label>
            <input
              type="text"
              required
              value={form.business_name}
              onChange={(e) => setForm({ ...form, business_name: e.target.value })}
              className="rs-input"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.ownerName')}</label>
            <input
              type="text"
              required
              value={form.owner_name}
              onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
              className="rs-input"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.businessType')}</label>
            <input
              type="text"
              required
              value={form.business_type}
              onChange={(e) => setForm({ ...form, business_type: e.target.value })}
              className="rs-input"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-charcoal mb-1">{t('settings.phone')}</label>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="rs-input"
            />
          </div>
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-border-warm bg-ivory p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={form.voice_tts_enabled}
            onChange={(e) => setForm({ ...form, voice_tts_enabled: e.target.checked })}
            className="h-5 w-5 mt-0.5 rounded text-teal"
          />
          <span className="text-sm font-medium text-charcoal leading-snug">
            <Volume2 className="w-4 h-4 text-teal inline mr-1.5 align-text-bottom" />
            {t('settings.tts')}
          </span>
        </label>

        {savedMsg && (
          <div className="flex items-center gap-2 rounded-xl bg-teal/10 border border-teal/20 px-3 py-2.5 text-sm text-teal">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {savedMsg}
          </div>
        )}

        <button type="submit" disabled={saving} className="rs-btn-primary w-full">
          <Save className="w-5 h-5" />
          {saving ? t('settings.saving') : t('settings.save')}
        </button>
      </form>

      <div className="rs-card p-4 space-y-3">
        <p className="text-xs text-charcoal/60">{t('settings.resetHint')}</p>
        <button type="button" disabled={resetting} onClick={() => void handleResetDemo()} className="rs-btn-secondary w-full">
          <RotateCcw className="w-4 h-4" />
          {resetting ? t('settings.resetting') : t('settings.resetDemo')}
        </button>
      </div>
    </div>
  );
}