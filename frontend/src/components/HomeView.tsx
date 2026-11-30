import { useState } from 'react';
import { CalendarClock, ChevronRight, IndianRupee } from 'lucide-react';
import type { BusinessSettings, Customer, DashboardData, Job, VoiceLanguage } from '../types';
import type { WorkNavigationTarget } from '../workNavigation';
import { formatINR } from '../utils/format';
import { JobStatusBadge } from './StatusBadge';
import { VoiceAssistantView } from './VoiceAssistantView';
import { JobQuickSheet } from './JobQuickSheet';
import { useI18n } from '../i18n/I18nProvider';
import { useLocalizedFormat } from '../i18n/useFormat';

const EXAMPLE_KEYS = ['home.example1', 'home.example2', 'home.example3', 'home.example4', 'home.example5'] as const;

interface Props {
  data: DashboardData;
  settings: BusinessSettings;
  customers: Customer[];
  onLanguageChange: (lang: VoiceLanguage) => void;
  onRefresh: () => void;
  onOpenOutstanding: (customerId?: number) => void;
  onWorkNavigate: (target: WorkNavigationTarget) => void;
}

export function HomeView({ data, settings, customers, onLanguageChange, onRefresh, onOpenOutstanding, onWorkNavigate }: Props) {
  const { t } = useI18n();
  const { formatIndianDateTime } = useLocalizedFormat();
  const { todaysJobs, stats, pendingCustomers } = data;
  const [activeJob, setActiveJob] = useState<Job | null>(null);

  const customerForJob = (job: Job) => customers.find((c) => c.id === job.customer_id);

  return (
    <div className="space-y-4 w-full max-w-lg mx-auto">
      <VoiceAssistantView
        settings={settings}
        onLanguageChange={onLanguageChange}
        onDataChanged={onRefresh}
        onWorkNavigate={onWorkNavigate}
        embedded
      />

      <section className="rs-card p-4">
        <h2 className="text-lg font-bold text-charcoal leading-snug">{t('home.greeting')}</h2>
        <p className="text-sm text-charcoal/70 mt-1.5">{t('home.speakHint')}</p>
      </section>

      <section className="rs-card p-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-bold text-charcoal flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-teal" />
            {t('home.todaysJobs')}
          </h3>
          <span className="text-xs font-bold text-teal bg-teal/10 px-2.5 py-1 rounded-full">{stats.todaysJobsCount}</span>
        </div>
        <p className="text-[11px] text-charcoal/50 mb-2">{t('home.tapJobHint')}</p>
        {todaysJobs.length === 0 ? (
          <p className="text-sm text-charcoal/60">{t('home.noJobsToday')}</p>
        ) : (
          <ul className="divide-y divide-border-warm">
            {todaysJobs.slice(0, 8).map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  onClick={() => setActiveJob(j)}
                  className="w-full py-3 flex items-center justify-between gap-2 text-sm text-left cursor-pointer hover:bg-ivory/80 -mx-1 px-1 rounded-xl transition-colors min-h-[52px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-charcoal truncate">
                      {j.customer_name} — {j.service_type}
                    </p>
                    <p className="text-xs text-charcoal/55 mt-0.5">{formatIndianDateTime(j.appointment_at)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <JobStatusBadge status={j.status} />
                    <ChevronRight className="w-4 h-4 text-charcoal/40" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rs-card p-4 border-l-4 border-l-accent">
        <h3 className="text-sm font-bold text-charcoal flex items-center gap-2 mb-2">
          <IndianRupee className="w-4 h-4 text-accent" />
          {t('home.pendingPayments')}
        </h3>
        {stats.totalPendingPayments > 0 ? (
          <button
            type="button"
            onClick={() => onOpenOutstanding()}
            className="w-full text-left rounded-xl hover:bg-accent/5 p-2 -m-2 cursor-pointer transition-colors"
          >
            <p className="text-lg font-bold text-charcoal">{formatINR(stats.totalPendingPayments)}</p>
            <p className="text-xs text-charcoal/65 mt-1">
              {t('home.customersOwe', {
                count: String(stats.pendingCustomersCount),
                amount: formatINR(stats.totalPendingPayments),
              })}
            </p>
            <p className="text-xs font-semibold text-teal mt-2 flex items-center gap-1">
              {t('home.viewOutstanding')} <ChevronRight className="w-3.5 h-3.5" />
            </p>
            <ul className="mt-2 space-y-1">
              {pendingCustomers.slice(0, 3).map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenOutstanding(c.id);
                    }}
                    className="w-full text-left text-xs text-charcoal/75 truncate hover:text-accent font-medium py-1"
                  >
                    {c.name}: <span className="font-bold text-accent">{formatINR(c.outstanding_balance)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </button>
        ) : (
          <p className="text-sm text-teal font-medium">{t('home.allPaid')}</p>
        )}
      </section>

      <section className="rs-card p-4 bg-ivory/80">
        <p className="text-xs font-semibold text-charcoal/55 mb-2">{t('home.exampleCommands')}</p>
        <ul className="space-y-1.5 text-sm text-charcoal/85">
          {EXAMPLE_KEYS.map((key) => (
            <li key={key} className="leading-relaxed">
              “{t(key)}”
            </li>
          ))}
        </ul>
      </section>

      {activeJob && (
        <JobQuickSheet
          job={activeJob}
          customer={customerForJob(activeJob)}
          onClose={() => setActiveJob(null)}
          onSaved={async () => {
            await Promise.resolve(onRefresh());
            setActiveJob(null);
          }}
        />
      )}
    </div>
  );
}