import { useState } from 'react';
import { Calendar, Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { Customer, Job, JobStatus } from '../types';
import { formatINR, fromDatetimeLocalValue, toDatetimeLocalValue } from '../utils/format';
import { JobStatusBadge, PaymentStatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nProvider';
import { JOB_STATUSES, type MessageKey } from '../i18n/messages';
import { useLocalizedFormat } from '../i18n/useFormat';
import { deleteJobAfterConfirm } from '../utils/jobDelete';

const STATUS_TABS: Array<'All' | JobStatus> = ['All', 'New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled'];

interface Props {
  jobs: Job[];
  customers: Customer[];
  onRefresh: () => void;
}

function StatusOptions({ t }: { t: (k: MessageKey) => string }) {
  return JOB_STATUSES.map((s) => (
    <option key={s} value={s}>
      {t(`status.${s}` as MessageKey)}
    </option>
  ));
}

export function JobsView({ jobs, customers, onRefresh }: Props) {
  const { t } = useI18n();
  const { formatIndianDateTime } = useLocalizedFormat();
  const [statusFilter, setStatusFilter] = useState<'All' | JobStatus>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Job | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    customer_id: customers[0]?.id ? String(customers[0].id) : '',
    service_type: '',
    description: '',
    appointment_local: '',
    estimated_cost: '0',
    final_cost: '',
    status: 'Scheduled' as JobStatus,
    notes: '',
  });

  const filtered = jobs.filter((j) => {
    if (statusFilter !== 'All' && j.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      j.customer_name.toLowerCase().includes(q) ||
      j.service_type.toLowerCase().includes(q) ||
      j.description.toLowerCase().includes(q)
    );
  });

  function openCreate() {
    setEditing(null);
    setForm({
      customer_id: customers[0]?.id ? String(customers[0].id) : '',
      service_type: '',
      description: '',
      appointment_local: '',
      estimated_cost: '500',
      final_cost: '',
      status: 'Scheduled',
      notes: '',
    });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(job: Job) {
    setEditing(job);
    setForm({
      customer_id: String(job.customer_id),
      service_type: job.service_type,
      description: job.description,
      appointment_local: toDatetimeLocalValue(job.appointment_at),
      estimated_cost: String(job.estimated_cost),
      final_cost: job.final_cost !== null ? String(job.final_cost) : '',
      status: job.status,
      notes: job.notes,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleStatusChange(jobId: number, nextStatus: JobStatus) {
    await api.updateJob(jobId, { status: nextStatus });
    onRefresh();
  }

  function deleteConfirmMessage(job: Job) {
    return t('jobs.deleteConfirm', { customer: job.customer_name, service: job.service_type });
  }

  async function handleDeleteJob(job: Job, closeModalAfter = false) {
    setDeleting(true);
    setError(null);
    try {
      const ok = await deleteJobAfterConfirm(job.id, deleteConfirmMessage(job));
      if (!ok) return;
      if (closeModalAfter) setModalOpen(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('jobs.deleteError'));
    } finally {
      setDeleting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.customer_id || !form.service_type.trim()) {
      setError(t('jobs.customerRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        customer_id: Number(form.customer_id),
        service_type: form.service_type.trim(),
        description: form.description.trim(),
        appointment_at: fromDatetimeLocalValue(form.appointment_local),
        estimated_cost: Math.max(0, Number(form.estimated_cost) || 0),
        final_cost: form.final_cost !== '' ? Math.max(0, Number(form.final_cost)) : null,
        status: form.status,
        notes: form.notes.trim(),
      };
      if (editing) {
        await api.updateJob(editing.id, payload);
      } else {
        await api.createJob(payload);
      }
      setModalOpen(false);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : t('jobs.saveError'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-charcoal/40 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('jobs.search')}
            className="rs-input pl-10"
          />
        </div>
        <button type="button" onClick={openCreate} className="rs-btn-primary w-full">
          <Plus className="w-5 h-5" />
          {t('jobs.newJob')}
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-0.5 px-0.5 no-scrollbar">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setStatusFilter(tab)}
            className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold cursor-pointer min-h-[40px] ${
              statusFilter === tab
                ? 'bg-teal text-white'
                : 'bg-white border border-border-warm text-charcoal/70'
            }`}
          >
            {tab === 'All' ? t('common.all') : t(`status.${tab}` as MessageKey)}
          </button>
        ))}
      </div>

      <div className="space-y-2.5">
        {filtered.map((job) => (
          <div key={job.id} className="rs-card p-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-charcoal">{job.customer_name}</span>
                <JobStatusBadge status={job.status} />
                <PaymentStatusBadge status={job.payment_status} />
              </div>
              <p className="text-sm font-semibold text-teal">{job.service_type}</p>
              {job.description && <p className="text-xs text-charcoal/65 line-clamp-2">{job.description}</p>}
              <p className="text-xs text-charcoal/55 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-teal" />
                {formatIndianDateTime(job.appointment_at)}
              </p>
              <div className="flex flex-wrap items-end justify-between gap-2 pt-1 border-t border-border-warm">
                <div>
                  <p className="text-lg font-bold text-charcoal">{formatINR(job.total_cost)}</p>
                  <p className="text-xs text-charcoal/60">
                    {t('jobs.paid')} {formatINR(job.paid_amount)} • {t('jobs.due')}{' '}
                    <span className={job.balance > 0 ? 'font-bold text-accent' : 'text-teal font-semibold'}>
                      {formatINR(job.balance)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <select
                    aria-label={t('jobs.updateStatusAria')}
                    value={job.status}
                    onChange={(e) => void handleStatusChange(job.id, e.target.value as JobStatus)}
                    className="flex-1 min-h-[44px] rounded-xl border border-border-warm bg-ivory px-2.5 text-sm font-semibold text-charcoal"
                  >
                    <StatusOptions t={t} />
                  </select>
                  <button
                    type="button"
                    onClick={() => openEdit(job)}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-border-warm flex items-center justify-center text-charcoal hover:bg-ivory"
                    title={t('jobs.editJob')}
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteJob(job)}
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-200 flex items-center justify-center text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    title={t('jobs.deleteJob')}
                    aria-label={t('jobs.deleteJob')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="rs-card border-dashed p-8 text-center text-sm text-charcoal/55">{t('jobs.noMatch')}</div>
        )}
      </div>

      {modalOpen && (
        <div className="rs-sheet">
          <div className="rs-sheet-panel">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-charcoal">{editing ? t('jobs.editTitle') : t('jobs.createTitle')}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-ivory flex items-center justify-center" aria-label={t('common.close')}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div>
                <label className="block text-sm font-semibold text-charcoal mb-1">{t('jobs.customerLabel')}</label>
                <select required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} className="rs-input">
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-charcoal mb-1">{t('jobs.serviceLabel')}</label>
                <input
                  type="text"
                  required
                  value={form.service_type}
                  onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                  placeholder={t('jobs.servicePlaceholder')}
                  className="rs-input"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-charcoal mb-1">{t('jobs.appointmentLabel')}</label>
                <input
                  type="datetime-local"
                  value={form.appointment_local}
                  onChange={(e) => setForm({ ...form, appointment_local: e.target.value })}
                  className="rs-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">{t('jobs.estimatedLabel')}</label>
                  <input type="number" min={0} value={form.estimated_cost} onChange={(e) => setForm({ ...form, estimated_cost: e.target.value })} className="rs-input" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">{t('jobs.finalLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    value={form.final_cost}
                    onChange={(e) => setForm({ ...form, final_cost: e.target.value })}
                    placeholder={t('jobs.finalPlaceholder')}
                    className="rs-input"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-charcoal mb-1">{t('jobs.statusLabel')}</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as JobStatus })} className="rs-input">
                  <StatusOptions t={t} />
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-charcoal mb-1">{t('jobs.descriptionLabel')}</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder={t('jobs.descriptionPlaceholder')}
                  className="rs-input min-h-[80px]"
                />
              </div>
              {error && <p className="text-sm font-medium text-rose-700">{error}</p>}
              {editing && (
                <button
                  type="button"
                  disabled={deleting || saving}
                  onClick={() => void handleDeleteJob(editing, true)}
                  className="w-full min-h-[44px] rounded-xl border border-rose-200 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  {t('jobs.deleteJob')}
                </button>
              )}
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2 pb-2">
                <button type="button" onClick={() => setModalOpen(false)} className="rs-btn-secondary flex-1">
                  {t('common.cancel')}
                </button>
                <button type="submit" disabled={saving || deleting} className="rs-btn-primary flex-1">
                  {saving ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
