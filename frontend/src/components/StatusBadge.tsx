import type { JobStatus, PaymentStatus } from '../types';
import { useI18n } from '../i18n/I18nProvider';

const JOB_STYLES: Record<JobStatus, string> = {
  New: 'bg-sky-50 text-sky-800 ring-sky-600/20',
  Scheduled: 'bg-teal/10 text-teal ring-teal/15',
  'In Progress': 'bg-amber-50 text-amber-900 ring-amber-600/25',
  Completed: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  Cancelled: 'bg-stone-100 text-charcoal/60 ring-stone-400/20',
};

const PAYMENT_STYLES: Record<PaymentStatus, string> = {
  Paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  'Partially Paid': 'bg-amber-50 text-amber-800 ring-amber-600/25',
  Unpaid: 'bg-rose-50 text-rose-700 ring-rose-600/20',
};

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const { t } = useI18n();
  const labelKey = `status.${status}` as const;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        JOB_STYLES[status] || JOB_STYLES.New
      }`}
    >
      {t(labelKey)}
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const { t } = useI18n();
  const labelKey = `payment.${status}` as const;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        PAYMENT_STYLES[status] || PAYMENT_STYLES.Unpaid
      }`}
    >
      {t(labelKey)}
    </span>
  );
}
