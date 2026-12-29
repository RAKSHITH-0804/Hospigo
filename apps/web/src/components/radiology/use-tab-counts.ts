import { useEffect, useRef, useState } from 'react';
import { listStudies } from '@/lib/radiology/client';
import type { StudiesResponse } from '@/lib/radiology/types';

/**
 * The count chips of the two tabs of a scan list. The open tab's count follows its list; the other one comes from the
 * page and is asked again after a change (`tick`). Without `otherTotal` there are no chips.
 */
export function useTabCounts(
  tabs: { todo: string; done: string },
  tab: 'todo' | 'done',
  tick: number,
  initialTotal: number | undefined,
  otherTotal: number | undefined,
  /** The open tab's list, or null while a search narrows it. */
  list: StudiesResponse | null,
): { todo?: number; done?: number } {
  const [counts, setCounts] = useState({ todo: initialTotal, done: otherTotal });
  const seen = useRef(tick);
  const open = useRef(tab);
  open.current = tab;
  const listed = useRef(list);
  const enabled = otherTotal !== undefined;

  // only a list that has just arrived says something about the open tab
  useEffect(() => {
    if (!list || listed.current === list) return;
    listed.current = list;
    setCounts((c) => ({ ...c, [open.current]: list.total }));
  }, [list]);

  useEffect(() => {
    if (!enabled || seen.current === tick) return;
    seen.current = tick;
    const other = open.current === 'todo' ? 'done' : 'todo';
    void listStudies({ status: tabs[other], q: '', page: 1, sort: 'asc' }).then((result) => {
      if (result.ok) setCounts((c) => ({ ...c, [other]: result.data.total }));
    });
  }, [enabled, tick, tabs]);

  return enabled ? counts : {};
}
