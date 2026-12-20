import type { Dayjs } from 'dayjs';
import type { DateFieldProps, TimeFieldProps, MonthFieldProps } from '@/ui/contract';

import { type ReactNode, useState } from 'react';

import dayjs from 'dayjs';

import { TimePicker } from '@mui/x-date-pickers/TimePicker';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';

import { Icon } from './icon';
import { useLabels } from './labels';
import { useFieldSize } from './field-size-context';

// ----------------------------------------------------------------------

// Values cross the contract as ISO strings ("2026-10-25", "09:30", "2026-10") and "" when empty.
const DATE = 'YYYY-MM-DD';
const MONTH = 'YYYY-MM';
const TIME = 'HH:mm';

const parse = (value: string, format: string): Dayjs | null => {
  if (!value) return null;
  const parsed = dayjs(format === TIME ? `2000-01-01T${value}` : value);
  return parsed.isValid() ? parsed : null;
};

const write = (value: Dayjs | null, format: string) =>
  value && value.isValid() ? value.format(format) : '';

const CalendarIcon = () => <Icon name="calendar" size={22} />;

/** The picker's own words (the parts of a date, the calendar's buttons) in the app's language. */
function useLocaleText() {
  const labels = useLabels();
  return {
    openDatePickerDialogue: () => labels.openCalendar,
    previousMonth: labels.previousMonth,
    nextMonth: labels.nextMonth,
    day: labels.datePartDay,
    month: labels.datePartMonth,
    year: labels.datePartYear,
    empty: labels.datePartEmpty,
    // an empty date reads "দিন-মাস-বছর" in the page's words, not "DD-MM-YYYY"
    fieldDayPlaceholder: () => labels.datePartDay,
    fieldMonthPlaceholder: () => labels.datePartMonth,
    fieldYearPlaceholder: () => labels.datePartYear,
    calendarViewSwitchingButtonAriaLabel: (view: string) =>
      view === 'year' ? labels.switchToDayView : labels.switchToYearView,
  };
}

const LOCALIZED_FORMATS = {
  LT: 'HH:mm',
  LTS: 'HH:mm:ss',
  L: 'DD-MM-YYYY',
  LL: 'D MMMM YYYY',
  LLL: 'D MMMM YYYY HH:mm',
  LLLL: 'dddd, D MMMM YYYY HH:mm',
};

/**
 * The calendar's month and day names from the labels, as a dayjs locale of their own: the page's
 * language names them, and the dates keep the English digits the app writes everywhere.
 */
function CalendarWords({ children }: { children: ReactNode }) {
  const labels = useLabels();
  const months = labels.monthNames.split(',');
  const days = labels.weekdayNames.split(',');
  // dayjs finds a locale again by its name in lower case
  const name = `asf-${months[0]}-${days[0]}`.toLowerCase();
  dayjs.locale(
    {
      name,
      months,
      monthsShort: months,
      weekdays: days,
      weekdaysShort: days,
      weekdaysMin: days,
      weekStart: 0,
      // the picker reads the localized formats; the app writes its own, so these only fill them
      formats: LOCALIZED_FORMATS,
      ordinal: (n: number) => String(n),
      // the calendar never writes a relative time, the one part of a locale it leaves out
    } as ILocale,
    undefined,
    true,
  );
  return (
    <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={name}>
      {children}
    </LocalizationProvider>
  );
}
const ClockIcon = () => <Icon name="clock" size={22} />;

function fieldSlot({
  name,
  error,
  hint,
  required,
  onBlur,
}: Pick<DateFieldProps, 'name' | 'error' | 'hint' | 'required' | 'onBlur'>, size: 'small' | 'medium') {
  return {
    textField: {
      name,
      size,
      required,
      fullWidth: true,
      error: Boolean(error),
      helperText: error ?? hint,
      onBlur,
    },
  };
}

export function DateField({
  label,
  value,
  onChange,
  disabled,
  min,
  max,
  ...field
}: DateFieldProps) {
  const localeText = useLocaleText();
  const size = useFieldSize();
  // what the field shows; a date still being typed (a part empty, or a year of fewer than four
  // digits) stays here and the page gets an empty value until it is whole
  const [draft, setDraft] = useState<Dayjs | null>(() => parse(value, DATE));
  const [given, setGiven] = useState(value);
  // the values sent and not yet handed back: a page that answers each change a moment later (an
  // address) hands them back while the next keys are typed, and they must not reset the typing
  const [sent, setSent] = useState<string[]>([]);
  if (value !== given) {
    setGiven(value);
    const echo = sent.indexOf(value);
    if (echo >= 0) setSent(sent.slice(echo + 1));
    else {
      setSent([]);
      setDraft(parse(value, DATE));
    }
  }
  const change = (next: Dayjs | null) => {
    setDraft(next);
    const whole = !next || (next.isValid() && next.year() >= 1000);
    const out = whole ? write(next, DATE) : '';
    if (out === (sent.at(-1) ?? given)) return;
    setSent([...sent, out]);
    onChange(out);
  };
  return (
    <CalendarWords>
      <DatePicker
        localeText={localeText}
        label={label}
        value={draft}
        onChange={change}
        disabled={disabled}
        minDate={min ? dayjs(min) : undefined}
        maxDate={max ? dayjs(max) : undefined}
        // the app writes every date day-month-year in English digits
        format="DD-MM-YYYY"
        // the day's short name as the labels give it, not its first letter
        dayOfWeekFormatter={(day) => day.format('dd')}
        slots={{ openPickerIcon: CalendarIcon }}
        slotProps={fieldSlot(field, size)}
      />
    </CalendarWords>
  );
}

export function MonthField({
  label,
  value,
  onChange,
  disabled,
  min,
  max,
  ...field
}: MonthFieldProps) {
  const localeText = useLocaleText();
  const size = useFieldSize();
  return (
    <CalendarWords>
      <DatePicker
        localeText={localeText}
        label={label}
        views={['year', 'month']}
        openTo="month"
        value={parse(value, MONTH)}
        onChange={(next) => onChange(write(next, MONTH))}
        disabled={disabled}
        minDate={min ? dayjs(min) : undefined}
        maxDate={max ? dayjs(max) : undefined}
        format="MMMM YYYY"
        slots={{ openPickerIcon: CalendarIcon }}
        slotProps={fieldSlot(field, size)}
      />
    </CalendarWords>
  );
}

export function TimeField({ label, value, onChange, disabled, ...field }: TimeFieldProps) {
  const size = useFieldSize();
  return (
    <CalendarWords>
      <TimePicker
        label={label}
        value={parse(value, TIME)}
        onChange={(next) => onChange(write(next, TIME))}
        disabled={disabled}
        slots={{ openPickerIcon: ClockIcon }}
        slotProps={fieldSlot(field, size)}
      />
    </CalendarWords>
  );
}
