import { useEffect, useState } from 'react';

const COMPACT_QUERY = '(max-width: 900px)';

/** Whether the window is too narrow for the full toolbars. */
export function useCompactToolbar(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(COMPACT_QUERY);
    const update = () => setCompact(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return compact;
}
