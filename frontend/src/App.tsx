import { useCallback, useEffect, useState } from 'react';
import { Home, Loader2, Settings as SettingsIcon, Wrench, Briefcase } from 'lucide-react';
import { api } from './api';
import type { BusinessSettings, Customer, DashboardData, Job, VoiceLanguage } from './types';
import { HomeView } from './components/HomeView';
import { WorkView } from './components/WorkView';
import { SettingsView } from './components/SettingsView';
import { formatINR } from './utils/format';
import { useI18n } from './i18n/I18nProvider';
import type { WorkNavigationTarget } from './workNavigation';

type TabId = 'home' | 'work' | 'settings';

const NAV_ITEMS: Array<{ id: TabId; icon: typeof Home; labelKey: 'nav.home' | 'nav.work' | 'nav.settings' }> = [
  { id: 'home', icon: Home, labelKey: 'nav.home' },
  { id: 'work', icon: Briefcase, labelKey: 'nav.work' },
  { id: 'settings', icon: SettingsIcon, labelKey: 'nav.settings' },
];

export function App() {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [workNav, setWorkNav] = useState<WorkNavigationTarget | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [dashData, custData, jobData, settingsData] = await Promise.all([
        api.getDashboard(),
        api.getCustomers(),
        api.getJobs(),
        api.getSettings(),
      ]);
      setDashboard(dashData);
      setCustomers(custData);
      setJobs(jobData);
      setSettings(settingsData);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  async function handleLanguageChange(lang: VoiceLanguage) {
    if (!settings) return;
    const responseLang = lang === 'hi-IN' ? 'hi' : lang === 'mr-IN' ? 'mr' : lang === 'en-IN' ? 'en' : 'hinglish';
    const updated = await api.updateSettings({
      preferred_language: lang,
      response_language: responseLang,
    });
    setSettings(updated);
  }

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-ivory p-6 text-charcoal">
        <Loader2 className="w-10 h-10 animate-spin text-teal mb-3" />
        <p className="text-base font-medium">{t('loading')}</p>
      </div>
    );
  }

  if (loadError || !dashboard || !settings) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-ivory p-5 text-center">
        <div className="w-full max-w-sm rs-card p-5">
          <h1 className="text-lg font-bold text-charcoal">{t('error.title')}</h1>
          <p className="text-sm text-charcoal/65 mt-2">{loadError || t('error.apiFallback')}</p>
          <button type="button" onClick={() => { setLoading(true); void refreshAll(); }} className="mt-4 rs-btn-primary w-full">
            {t('error.retry')}
          </button>
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((i) => i.id === activeTab)!;

  return (
    <div className="min-h-[100dvh] bg-ivory flex flex-col lg:flex-row">
      <aside className="hidden lg:flex lg:w-52 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-border-warm">
        <div className="p-4 border-b border-border-warm">
          <div className="flex items-center gap-2">
            <div className="h-10 w-10 rounded-xl bg-teal text-white flex items-center justify-center">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold text-charcoal">{t('app.name')}</h1>
              <p className="text-[10px] text-charcoal/55">{t('app.tagline')}</p>
            </div>
          </div>
        </div>
        <nav className="flex-1 p-2 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold cursor-pointer ${
                  active ? 'bg-teal text-white' : 'text-charcoal/75 hover:bg-ivory'
                }`}
              >
                <Icon className="w-5 h-5" />
                {t(item.labelKey)}
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-border-warm text-xs text-charcoal/70">
          <p className="font-semibold truncate">{settings.business_name}</p>
          <p className="truncate">{settings.owner_name}</p>
        </div>
      </aside>

      <div className="flex-1 lg:pl-52 flex flex-col min-h-[100dvh] pb-[4.75rem] lg:pb-4">
        <header className="sticky top-0 z-30 bg-ivory/95 backdrop-blur border-b border-border-warm px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="lg:hidden h-9 w-9 shrink-0 rounded-lg bg-teal text-white flex items-center justify-center">
              <Wrench className="w-4 h-4" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-charcoal truncate">{t(activeNav.labelKey)}</h2>
          </div>
          {activeTab === 'home' && dashboard.stats.totalPendingPayments > 0 && (
            <span className="shrink-0 text-[11px] font-bold text-accent border border-accent/30 bg-accent/10 px-2 py-1 rounded-full">
              {t('header.pending')}: {formatINR(dashboard.stats.totalPendingPayments)}
            </span>
          )}
        </header>

        <main className="flex-1 px-3 sm:px-4 py-3 w-full max-w-lg mx-auto lg:max-w-3xl lg:mx-auto">
          {activeTab === 'home' && (
            <HomeView
              data={dashboard}
              settings={settings}
              customers={customers}
              onLanguageChange={handleLanguageChange}
              onRefresh={() => void refreshAll()}
              onOpenOutstanding={(customerId) => {
                setWorkNav({ section: 'customers', outstandingOnly: true, customerId, openPayment: Boolean(customerId) });
                setActiveTab('work');
              }}
              onWorkNavigate={(target) => {
                setWorkNav(target);
                setActiveTab('work');
              }}
            />
          )}
          {activeTab === 'work' && (
            <WorkView
              customers={customers}
              jobs={jobs}
              onRefresh={() => void refreshAll()}
              workNav={workNav}
              onWorkNavHandled={() => setWorkNav(null)}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsView settings={settings} onUpdated={(next) => setSettings(next)} onDemoReset={() => void refreshAll()} />
          )}
        </main>
      </div>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-border-warm px-1 pt-1 grid grid-cols-3 safe-area-pb shadow-[0_-4px_20px_rgba(40,43,42,0.06)]">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center rounded-xl py-2 cursor-pointer min-h-[56px] ${
                active ? 'text-teal' : 'text-charcoal/50'
              }`}
            >
              {active && <span className="absolute top-0 h-0.5 w-10 rounded-full bg-accent" />}
              <Icon className="w-6 h-6" strokeWidth={active ? 2.25 : 2} />
              <span className="text-[11px] font-semibold mt-0.5">{t(item.labelKey)}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default App;