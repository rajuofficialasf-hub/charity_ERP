import type { DateFieldProps, MonthFieldProps, TimeFieldProps } from '@/ui/contract';
import type * as Pickers from './pickers';

import { useState, useEffect } from 'react';

import MuiSkeleton from '@mui/material/Skeleton';

// ----------------------------------------------------------------------

// The calendar (the date pickers and Day.js) comes with the first page that shows a date, not with
// the sign-in page: the first date field loads it, and every field after that draws at once.

type Calendar = typeof Pickers;

let calendar: Calendar | undefined;
let loading: Promise<Calendar> | undefined;

/**
 * Loads the calendar once; a field drawn after it has loaded needs no wait. A load that fails (a
 * dropped request on a weak network) is forgotten, so the next call asks again.
 */
export function loadCalendar(): Promise<Calendar> {
  loading ??= import('./pickers').then(
    (loaded) => {
      calendar = loaded;
      return loaded;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/** The first wait before a failed load is tried again, doubled after each failure up to the last. */
const RETRY_FIRST_MS = 2_000;
const RETRY_LAST_MS = 30_000;

function useCalendar(): Calendar | undefined {
  const [loaded, setLoaded] = useState(calendar);
  useEffect(() => {
    if (loaded) return;
    let live = true;
    let wait = RETRY_FIRST_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      clearTimeout(timer);
      timer = undefined;
      loadCalendar().then(
        (next) => {
          if (live) setLoaded(next);
        },
        () => {
          // tried again after a pause, or at once when the network comes back
          if (!live) return;
          timer = setTimeout(attempt, wait);
          wait = Math.min(wait * 2, RETRY_LAST_MS);
        },
      );
    };
    const retryNow = () => {
      if (timer !== undefined) attempt();
    };
    attempt();
    window.addEventListener('online', retryNow);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener('online', retryNow);
    };
  }, [loaded]);
  return loaded;
}

/** The field's place, at its height, while the calendar arrives. */
const Waiting = () => (
  <MuiSkeleton variant="rounded" height={56} aria-hidden="true" data-calendar-waiting />
);

export function DateField(props: DateFieldProps) {
  const loaded = useCalendar();
  return loaded ? <loaded.DateField {...props} /> : <Waiting />;
}

export function TimeField(props: TimeFieldProps) {
  const loaded = useCalendar();
  return loaded ? <loaded.TimeField {...props} /> : <Waiting />;
}

export function MonthField(props: MonthFieldProps) {
  const loaded = useCalendar();
  return loaded ? <loaded.MonthField {...props} /> : <Waiting />;
}
