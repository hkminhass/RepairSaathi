import { useState } from 'react';
import { CheckCircle2, IndianRupee, Plus, X } from 'lucide-react';
import { api } from '../api';
import type { Customer, Job, Payment, PaymentStatus } from '../types';
import { createIdempotencyKey, formatIndianDateTime, formatINR } from '../utils/format';
import { PaymentStatusBadge } from './StatusBadge';

interface Props {
  customers: Customer[];
  jobs: Job[];
  payments: Payment[];
  onRefresh: () => void;
}

export function PaymentsView({ customers, jobs, payments, onRefresh }: Props) {
  const [filter, setFilter] = useState<'All' | PaymentStatus>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const [form, setForm] = useState({
    customer_id: '',
    job_id: '',
    amount: '',
    method: 'Cash',
    notes: '',
  });

  const totalReceived = payments.reduce((sum, p) => sum + p.amount, 0);
  const totalPending = customers.reduce((sum, c) => sum + c.outstanding_balance, 0);
  const pendingCount = customers.filter((c) => c.outstanding_balance > 0).length;

  const filteredCustomers = customers.filter((c) => {
    if (filter === 'All') return c.total_billed > 0 || c.total_paid > 0;
    return c.payment_status === filter;
  });

  function openPaymentModal(customer?: Customer) {
    const targetCustomer = customer || customers.find((c) => c.outstanding_balance > 0) || customers[0];
    const customerJobs = targetCustomer
      ? jobs.filter((j) => j.customer_id === targetCustomer.id && j.status !== 'Cancelled')
      : [];
    const unpaidJob = customerJobs.find((j) => j.balance > 0) || customerJobs[0];

    setIdempotencyKey(createIdempotencyKey('pay'));
    setForm({
      customer_id: targetCustomer ? String(targetCustomer.id) : '',
      job_id: unpaidJob ? String(unpaidJob.id) : '',
      amount: unpaidJob && unpaidJob.balance > 0 ? String(unpaidJob.balance) : targetCustomer?.outstanding_balance ? String(targetCustomer.outstanding_balance) : '',
      method: 'Cash',
      notes: '',
    });
    setError(null);
    setModalOpen(true);
  }

  function handleCustomerSelect(custIdStr: string) {
    const custId = Number(custIdStr);
    const customerJobs = jobs.filter((j) => j.customer_id === custId && j.status !== 'Cancelled');
    const unpaidJob = customerJobs.find((j) => j.balance > 0) || customerJobs[0];
    setForm((prev) => ({
      ...prev,
      customer_id: custIdStr,
      job_id: unpaidJob ? String(unpaidJob.id) : '',
      amount: unpaidJob && unpaidJob.balance > 0 ? String(unpaidJob.balance) : prev.amount,
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const amt = Number(form.amount);
    if (!form.customer_id || !Number.isFinite(amt) || amt <= 0) {
      setError('Select a customer and enter a valid amount greater than ₹0.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await api.recordPayment({
        customer_id: Number(form.customer_id),
        job_id: form.job_id ? Number(form.job_id) : null,
        amount: amt,
        method: form.method,
        idempotency_key: idempotencyKey,
        notes: form.notes.trim(),
      });
      setModalOpen(false);
      setToast(
        res.duplicate
          ? 'Payment was already recorded (duplicate submission prevented).'
          : `Recorded ${formatINR(res.payment.amount)} from ${res.customer.name}. Remaining balance: ${formatINR(res.customer.outstanding_balance)}.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  }

  const selectedCustomerJobs = form.customer_id
    ? jobs.filter((j) => j.customer_id === Number(form.customer_id) && j.status !== 'Cancelled')
    : [];

  return (
    <div className="space-y-5">
      {toast && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{toast}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Received</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{formatINR(totalReceived)}</p>
          <p className="text-xs text-slate-500 mt-0.5">{payments.length} transaction(s)</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Outstanding Balance</p>
          <p className="text-2xl font-extrabold text-rose-600 mt-1">{formatINR(totalPending)}</p>
          <p className="text-xs text-slate-500 mt-0.5">{pendingCount} customer(s) pending</p>
        </div>
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Quick Entry</p>
            <p className="text-sm font-bold text-indigo-950 mt-0.5">Record Full or Partial Payment</p>
          </div>
          <button
            type="button"
            onClick={() => openPaymentModal()}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Receive
          </button>
        </div>
      </div>

      {/* Customer Payment Balances */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h3 className="text-base font-bold text-slate-900">Customer Balances</h3>
          <div className="flex flex-wrap gap-2">
            {(['All', 'Unpaid', 'Partially Paid', 'Paid'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  filter === tab ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredCustomers.map((c) => (
            <div key={c.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900">{c.name}</span>
                  <PaymentStatusBadge status={c.payment_status} />
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Billed: {formatINR(c.total_billed)} • Paid: {formatINR(c.total_paid)}
                </p>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-4">
                <div className="text-left sm:text-right">
                  <p className={`text-base font-extrabold ${c.outstanding_balance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {c.outstanding_balance > 0 ? `${formatINR(c.outstanding_balance)} due` : 'Settled'}
                  </p>
                </div>
                {c.outstanding_balance > 0 && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal(c)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    <IndianRupee className="w-3.5 h-3.5" />
                    Record Payment
                  </button>
                )}
              </div>
            </div>
          ))}
          {filteredCustomers.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500">No customers in this payment status.</p>
          )}
        </div>
      </div>

      {/* Payment Ledger */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-base font-bold text-slate-900 mb-3">Payment History</h3>
        <div className="divide-y divide-slate-100">
          {payments.map((p) => (
            <div key={p.id} className="py-3 flex items-center justify-between gap-3 text-sm">
              <div>
                <p className="font-semibold text-slate-900">{p.customer_name}</p>
                <p className="text-xs text-slate-500">
                  {p.service_type || 'General payment'} • {p.method} • {formatIndianDateTime(p.paid_at)}
                </p>
                {p.notes && <p className="text-xs text-slate-400 mt-0.5">{p.notes}</p>}
              </div>
              <span className="font-bold text-emerald-700">+{formatINR(p.amount)}</span>
            </div>
          ))}
          {payments.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500">No payments recorded yet.</p>
          )}
        </div>
      </div>

      {/* Record Payment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">Record Payment</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl p-1.5 hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Customer *</label>
                <select
                  required
                  value={form.customer_id}
                  onChange={(e) => handleCustomerSelect(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.outstanding_balance > 0 ? `${formatINR(c.outstanding_balance)} due` : 'Settled'})
                    </option>
                  ))}
                </select>
              </div>

              {selectedCustomerJobs.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Job (Optional)</label>
                  <select
                    value={form.job_id}
                    onChange={(e) => {
                      const j = selectedCustomerJobs.find((item) => String(item.id) === e.target.value);
                      setForm({
                        ...form,
                        job_id: e.target.value,
                        amount: j && j.balance > 0 ? String(j.balance) : form.amount,
                      });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  >
                    <option value="">Auto-link latest open job</option>
                    {selectedCustomerJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.service_type} — Due {formatINR(j.balance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    placeholder="e.g. 500"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Method</label>
                  <select
                    value={form.method}
                    onChange={(e) => setForm({ ...form, method: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
                <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="e.g. Advance or GPay ref"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Recording...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
