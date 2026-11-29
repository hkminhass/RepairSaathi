import type { ParsedVoiceCommand } from './types';
import type { WorkNavigationTarget } from './workNavigation';

/** After a read-only voice query, open the matching Work screen when helpful. */
export function resolveVoiceWorkNavigation(result: ParsedVoiceCommand): WorkNavigationTarget | null {
  if (result.needsClarification || result.requiresConfirmation) return null;

  switch (result.intent) {
    case 'LIST_TODAYS_JOBS':
      return { section: 'jobs', todayOnly: true, jobTimeFilter: 'all' };
    case 'LIST_UPCOMING_JOBS':
      return { section: 'jobs', jobTimeFilter: 'upcoming' };
    case 'CHECK_PENDING_PAYMENTS':
      return { section: 'customers', outstandingOnly: true };
    case 'GET_CUSTOMER_HISTORY':
      return {
        section: 'customers',
        customerId: result.extracted.customerId,
        outstandingOnly: false,
      };
    default:
      return null;
  }
}