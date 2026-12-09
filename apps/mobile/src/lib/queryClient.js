// The app's one React Query cache. Kept in its own file so non-screen code (the rider's
// offline sync) can refresh queries without importing a screen.
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15 * 1000 } },
});
