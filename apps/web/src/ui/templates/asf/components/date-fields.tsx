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

/** Loads the calendar once; a field drawn after it has loaded needs no wait. */
export function loadCalendar(): Promise<Calendar> {
  loading ??= import('./pickers').then((loaded) => {
    calendar = loaded;
    return loaded;
  });
  return loading;
}

function useCalendar(): Calendar | undefined {
  const [loaded, setLoaded] = useState(calendar);
  useEffect(() => {
    if (loaded) return;
    let live = true;
    void loadCalendar().then((next) => {
      if (live) setLoaded(next);
    });
    return () => {
      live = false;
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
