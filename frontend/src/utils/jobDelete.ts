import { api } from '../api';

export async function deleteJobAfterConfirm(
  jobId: number,
  confirmMessage: string,
): Promise<boolean> {
  if (typeof window !== 'undefined' && !window.confirm(confirmMessage)) return false;
  await api.deleteJob(jobId);
  return true;
}