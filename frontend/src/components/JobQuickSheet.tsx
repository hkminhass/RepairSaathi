import { useEffect, useMemo, useState } from 'react';
import { IndianRupee, Loader2, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { Customer, Job, JobStatus } from '../types';
import { createIdempotencyKey, formatINR, fromDatetimeLocalValue, toDatetimeLocalValue } from '../utils/format';
import { AppointmentPicker } from './AppointmentPicker';
import { JobStatusBadge, PaymentStatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nProvider';
import { PAYMENT_METHODS, type MessageKey } from '../i18n/messages';
import { useLocalizedFormat } from '../i18n/useFormat';
import { deleteJobAfterConfirm } from '../utils/jobDelete';

const QUICK_STATUSES: JobStatus[] = ['Scheduled', 'In Progress', 'Completed', 'Cancelled'];

interface Props {
  job: Job;
  customer?: Customer;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

export function JobQuickSheet({ job, customer, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const { formatIndianDateTime } = useLocalizedFormat();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [service, setService] = useState(job.service_type);
  const [description, setDescription] = useState(job.description);
  const [appointmentLocal, setAppointmentLocal] = useState(toDatetimeLocalValue(job.appointment_at));
  const [status, setStatus] = useState<JobStatus>(job.status);
  const [estimatedCost, setEstimatedCost] = useState(String(job.estimated_cost));

  const [showPayment, setShowPayment] = useState(false);
  const [payAmount, setPayAmount] = useState(job.balance > 0 ? String(job.balance) : '');
  const [payMethod, setPayMethod] = useState('Cash');
  const [paySaving, setPaySaving] = useState(false);

  const outstanding = customer?.outstanding_balance ?? job.balance;

  useEffect(() => {
    setService(job.service_type);
    setDescription(job.description);
    setAppointmentLocal(toDatetimeLocalValue(job.appointment_at));
    setStatus(job.status);
    setEstimatedCost(String(job.estimated_cost));
    setPayAmount(job.balance > 0 ? String(job.balance) : '');
  }, [job]);

  const statusOptions = useMemo(
    () =>
      QUICK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {t(`status.${s}` as MessageKey)}
        </option>
      )),
    [t],
  );

  async function saveJob() {
    if (!service.trim()) {
      setError(t('jobs.customerRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.updateJob(job.id, {
        customer_id: job.customer_id,
        service_type: service.trim(),
        description: description.trim(),
        appointment_at: fromDatetimeLocalValue(appointmentLocal),
        estimated_cost: Math.max(0, Number(estimatedCost) || 0),
        final_cost: job.final_cost,
        status,
        notes: job.notes,
      });
      setSuccess(t('jobSheet.saved'));
      await Promise.resolve(onSaved());
    } catch (err) {
      setError(err instanceof Error ? err.message : t('jobs.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function removeJob() {
    setDeleting(true);
    setError(null);
    try {
      const ok = await deleteJobAfterConfirm(
        job.id,
        t('jobs.deleteConfirm', { customer: job.customer_name, service: job.service_type }),
      );
      if (!ok) return;
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('jobs.deleteError'));
    } finally {
      setDeleting(false);
    }
  }

  async function recordPayment() {
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError(t('jobSheet.invalidAmount'));
      return;
    }
    setPaySaving(true);
    setError(null);
    try {
      const res = await api.recordPayment({
        customer_id: job.customer_id,
        job_id: job.id,
        amount: amt,
        method: payMethod,
        idempotency_key: createIdempotencyKey('pay'),
        notes: '',
      });
      setSuccess(
        t('jobSheet.paymentRecorded', {
          amount: formatINR(res.payment.amount),
          balance: formatINR(res.customer.outstanding_balance),
        }),
      );
      setShowPayment(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('jobSheet.paymentError'));
    } finally {
      setPaySaving(false);
    }
  }

  return (
    <div className="rs-sheet" role="dialog" aria-modal="true">
      <div className="rs-sheet-panel max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-charcoal truncate">{job.customer_name}</h3>
            <p className="text-xs text-charcoal/60 mt-0.5">{formatIndianDateTime(job.appointment_at)}</p>
            <div className="flex flex-wrap gap-2 mt-2">
              <JobStatusBadge status={job.status} />
              <PaymentStatusBadge status={job.payment_status} />
            </div>
          </div>
          <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-ivory flex items-center justify-center" aria-label={t('common.close')}>
            <X className="w-5 h-5" />
          </button>
        </div>

        {success && (
          <p className="mb-3 rounded-xl border border-teal/20 bg-teal/10 px-3 py-2 text-sm font-medium text-teal">{success}</p>
        )}
        {error && <p className="mb-3 text-sm text-rose-700">{error}</p>}

        <div className="space-y-3">
          <Field label={t('voice.service')}>
            <input type="text" value={service} onChange={(e) => setService(e.target.value)} className="rs-input" />
          </Field>
          <Field label={t('jobs.descriptionLabel')}>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="rs-input min-h-[72px]" />
          </Field>
          <Field label={t('jobSheet.appointment')}>
            <AppointmentPicker value={appointmentLocal} onChange={setAppointmentLocal} compact />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('jobSheet.status')}>
              <select value={status} onChange={(e) => setStatus(e.target.value as JobStatus)} className="rs-input">
                {statusOptions}
              </select>
            </Field>
            <Field label={t('jobs.estimatedLabel')}>
              <input
                type="number"
                min={0}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                className="rs-input"
              />
            </Field>
          </div>

          <div className="rounded-xl border border-border-warm bg-ivory p-3 text-sm">
            <p className="text-xs text-charcoal/55">{t('jobs.due')}</p>
            <p className="text-lg font-bold text-charcoal">
              {formatINR(job.balance)}{' '}
              {customer && (
                <span className="text-xs font-semibold text-charcoal/60">
                  ({t('customers.detail.outstanding')}: {formatINR(outstanding)})
                </span>
              )}
            </p>
          </div>

          {!showPayment ? (
            <button
              type="button"
              disabled={job.balance <= 0 && outstanding <= 0}
              onClick={() => setShowPayment(true)}
              className="rs-btn-secondary w-full"
            >
              <IndianRupee className="w-4 h-4" />
              {t('jobSheet.recordPayment')}
            </button>
          ) : (
            <div className="rounded-xl border border-accent/25 bg-accent/5 p-3 space-y-2">
              <p className="text-xs font-bold text-charcoal">{t('jobSheet.recordPayment')}</p>
              <input
                type="number"
                min={1}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="rs-input"
                placeholder={t('jobSheet.amountPlaceholder')}
              />
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="rs-input">
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`paymentMethod.${m}` as MessageKey)}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-charcoal/55">{t('jobSheet.partialHint')}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowPayment(false)} className="rs-btn-secondary flex-1">
                  {t('common.cancel')}
                </button>
                <button type="button" disabled={paySaving} onClick={() => void recordPayment()} className="rs-btn-primary flex-1">
                  {paySaving ? <Loader2 className="w-4 h-4 animate-spin" /> : t('jobSheet.savePayment')}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 mt-4 pt-2 pb-1">
          <button
            type="button"
            disabled={deleting || saving}
            onClick={() => void removeJob()}
            className="w-full min-h-[44px] rounded-xl border border-rose-200 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            {t('jobSheet.deleteJob')}
          </button>
          <div className="flex flex-col-reverse gap-2">
            <button type="button" onClick={onClose} className="rs-btn-secondary">
              {t('common.close')}
            </button>
            <button type="button" disabled={saving || deleting} onClick={() => void saveJob()} className="rs-btn-primary">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t('common.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-charcoal/70 mb-1">{label}</label>
      {children}
    </div>
  );
}