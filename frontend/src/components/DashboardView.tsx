import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  IndianRupee,
  Mic,
  Wrench,
  AlertTriangle,
} from 'lucide-react';
import type { DashboardData, JobStatus } from '../types';
import { formatIndianDateTime, formatINR } from '../utils/format';
import { JobStatusBadge, PaymentStatusBadge } from './StatusBadge';

interface Props {
  data: DashboardData;
  onOpenVoice: () => void;
  onQuickStatusChange: (jobId: number, status: JobStatus) => void;
  onNavigateTab: (tab: 'voice' | 'dashboard' | 'customers' | 'jobs' | 'payments' | 'settings') => void;
}

export function DashboardView({ data, onOpenVoice, onQuickStatusChange, onNavigateTab }: Props) {
  const { stats, todaysJobs, upcomingAppointments, pendingCustomers, recentActivity } = data;

  return (
    <div className="space-y-6">
      {/* Voice CTA Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-indigo-600 via-blue-600 to-indigo-700 p-5 sm:p-6 text-white shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-100">
            Voice-First Business Assistant
          </p>
          <h2 className="text-xl sm:text-2xl font-bold mt-1">
            Add jobs, update work, or log payments by speaking
          </h2>
          <p className="text-sm text-indigo-100 mt-1">
            Try: “Rahul ka AC repair job add karo” or “Kitne customers ka payment baaki hai?”
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenVoice}
          className="inline-flex items-center justify-center gap-2.5 rounded-2xl bg-white px-5 py-3.5 text-sm font-bold text-indigo-700 shadow-sm hover:bg-indigo-50 transition-colors shrink-0 cursor-pointer"
        >
          <Mic className="w-5 h-5 text-orange-500" />
          Open Voice Assistant
        </button>
      </div>

      {/* KPI Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('jobs')}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wide">Today&apos;s Jobs</span>
            <CalendarClock className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900">{stats.todaysJobsCount}</p>
          <p className="text-xs text-slate-500 mt-1">{stats.activeJobsCount} active • {stats.completedJobsCount} completed</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('jobs')}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wide">Active Jobs</span>
            <Wrench className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900">{stats.activeJobsCount}</p>
          <p className="text-xs text-slate-500 mt-1">{stats.upcomingAppointmentsCount} upcoming slots</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('payments')}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-rose-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wide">Pending Payments</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-rose-600">{formatINR(stats.totalPendingPayments)}</p>
          <p className="text-xs text-slate-500 mt-1">{stats.pendingCustomersCount} customer(s) due</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('payments')}
          className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-emerald-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wide">Payments Received</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-emerald-700">{formatINR(stats.totalPaymentsReceived)}</p>
          <p className="text-xs text-slate-500 mt-1">{formatINR(stats.paymentsThisMonth)} this month</p>
        </button>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Today's Jobs */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900">Today&apos;s Jobs</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('jobs')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {todaysJobs.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No jobs scheduled for today.</p>
          ) : (
            <div className="space-y-3">
              {todaysJobs.map((job) => (
                <div key={job.id} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900 text-sm">{job.customer_name}</p>
                      <JobStatusBadge status={job.status} />
                    </div>
                    <p className="text-sm text-slate-700 mt-0.5">{job.service_type}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {formatIndianDateTime(job.appointment_at)} • {formatINR(job.total_cost)}
                    </p>
                  </div>
                  {job.status !== 'Completed' && (
                    <button
                      type="button"
                      onClick={() => onQuickStatusChange(job.id, 'Completed')}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Done
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Appointments */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900">Upcoming Appointments</h3>
            <span className="text-xs font-semibold text-slate-500">{upcomingAppointments.length} scheduled</span>
          </div>
          {upcomingAppointments.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No upcoming appointments.</p>
          ) : (
            <div className="space-y-3">
              {upcomingAppointments.slice(0, 5).map((job) => (
                <div key={job.id} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900 text-sm">{job.customer_name}</p>
                      <JobStatusBadge status={job.status} />
                    </div>
                    <p className="text-sm text-slate-700 mt-0.5">{job.service_type}</p>
                    <p className="text-xs text-indigo-700 font-medium mt-1">{formatIndianDateTime(job.appointment_at)}</p>
                  </div>
                  <span className="text-sm font-bold text-slate-800">{formatINR(job.total_cost)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Pending Payments */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900">Pending Payment Follow-ups</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('payments')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              Collect <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {pendingCustomers.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">All customer payments are settled.</p>
          ) : (
            <div className="space-y-2.5">
              {pendingCustomers.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-2xl border border-slate-100 bg-rose-50/40 px-4 py-3">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{c.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-slate-500">{c.phone || 'No phone'}</span>
                      <PaymentStatusBadge status={c.payment_status} />
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-rose-600">{formatINR(c.outstanding_balance)}</p>
                    <p className="text-[11px] text-slate-500">Paid {formatINR(c.total_paid)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Business Activity */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-600" />
              Recent Business Activity
            </h3>
          </div>
          {recentActivity.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No recent activity yet.</p>
          ) : (
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {recentActivity.map((act) => (
                <div key={act.id} className="flex items-start gap-3 text-sm border-b border-slate-100 pb-2.5 last:border-0 last:pb-0">
                  <span className="mt-1.5 h-2 w-2 rounded-full bg-indigo-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-800 leading-snug">{act.summary}</p>
                    {act.voice_transcript && (
                      <p className="text-xs text-indigo-600 mt-0.5 truncate">Voice: “{act.voice_transcript}”</p>
                    )}
                    <p className="text-[11px] text-slate-400 mt-0.5">{formatIndianDateTime(act.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
