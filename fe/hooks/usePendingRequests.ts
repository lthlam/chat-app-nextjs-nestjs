import useSWR from 'swr';
import { friendsApi } from '@/lib/api';

export const PENDING_KEY = 'pendingRequests';
const EMPTY: any[] = []; // stable reference so effects depending on the list do not loop

export function usePendingRequests() {
  const { data, error, isLoading, mutate } = useSWR(PENDING_KEY, () => friendsApi.getPending());

  return {
    pendingRequestsData: (data as any[]) ?? EMPTY,
    isLoadingPending: isLoading,
    pendingError: error,
    mutatePending: mutate
  };
}
