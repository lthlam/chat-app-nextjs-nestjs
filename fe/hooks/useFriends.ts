import useSWR from 'swr';
import { friendsApi } from '@/lib/api';

const EMPTY: any[] = []; // stable reference so effects depending on the list do not loop

export function useFriends() {
  const { data, error, isLoading, mutate } = useSWR('friends', () => friendsApi.getFriendList());

  return {
    friendsData: (data as any[]) ?? EMPTY,
    isLoadingFriends: isLoading,
    friendsError: error,
    mutateFriends: mutate
  };
}
