// Server data for the consumer app (React Query). After any change, refreshPlanData()
// refetches every screen that depends on the plan, so Home, Plan and Calendar agree.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export const keys = {
  home: ['home'],
  plan: ['plan'],
  products: ['products'],
  calendar: (month) => ['calendar', month],
  wallet: ['wallet'],
  offers: ['offers'],
  statement: (month) => ['statement', month],
  notifications: ['notifications'],
  profile: ['profile'],
  rewards: ['rewards'],
};

export const useHome = () => useQuery({ queryKey: keys.home, queryFn: () => api('/me/home') });
export const usePlan = () => useQuery({ queryKey: keys.plan, queryFn: () => api('/me/plan') });
export const useProducts = () => useQuery({ queryKey: keys.products, queryFn: () => api('/products'), staleTime: 5 * 60 * 1000 });
// month is 'YYYY-MM', or null for the current IST month (the server decides which that is).
const monthQuery = (month) => (month ? `?month=${month}` : '');
export const useCalendar = (month) => useQuery({ queryKey: keys.calendar(month ?? 'current'), queryFn: () => api(`/me/calendar${monthQuery(month)}`) });
export const useWallet = () => useQuery({ queryKey: keys.wallet, queryFn: () => api('/me/wallet') });
export const useOffers = () => useQuery({ queryKey: keys.offers, queryFn: () => api('/me/offers') });
export const useStatement = (month) => useQuery({ queryKey: keys.statement(month ?? 'current'), queryFn: () => api(`/me/statement${monthQuery(month)}`) });
export const useNotifications = () => useQuery({ queryKey: keys.notifications, queryFn: () => api('/me/notifications') });
export const useRewards = () => useQuery({ queryKey: keys.rewards, queryFn: () => api('/me/rewards') });
export const useProfile = () => useQuery({ queryKey: keys.profile, queryFn: () => api('/me/profile') });

export function useRefreshPlanData() {
  const qc = useQueryClient();
  return () => Promise.all(['home', 'plan', 'calendar', 'wallet', 'offers', 'profile', 'rewards'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
