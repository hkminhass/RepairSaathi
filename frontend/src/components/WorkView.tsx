import { useEffect, useMemo, useState } from 'react';
import type { Customer, Job } from '../types';
import type { WorkNavigationTarget } from '../workNavigation';
import { getIstCalendarDateKey } from '../utils/format';
import { CustomersView } from './CustomersView';
import { JobsView } from './JobsView';
import { useI18n } from '../i18n/I18nProvider';

type WorkSection = 'jobs' | 'customers';
type JobTimeFilter = 'upcoming' | 'completed' | 'all';

interface Props {
  customers: Customer[];
  jobs: Job[];
  onRefresh: () => void;
  workNav?: WorkNavigationTarget | null;
  onWorkNavHandled?: () => void;
}

export function WorkView({ customers, jobs, onRefresh, workNav, onWorkNavHandled }: Props) {
  const { t } = useI18n();
  const [section, setSection] = useState<WorkSection>('jobs');
  const [jobTimeFilter, setJobTimeFilter] = useState<JobTimeFilter>('upcoming');
  const [todayOnly, setTodayOnly] = useState(false);
  const [customerNav, setCustomerNav] = useState<{
    outstandingOnly: boolean;
    highlightId?: number;
    openPaymentForId?: number;
  }>({ outstandingOnly: false });

  useEffect(() => {
    if (!workNav) return;
    setSection(workNav.section);
    if (workNav.section === 'customers') {
      setCustomerNav({
        outstandingOnly: Boolean(workNav.outstandingOnly),
        highlightId: workNav.customerId,
        openPaymentForId: workNav.openPayment ? workNav.customerId : undefined,
      });
    }
    if (workNav.section === 'jobs') {
      if (workNav.jobTimeFilter) setJobTimeFilter(workNav.jobTimeFilter);
      setTodayOnly(Boolean(workNav.todayOnly));
    }
    onWorkNavHandled?.();
  }, [workNav, onWorkNavHandled]);

  const filteredJobs = useMemo(() => {
    let list = jobs;
    if (todayOnly) {
      const todayKey = getIstCalendarDateKey();
      list = list.filter((j) => j.appointment_at && getIstCalendarDateKey(j.appointment_at) === todayKey);
    } else if (jobTimeFilter === 'all') {
      list = jobs;
    } else if (jobTimeFilter === 'completed') {
      list = jobs.filter((j) => j.status === 'Completed' || j.status === 'Cancelled');
    } else {
      list = jobs.filter((j) => j.status !== 'Completed' && j.status !== 'Cancelled');
    }
    return list;
  }, [jobs, jobTimeFilter, todayOnly]);

  return (
    <div className="space-y-4 w-full">
      <div className="flex rounded-2xl border border-border-warm bg-white p-1 shadow-sm">
        {(['jobs', 'customers'] as WorkSection[]).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`flex-1 rounded-xl py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
              section === id ? 'bg-teal text-white shadow-sm' : 'text-charcoal/70 hover:bg-ivory'
            }`}
          >
            {id === 'jobs' ? t('work.tabJobs') : t('work.tabCustomers')}
          </button>
        ))}
      </div>

      {section === 'jobs' && (
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['upcoming', 'work.filterUpcoming'],
              ['completed', 'work.filterCompleted'],
              ['all', 'work.filterAll'],
            ] as const
          ).map(([id, labelKey]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setJobTimeFilter(id);
                setTodayOnly(false);
              }}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                jobTimeFilter === id
                  ? 'bg-teal/15 text-teal ring-1 ring-teal/25'
                  : 'bg-white border border-border-warm text-charcoal/70'
              }`}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}

      {section === 'jobs' ? (
        <JobsView jobs={filteredJobs} customers={customers} onRefresh={onRefresh} />
      ) : (
        <CustomersView
          customers={customers}
          jobs={jobs}
          onRefresh={onRefresh}
          outstandingOnly={customerNav.outstandingOnly}
          highlightCustomerId={customerNav.highlightId}
          openPaymentForCustomerId={customerNav.openPaymentForId}
          onPaymentPromptHandled={() => setCustomerNav((prev) => ({ ...prev, openPaymentForId: undefined }))}
        />
      )}
    </div>
  );
}