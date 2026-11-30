import { Button } from '@/components/ui/button.tsx';

import { useLoadOnScroll } from '../hooks/use-load-on-scroll.ts';

export function LibraryMore({ older, loading, failed, load }: { older: boolean; loading: boolean; failed: boolean; load: () => void }) {
  const marker = useLoadOnScroll(!older && !loading && !failed, load);
  let label = 'Load more';
  if (older) label = 'Load older';
  if (failed) label = 'Try loading more';
  if (loading) label = 'Loading recordings…';
  return (
    <div className="flex items-center justify-center px-4 py-6">
      <Button ref={marker} type="button" variant="secondary" className="min-h-11" disabled={loading} onClick={load}>
        {label}
      </Button>
    </div>
  );
}
