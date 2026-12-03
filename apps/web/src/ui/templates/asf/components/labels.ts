import type { UiLabels } from '@/ui/contract';

import { useContext, createContext } from 'react';

// ----------------------------------------------------------------------

/** The words the template shows on its own. A Bengali app passes its own through UiProvider. */
export const DEFAULT_LABELS: UiLabels = {
  mainNavigation: 'Main',
  accountLinks: 'Account',
  socialLinks: 'Follow us',
  openNavigation: 'Open navigation',
  closeNavigation: 'Close navigation',
  collapseNavigation: 'Collapse navigation',
  expandNavigation: 'Expand navigation',
  search: 'Search',
  searchPlaceholder: 'Search pages…',
  searchEmpty: 'No page matches',
  breadcrumb: 'Breadcrumb',
  back: 'Back',
  close: 'Close',
  dismiss: 'Dismiss',
  loading: 'Loading',
  rowsPerPage: 'Rows per page',
  rowsRange: '{from}–{to} of {total}',
  previous: 'Previous',
  next: 'Next',
  colorMode: 'Colour mode',
  lightMode: 'Switch to light mode',
  darkMode: 'Switch to dark mode',
  signOut: 'Sign out',
  filters: 'Filters',
  filtersActive: '{count} active',
  clearFilters: 'Clear filters',
  applyFilters: 'Apply filters',
  removeFilter: 'Remove {label}',
  clearAll: 'Clear all',
  selectAll: 'Select all',
  selectRow: 'Select {name}',
  selectedCount: '{count} selected',
  selectHint: 'Tick rows to act on them together',
  rowActions: 'Actions',
  loadMore: 'Load more',
  pages: 'Pages',
  page: 'Page {page}',
  otherSpecify: 'If other, please specify',
  selectPlaceholder: 'Select',
  noResults: 'No results',
  showOptions: 'Show options',
  clear: 'Clear',
  openCalendar: 'Open calendar',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  datePartDay: 'Day',
  datePartMonth: 'Month',
  datePartYear: 'Year',
  datePartEmpty: 'Empty',
  monthNames:
    'January,February,March,April,May,June,July,August,September,October,November,December',
  weekdayNames: 'Su,Mo,Tu,We,Th,Fr,Sa',
  switchToYearView: 'Choose a year',
  switchToDayView: 'Back to the days',
  tableEmpty: 'Nothing here yet',
  numberLocale: 'en-US',
  locked: 'Locked',
  requestCorrection: 'Request correction',
  changed: 'Changed',
  previousValue: 'Previous value: {value}',
  officialOnly: 'Officials only',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  errorSummaryTitle: 'Please correct the following:',
  cancel: 'Cancel',
  reason: 'Reason',
  takePhoto: 'Take photo',
  chooseFile: 'Choose file',
  chooseFromGallery: 'Choose from gallery',
  dropHere: 'or drop files here',
  removeFile: 'Remove {name}',
  retryUpload: 'Upload again',
  fileCount: '{count} of {max} files',
  fileTooLarge: '{name} is larger than {max}',
  fileWrongType: '{name}: this file type is not accepted',
  fileLimit: '{name}: no more than {max} files can be added',
  uploadSelected: 'Selected',
  uploadCompressing: 'Compressing',
  uploadQueued: 'Waiting (offline)',
  uploadUploading: 'Uploading',
  uploadQuarantined: 'Being checked',
  uploadReady: 'Ready',
  uploadFailed: 'Upload failed',
  uploadRejected: 'Not accepted',
  stepMissing: 'still needed',
  stepDone: 'Done',
  stepCurrent: 'Current',
  stepUpcoming: 'Upcoming',
  stepSkipped: 'Skipped',
  stepRejected: 'Rejected',
  progressText: '{value} of {max} ({percent}%)',
  copy: 'Copy {label}',
  copied: '{label} copied',
  copyFailed: '{label} could not be copied',
  actions: 'Actions',
  offline: 'You are offline; your work is saved on this phone',
  backOnline: 'Back online',
  syncing: 'Syncing',
  syncFailed: 'Sync failed',
  pendingSync: '{count} waiting to sync',
  openOutbox: 'See details',
  connectionStatus: 'Connection and sync',
  moreActions: 'More actions',
  showDetails: 'Show details',
  hideDetails: 'Hide details',
  countName: '{label}, {count} pending',
  backTo: 'Back to {parent}',
  flipDetails: 'Details',
  flipDetailsOf: '{title}: show details',
  flipBack: 'Back',
  flipBackOf: 'Back to the front',
  photoViewer: 'Photo',
  photoPosition: '{index} of {count}',
  previousPhoto: 'Previous photo',
  nextPhoto: 'Next photo',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomReset: 'Fit to screen',
  fullScreen: 'Full screen',
  leaveFullScreen: 'Leave full screen',
  photoDetails: 'Details',
  photoStrip: 'Photos',
  cameraStarting: 'Starting the camera…',
  cameraDenied: 'The app may not use the camera. Allow it in the browser settings, then try again.',
  cameraMissing: 'This device has no camera the app can use.',
  cameraFailed: 'The camera could not start.',
  cameraRetry: 'Try again',
  locationFinding: 'Finding the location…',
  locationFound: 'Location found',
  locationMissing: 'No location: the photo is kept without it.',
  photoTaken: 'Photo taken',
};

export const LabelsContext = createContext<UiLabels>(DEFAULT_LABELS);

export const useLabels = () => useContext(LabelsContext);

const counts = new Map<string, Intl.NumberFormat>();

/** Counts in the app's number locale (`labels.numberLocale`), one formatter per locale. */
export function useCount(): Intl.NumberFormat {
  const locale = useContext(LabelsContext).numberLocale;
  let format = counts.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    counts.set(locale, format);
  }
  return format;
}

/** Fills `{name}` placeholders, for example in rowsRange. */
export function fill(text: string, values: Record<string, string | number>) {
  return text.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
