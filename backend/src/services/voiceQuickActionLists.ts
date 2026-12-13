import type { CustomerWithStats, JobWithPayment } from '../types.js';
import { findCustomersByNameForVoice, getJobById, listCustomers, listJobs } from './businessService.js';
function formatListAppointment(iso: string): string {
  const parts = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
  if (!parts) return iso.slice(0, 16);
  const hour = Number(parts[2]);
  const minute = parts[3];
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  return `${displayHour}:${minute} ${ampm}`;
}

export type VoiceListScope = 'today_jobs' | 'open_jobs' | 'outstanding_customers';

export type QuickActionJobChoice = {
  jobId: number;
  customerId: number;
  customerName: string;
  serviceType: string;
  appointmentAt: string | null;
  appointmentDisplay: string | null;
  status: string;
};

export type QuickActionCustomerChoice = {
  customerId: number;
  name: string;
  outstandingBalance: number;
};

function isOpenForCompletion(job: JobWithPayment): boolean {
  return job.status !== 'Cancelled' && job.status !== 'Completed';
}

export function listTodayCompletableJobs(): QuickActionJobChoice[] {
  return listJobs({ dateFilter: 'today' })
    .filter(isOpenForCompletion)
    .map(toJobChoice);
}

export function listOpenCompletableJobs(): QuickActionJobChoice[] {
  return listJobs()
    .filter(isOpenForCompletion)
    .map(toJobChoice);
}

export function listOutstandingCustomerChoices(): QuickActionCustomerChoice[] {
  return listCustomers()
    .filter((c) => c.outstanding_balance > 0)
    .sort((a, b) => b.outstanding_balance - a.outstanding_balance || a.name.localeCompare(b.name))
    .map((c) => ({
      customerId: c.id,
      name: c.name,
      outstandingBalance: c.outstanding_balance,
    }));
}

function toJobChoice(job: JobWithPayment): QuickActionJobChoice {
  return {
    jobId: job.id,
    customerId: job.customer_id,
    customerName: job.customer_name || '',
    serviceType: job.service_type,
    appointmentAt: job.appointment_at,
    appointmentDisplay: job.appointment_at ? formatListAppointment(job.appointment_at) : null,
    status: job.status,
  };
}

export function jobChoicesByIds(ids: number[]): QuickActionJobChoice[] {
  const unique = [...new Set(ids)].filter((id) => Number.isFinite(id) && id > 0);
  const choices: QuickActionJobChoice[] = [];
  for (const id of unique) {
    const job = getJobById(id);
    if (job && isOpenForCompletion(job)) choices.push(toJobChoice(job));
  }
  return choices.sort((a, b) => {
    const ta = a.appointmentAt || '';
    const tb = b.appointmentAt || '';
    return ta.localeCompare(tb) || a.customerName.localeCompare(b.customerName);
  });
}

export function customerChoicesByIds(ids: number[]): QuickActionCustomerChoice[] {
  const unique = [...new Set(ids)].filter((id) => Number.isFinite(id) && id > 0);
  const choices: QuickActionCustomerChoice[] = [];
  for (const id of unique) {
    const customer = listCustomers().find((c) => c.id === id);
    if (customer && customer.outstanding_balance > 0) {
      choices.push({
        customerId: customer.id,
        name: customer.name,
        outstandingBalance: customer.outstanding_balance,
      });
    }
  }
  return choices.sort((a, b) => b.outstandingBalance - a.outstandingBalance);
}

export function buildCompletableJobList(): { scope: VoiceListScope; jobs: QuickActionJobChoice[] } {
  const today = listTodayCompletableJobs();
  if (today.length > 0) return { scope: 'today_jobs', jobs: today };
  return { scope: 'open_jobs', jobs: listOpenCompletableJobs() };
}

export function revalidateJobForCompletion(jobId: number): QuickActionJobChoice | null {
  const job = getJobById(jobId);
  if (!job || !isOpenForCompletion(job)) return null;
  return toJobChoice(job);
}

export function revalidateCustomerForPayment(customerId: number): CustomerWithStats | null {
  const customer = listCustomers().find((c) => c.id === customerId);
  if (!customer || customer.outstanding_balance <= 0) return null;
  return customer;
}

function normalizeSearch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

const GENERIC_SERVICE_TOKENS = new Set([
  'repair',
  'service',
  'inspection',
  'check',
  'fix',
  'maintenance',
  'work',
  'job',
]);

function serviceUtteranceMatchesJob(utterance: string, serviceType: string): boolean {
  const serviceHint = utterance.toLowerCase();
  const label = serviceType.toLowerCase();
  if (!serviceHint || !label) return false;
  if (serviceHint.includes(label) || label.includes(serviceHint)) return true;
  return label
    .split(/\s+/)
    .some((w) => w.length > 2 && !GENERIC_SERVICE_TOKENS.has(w) && serviceHint.includes(w));
}

function customersMatchingUtterance(utterance: string) {
  const trimmed = utterance.trim();
  if (!trimmed) return [];
  let voiceMatches = findCustomersByNameForVoice(trimmed);
  if (voiceMatches.length === 0) {
    const head = trimmed.split(/\s+/)[0];
    if (head && head !== trimmed) voiceMatches = findCustomersByNameForVoice(head);
  }
  return voiceMatches;
}

function nameMatchesChoice(spoken: string, fullName: string): boolean {
  const s = normalizeSearch(spoken);
  const n = normalizeSearch(fullName);
  if (!s || !n) return false;
  if (n === s) return true;
  if (n.startsWith(`${s} `)) return true;
  const first = n.split(/\s+/)[0];
  return first === s;
}

export function matchJobsInChoices(
  utterance: string,
  choices: QuickActionJobChoice[],
): { kind: 'one'; job: QuickActionJobChoice } | { kind: 'many'; jobs: QuickActionJobChoice[] } | { kind: 'none' } {
  const serviceHint = utterance.toLowerCase();
  const sameCustomer =
    choices.length > 1 && choices.every((j) => j.customerId === choices[0].customerId);
  let filtered = sameCustomer
    ? choices
    : choices.filter((j) => nameMatchesChoice(utterance, j.customerName));
  if (filtered.length === 0) {
    const voiceMatches = customersMatchingUtterance(utterance);
    if (voiceMatches.length === 1) {
      filtered = choices.filter((j) => j.customerId === voiceMatches[0].id);
    } else if (voiceMatches.length > 1) {
      const ids = new Set(voiceMatches.map((c) => c.id));
      filtered = choices.filter((j) => ids.has(j.customerId));
    }
  }
  if (filtered.length === 0) return { kind: 'none' };
  const serviceFiltered = filtered.filter((j) => serviceUtteranceMatchesJob(serviceHint, j.serviceType));
  const pool = serviceFiltered.length > 0 ? serviceFiltered : filtered;
  if (pool.length === 1) return { kind: 'one', job: pool[0] };
  return { kind: 'many', jobs: pool };
}

export function matchCustomersInChoices(
  utterance: string,
  choices: QuickActionCustomerChoice[],
): { kind: 'one'; customer: QuickActionCustomerChoice } | { kind: 'many'; customers: QuickActionCustomerChoice[] } | { kind: 'none' } {
  let filtered = choices.filter((c) => nameMatchesChoice(utterance, c.name));
  if (filtered.length === 0) {
    const voiceMatches = customersMatchingUtterance(utterance);
    const ids = new Set(voiceMatches.map((c) => c.id));
    filtered = choices.filter((c) => ids.has(c.customerId));
  }
  if (filtered.length === 0) return { kind: 'none' };
  if (filtered.length === 1) return { kind: 'one', customer: filtered[0] };
  return { kind: 'many', customers: filtered };
}

export function wantsShowOtherJobs(text: string): boolean {
  return /\b(?:other|baaki|baki|sab|all|pending|open|dusre|doosre|remaining)\b/i.test(text) && /\b(?:job|jobs|kaam|work)\b/i.test(text);
}

export function wantsSelectionCorrection(text: string): boolean {
  return /\b(?:no|nahi|nahin|galat|wrong|mistake|meant|matlab|actually|sorry)\b/i.test(text);
}