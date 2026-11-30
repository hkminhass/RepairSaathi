import { useEffect, useMemo, useState } from 'react';
import { Edit2, IndianRupee, MapPin, Phone, Plus, Search, Trash2, User, X } from 'lucide-react';
import { api } from '../api';
import type { Customer, Job, Payment } from '../types';
import { createIdempotencyKey, formatINR } from '../utils/format';
import { PAYMENT_METHODS, type MessageKey } from '../i18n/messages';
import { JobStatusBadge, PaymentStatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nProvider';
import { useLocalizedFormat } from '../i18n/useFormat';
import { deleteJobAfterConfirm } from '../utils/jobDelete';

interface Props {
  customers: Customer[];
  jobs?: Job[];
  onRefresh: () => void;
  outstandingOnly?: boolean;
  highlightCustomerId?: number;
  openPaymentForCustomerId?: number;
  onPaymentPromptHandled?: () => void;
}

export function CustomersView({
  customers,
  jobs = [],
  onRefresh,
  outstandingOnly = false,
  highlightCustomerId,
  openPaymentForCustomerId,
  onPaymentPromptHandled,
}: Props) {
  const { t } = useI18n();
  const { formatIndianDate, formatIndianDateTime } = useLocalizedFormat();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', address: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<{ customer: Customer; jobs: Job[]; payments: Payment[] } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'outstanding'>(outstandingOnly ? 'outstanding' : 'all');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payJobId, setPayJobId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [paySaving, setPaySaving] = useState(false);
  const [payToast, setPayToast] = useState<string | null>(null);

  useEffect(() => {
    if (outstandingOnly) setBalanceFilter('outstanding');
  }, [outstandingOnly]);

  useEffect(() => {
    if (!openPaymentForCustomerId) return;
    const c = customers.find((x) => x.id === openPaymentForCustomerId);
    if (!c) return;
    setPayCustomerId(String(c.id));
    setPayAmount(c.outstanding_balance > 0 ? String(c.outstanding_balance) : '');
    setPayJobId('');
    setPaymentOpen(true);
    onPaymentPromptHandled?.();
  }, [openPaymentForCustomerId, customers, onPaymentPromptHandled]);

  const filtered = customers.filter((c) => {
    if (balanceFilter === 'outstanding' && c.outstanding_balance <= 0) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.address.toLowerCase().includes(q)
    );
  });

  const payCustomerJobs = useMemo(() => {
    if (!payCustomerId) return [];
    return jobs.filter((j) => j.customer_id === Number(payCustomerId) && j.status !== 'Cancelled' && j.balance > 0);
  }, [jobs, payCustomerId]);

  function openPaymentModal(customer?: Customer) {
    const target = customer || customers.find((c) => c.outstanding_balance > 0) || customers[0];
    if (!target) return;
    setPayCustomerId(String(target.id));
    setPayAmount(target.outstanding_balance > 0 ? String(target.outstanding_balance) : '');
    setPayJobId('');
    setPayMethod('Cash');
    setPaymentOpen(true);
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!payCustomerId || !Number.isFinite(amt) || amt <= 0) return;
    setPaySaving(true);
    try {
      const res = await api.recordPayment({
        customer_id: Number(payCustomerId),
        job_id: payJobId ? Number(payJobId) : null,
        amount: amt,
        method: payMethod,
        idempotency_key: createIdempotencyKey('pay'),
        notes: '',
      });
      setPaymentOpen(false);
      setPayToast(
        t('customers.paymentSuccess', {
          amount: formatINR(res.payment.amount),
          balance: formatINR(res.customer.outstanding_balance),
        }),
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('jobSheet.paymentError'));
    } finally {
      setPaySaving(false);
    }
  }

  function openCreate() {
    setEditing(null);
    setForm({ name: '', phone: '', address: '', notes: '' });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(c: Customer) {
    setEditing(c);
    setForm({ name: c.name, phone: c.phone, address: c.address, notes: c.notes });
    setError(null);
    setModalOpen(true);
  }

  async function openDetail(id: number) {
    setLoadingDetail(true);
    try {
      const d = await api.getCustomerDetail(id);
      setDetail(d);
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError(t('customers.nameRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        await api.updateCustomer(editing.id, form);
      } else {
        await api.createCustomer(form);
      }
      setModalOpen(false);
      onRefresh();
      if (detail && editing && detail.customer.id === editing.id) {
        void openDetail(editing.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('customers.saveError'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-charcoal/40 absolute left-3 top-1/2 -translate-y-1/2" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('customers.search')} className="rs-input pl-10" />
        </div>
        <button type="button" onClick={openCreate} className="rs-btn-primary w-full">
          <Plus className="w-5 h-5" />
          {t('customers.add')}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setBalanceFilter('outstanding')}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              balanceFilter === 'outstanding' ? 'bg-accent text-white' : 'bg-white border border-border-warm text-charcoal/70'
            }`}
          >
            {t('customers.filterOutstanding')}
          </button>
          <button
            type="button"
            onClick={() => setBalanceFilter('all')}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              balanceFilter === 'all' ? 'bg-teal text-white' : 'bg-white border border-border-warm text-charcoal/70'
            }`}
          >
            {t('customers.filterAllBalances')}
          </button>
        </div>
        <button type="button" onClick={() => openPaymentModal()} className="rs-btn-secondary text-xs py-2 px-3">
          <IndianRupee className="w-4 h-4" />
          {t('customers.recordPayment')}
        </button>
      </div>

      {payToast && (
        <p className="rounded-xl border border-teal/20 bg-teal/10 px-3 py-2 text-sm font-medium text-teal">{payToast}</p>
      )}

      <div className="space-y-2.5">
        {filtered.map((c) => (
          <div
            key={c.id}
            className={`rs-card p-4 ${highlightCustomerId === c.id ? 'ring-2 ring-accent shadow-md' : ''}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="h-11 w-11 rounded-xl bg-teal/10 text-teal flex items-center justify-center font-bold shrink-0">
                  {c.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-charcoal truncate">{c.name}</h3>
                  <p className="text-xs text-charcoal/60 flex items-center gap-1 mt-0.5">
                    <Phone className="w-3 h-3 shrink-0" /> {c.phone || t('customers.noPhone')}
                  </p>
                  {c.address && (
                    <p className="text-xs text-charcoal/60 flex items-center gap-1 mt-0.5 truncate">
                      <MapPin className="w-3 h-3 shrink-0" /> {c.address}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => openEdit(c)}
                className="min-h-[44px] min-w-[44px] rounded-xl border border-border-warm flex items-center justify-center text-charcoal"
                title={t('common.edit')}
              >
                <Edit2 className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-3 pt-3 border-t border-border-warm flex items-center justify-between gap-2 text-xs flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-charcoal">
                  {c.job_count} {t('customers.jobs')}
                </span>
                <PaymentStatusBadge status={c.payment_status} />
              </div>
              <div className="text-right shrink-0 flex flex-col items-end gap-1">
                {c.outstanding_balance > 0 ? (
                  <>
                    <span className="font-bold text-accent text-base">
                      {formatINR(c.outstanding_balance)} {t('customers.due')}
                    </span>
                    <button
                      type="button"
                      onClick={() => openPaymentModal(c)}
                      className="text-[11px] font-bold text-teal underline min-h-[32px]"
                    >
                      {t('customers.recordPayment')}
                    </button>
                  </>
                ) : (
                  <span className="font-semibold text-teal">
                    {formatINR(c.total_paid)} {t('customers.paidLabel')}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between text-xs text-charcoal/50">
              <span>{t('customers.addedOn', { date: formatIndianDate(c.created_at) })}</span>
              <button type="button" onClick={() => void openDetail(c.id)} className="font-semibold text-teal min-h-[40px] px-2">
                {t('customers.viewHistory')} →
              </button>
            </div>
          </div>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="rs-card border-dashed p-8 text-center text-sm text-charcoal/55">{t('customers.noMatch')}</div>
      )}

      {paymentOpen && (
        <div className="rs-sheet">
          <div className="rs-sheet-panel">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-charcoal">{t('customers.recordPayment')}</h3>
              <button type="button" onClick={() => setPaymentOpen(false)} className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-ivory flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void submitPayment(e)} className="space-y-3">
              <Field label={t('jobs.customerLabel')}>
                <select
                  value={payCustomerId}
                  onChange={(e) => {
                    setPayCustomerId(e.target.value);
                    const cust = customers.find((x) => x.id === Number(e.target.value));
                    setPayAmount(cust && cust.outstanding_balance > 0 ? String(cust.outstanding_balance) : '');
                    setPayJobId('');
                  }}
                  className="rs-input"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.outstanding_balance > 0 ? `${formatINR(c.outstanding_balance)} due` : 'settled'})
                    </option>
                  ))}
                </select>
              </Field>
              {payCustomerJobs.length > 0 && (
                <Field label={t('jobs.editTitle')}>
                  <select value={payJobId} onChange={(e) => setPayJobId(e.target.value)} className="rs-input">
                    <option value="">—</option>
                    {payCustomerJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.service_type} ({formatINR(j.balance)} due)
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label={t('voice.amountReceived')}>
                <input type="number" min={1} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="rs-input" />
              </Field>
              <Field label={t('voice.paymentMethod')}>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="rs-input">
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t(`paymentMethod.${m}` as MessageKey)}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="text-[11px] text-charcoal/55">{t('jobSheet.partialHint')}</p>
              <button type="submit" disabled={paySaving} className="rs-btn-primary w-full">
                {paySaving ? t('common.saving') : t('jobSheet.savePayment')}
              </button>
            </form>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="rs-sheet">
          <div className="rs-sheet-panel">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-charcoal">{editing ? t('customers.editTitle') : t('customers.addTitle')}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-ivory flex items-center justify-center" aria-label={t('common.close')}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <Field label={t('customers.nameLabel')}>
                <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('customers.namePlaceholder')} className="rs-input" />
              </Field>
              <Field label={t('customers.phoneLabel')}>
                <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rs-input" />
              </Field>
              <Field label={t('customers.addressLabel')}>
                <input type="text" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder={t('customers.addressPlaceholder')} className="rs-input" />
              </Field>
              <Field label={t('customers.notesLabel')}>
                <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder={t('customers.notesPlaceholder')} className="rs-input min-h-[80px]" />
              </Field>
              {error && <p className="text-sm text-rose-700">{error}</p>}
              <div className="flex flex-col-reverse gap-2 pt-2 pb-2">
                <button type="button" onClick={() => setModalOpen(false)} className="rs-btn-secondary">
                  {t('common.cancel')}
                </button>
                <button type="submit" disabled={saving} className="rs-btn-primary">
                  {saving ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {(detail || loadingDetail) && (
        <div className="rs-sheet">
          <div className="rs-sheet-panel">
            {loadingDetail && !detail ? (
              <p className="py-12 text-center text-sm text-charcoal/60">{t('customers.loadingDetail')}</p>
            ) : (
              detail && (
                <DetailPanel
                  detail={detail}
                  t={t}
                  formatIndianDateTime={formatIndianDateTime}
                  onClose={() => setDetail(null)}
                  onDeleteJob={async (job) => {
                    const ok = await deleteJobAfterConfirm(
                      job.id,
                      t('jobs.deleteConfirm', { customer: job.customer_name, service: job.service_type }),
                    );
                    if (!ok) return;
                    await openDetail(detail.customer.id);
                    onRefresh();
                  }}
                />
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-semibold text-charcoal mb-1">{label}</label>
      {children}
    </div>
  );
}

function DetailPanel({
  detail,
  t,
  formatIndianDateTime,
  onClose,
  onDeleteJob,
}: {
  detail: { customer: Customer; jobs: Job[]; payments: Payment[] };
  t: (k: MessageKey, v?: Record<string, string>) => string;
  formatIndianDateTime: (iso: string | null | undefined) => string;
  onClose: () => void;
  onDeleteJob: (job: Job) => Promise<void>;
}) {
  const c = detail.customer;
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-11 w-11 rounded-xl bg-teal text-white flex items-center justify-center shrink-0">
            <User className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-charcoal truncate">{c.name}</h3>
            <p className="text-xs text-charcoal/60 truncate">
              {c.phone || t('customers.noPhone')}
              {c.address ? ` • ${c.address}` : ''}
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-ivory flex items-center justify-center" aria-label={t('common.close')}>
          <X className="w-5 h-5" />
        </button>
      </div>

      {c.notes && (
        <p className="rounded-xl bg-ivory p-3 text-xs text-charcoal/70 border border-border-warm">
          {t('customers.detail.notesPrefix')} {c.notes}
        </p>
      )}

      <div className="grid grid-cols-3 gap-2 text-center">
        <MiniStat label={t('customers.detail.totalBilled')} value={formatINR(c.total_billed)} />
        <MiniStat label={t('customers.detail.paid')} value={formatINR(c.total_paid)} accent="teal" />
        <MiniStat label={t('customers.detail.outstanding')} value={formatINR(c.outstanding_balance)} accent="orange" />
      </div>

      <section>
        <h4 className="text-sm font-bold text-charcoal mb-2">{t('customers.detail.jobsTitle', { count: String(detail.jobs.length) })}</h4>
        {detail.jobs.length === 0 ? (
          <p className="text-xs text-charcoal/55">{t('customers.detail.noJobs')}</p>
        ) : (
          <ul className="space-y-2">
            {detail.jobs.map((j) => (
              <li key={j.id} className="rs-card p-3 flex items-center justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-charcoal">{j.service_type}</span>
                    <JobStatusBadge status={j.status} />
                  </div>
                  <p className="text-xs text-charcoal/55 mt-0.5">{formatIndianDateTime(j.appointment_at)}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p className="font-bold text-charcoal">{formatINR(j.total_cost)}</p>
                    <p className="text-xs text-charcoal/55">{t('customers.detail.balance', { amount: formatINR(j.balance) })}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteJob(j)}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-200 flex items-center justify-center text-rose-700 hover:bg-rose-50"
                    aria-label={t('jobs.deleteJob')}
                    title={t('jobs.deleteJob')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h4 className="text-sm font-bold text-charcoal mb-2">{t('customers.detail.paymentsTitle', { count: String(detail.payments.length) })}</h4>
        {detail.payments.length === 0 ? (
          <p className="text-xs text-charcoal/55">{t('customers.detail.noPayments')}</p>
        ) : (
          <ul className="space-y-2">
            {detail.payments.map((p) => (
              <li key={p.id} className="rounded-xl border border-teal/15 bg-teal/5 p-3 text-sm">
                <p className="font-semibold text-charcoal">
                  {formatINR(p.amount)} ({p.method})
                </p>
                <p className="text-xs text-charcoal/55 mt-0.5">
                  {p.service_type || '—'} • {formatIndianDateTime(p.paid_at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function MiniStat({ label, value, accent }: { label: string; value: string; accent?: 'teal' | 'orange' }) {
  const color = accent === 'orange' ? 'text-accent' : accent === 'teal' ? 'text-teal' : 'text-charcoal';
  return (
    <div className="rounded-xl bg-ivory border border-border-warm p-2.5">
      <p className="text-[10px] text-charcoal/55 leading-tight">{label}</p>
      <p className={`text-sm font-bold mt-0.5 ${color}`}>{value}</p>
    </div>
  );
}