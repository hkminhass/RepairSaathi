export type WorkNavigationTarget = {
  section: 'jobs' | 'customers';
  outstandingOnly?: boolean;
  customerId?: number;
  openPayment?: boolean;
  /** Show only jobs scheduled for today (IST). */
  todayOnly?: boolean;
  jobTimeFilter?: 'upcoming' | 'completed' | 'all';
};