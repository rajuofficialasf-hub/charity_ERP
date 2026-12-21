// The UI component contract: the props of every piece of UI that pages, features and routes may
// use, and the theme tokens. Each UI template under ./templates/<name>/ implements all of it, and
// its implementation object must satisfy UiTemplate, so a missing or changed piece fails the type
// check.
//
// A page needs a piece the set lacks? Add it here first (name and props), then implement it in the
// current template with a test, then use it. Never import the template's own library in a page.
import type { ComponentType, ReactNode } from "react";
import type { FieldValues, SubmitHandler, UseFormReturn } from "react-hook-form";

// ---------------------------------------------------------------------------------------------
// Theme tokens: the only theme surface the app sees. Values live in ./tokens.ts; each template
// maps them onto its own theme.

/** One colour from lightest to darkest, plus the text colour that reads on `main`. */
export type ColorScale = {
  lighter: string;
  light: string;
  main: string;
  dark: string;
  darker: string;
  contrastText: string;
};

export type NeutralScale = Record<"50" | "100" | "200" | "300" | "400" | "500" | "600" | "700" | "800" | "900", string>;

export type ThemeTokens = {
  colors: {
    primary: ColorScale;
    secondary: ColorScale;
    info: ColorScale;
    success: ColorScale;
    warning: ColorScale;
    error: ColorScale;
    neutral: NeutralScale;
  };
  /** Pixels per spacing step. Stack's `gap` and every template spacing use multiples of it. */
  spacing: number;
  /** Corner radius in pixels. */
  radius: { small: number; medium: number; large: number };
  typography: {
    /** Body text. The template loads the font file. */
    fontFamily: string;
    /** Headings. */
    headingFontFamily: string;
    /** Body font size in pixels. */
    fontSize: number;
  };
};

// ---------------------------------------------------------------------------------------------
// Shared value types

/** Icons by meaning. Each template maps a name to its own icon set. */
export type IconName =
  | "home"
  | "dashboard"
  | "user"
  | "users"
  | "settings"
  | "file"
  | "folder"
  | "upload"
  | "download"
  | "add"
  | "edit"
  | "delete"
  | "search"
  | "sign-out"
  | "close"
  | "info"
  | "success"
  | "warning"
  | "error";

/** Status colours for alerts and toasts. */
export type Tone = "info" | "success" | "warning" | "error";

/** Multiples of tokens.spacing. */
export type SpaceStep = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8;

// ---------------------------------------------------------------------------------------------
// Root, shell and page

/** Wraps the whole app: theme, CSS baseline, toasts, anything the template needs at the root. */
export type UiProviderProps = { children: ReactNode };

/** One link in the app navigation. `to` is an app path such as "/users". */
export type NavItem = { label: string; to: string; icon?: IconName; children?: NavItem[] };

/** A titled group of navigation links. */
export type NavGroup = { title?: string; items: NavItem[] };

/** The app frame around every in-app page: header, navigation, main area. */
export type AppShellProps = {
  children: ReactNode;
  navigation: NavGroup[];
  /** Right side of the header, for example the signed-in user's menu. */
  headerActions?: ReactNode;
};

/** One page's main content, with its heading and the document title. */
export type PageProps = {
  title: string;
  description?: string;
  /** Buttons next to the heading, for example "Add user". */
  actions?: ReactNode;
  children?: ReactNode;
};

/** The frame of the sign-in page. The form inside comes from the login pack. */
export type SignInLayoutProps = { title: string; description?: string; children: ReactNode };

/** A full-page error: not found, not allowed, a crashed route. `action` is usually a LinkButton home. */
export type ErrorScreenProps = { title: string; message: string; action?: ReactNode; kind?: "not-found" | "forbidden" | "error" };

// ---------------------------------------------------------------------------------------------
// Layout and text

/** Lays children out in a row or column with even gaps. */
export type StackProps = {
  children: ReactNode;
  direction?: "row" | "column";
  gap?: SpaceStep;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "between";
  wrap?: boolean;
};

export type HeadingProps = { children: ReactNode; level?: 2 | 3 | 4 };

export type TextProps = { children: ReactNode; tone?: "default" | "muted" | "error"; size?: "body" | "small" };

/** Decorative unless `label` is given, which makes it an image with that name. */
export type IconProps = { name: IconName; label?: string; size?: number };

// ---------------------------------------------------------------------------------------------
// Actions

type ButtonLook = { variant?: "primary" | "secondary" | "text" | "danger"; startIcon?: IconName; fullWidth?: boolean };

export type ButtonProps = ButtonLook & {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  /** Shows progress and blocks clicks while an action runs. */
  loading?: boolean;
};

/** A link to a route inside the app, styled as a button. `to` is an app path such as "/". */
/** A link to an app path that looks like a button; its icons come from the extended set, as the button's do. */
export type LinkButtonProps = Omit<ButtonLook, "startIcon" | "variant"> & { to: string; children: ReactNode; variant?: ButtonVariant; startIcon?: ExtendedIconName; endIcon?: ExtendedIconName };

/** The submit button of a form, in any look of a button. */
export type FormSubmitButtonExtendedProps = Omit<ButtonExtendedProps, "type" | "onClick" | "loading">;

/**
 * A button's look. "field" is the green main action of a volunteer's field screen, 52 px tall:
 * one per screen or per row of the day's work.
 */
export type ButtonVariant = NonNullable<ButtonLook["variant"]> | "field";

// ---------------------------------------------------------------------------------------------
// Fields and forms

type FieldBase = {
  label: string;
  name?: string;
  /** The error message under the field. Present means invalid. */
  error?: string;
  /** Help text under the field when there is no error. */
  hint?: string;
  required?: boolean;
  disabled?: boolean;
};

export type TextFieldProps = FieldBase & {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  type?: "text" | "email" | "password" | "search" | "tel" | "url" | "number";
  autoComplete?: string;
  placeholder?: string;
  /** Several lines of text. */
  rows?: number;
};

export type SelectOption = { value: string; label: string };

export type SelectFieldProps = FieldBase & {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  options: readonly SelectOption[];
};

/**
 * A react-hook-form form. Build `form` with useForm and zodResolver(<its zod schema in src/api/schemas.ts>), so
 * the browser shows the same messages the API would send. `error` is a form-level
 * message, for example from a failed mutation.
 */
export type FormProps<T extends FieldValues> = {
  form: UseFormReturn<T>;
  onSubmit: SubmitHandler<T>;
  children: ReactNode;
  error?: string;
  /** Accessible name of the form. */
  label: string;
};

/** A text field bound to the enclosing Form by `name`. Shows that field's schema error under it. */
export type FormTextFieldProps = Omit<TextFieldProps, "value" | "onChange" | "onBlur" | "error" | "name"> & { name: string };

/** A select field bound to the enclosing Form by `name`. */
export type FormSelectFieldProps = Omit<SelectFieldProps, "value" | "onChange" | "onBlur" | "error" | "name"> & { name: string };

/** The enclosing Form's submit button: disabled and busy while the submit runs. */
export type FormSubmitButtonProps = Omit<ButtonProps, "type" | "onClick" | "loading">;

// ---------------------------------------------------------------------------------------------
// Overlays and feedback

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Buttons at the bottom, for example Cancel and Save. */
  actions?: ReactNode;
  size?: "small" | "medium" | "large";
};

export type AlertProps = {
  tone: Tone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  /** Shows a close button (named by labels.dismiss) for a note the person may put away. */
  onDismiss?: () => void;
};

export type ToastOptions = { tone?: Tone };

/** Shows short messages that disappear on their own. Use it in TanStack Query `onError`/`onSuccess`. */
export type ToastApi = {
  show: (message: string, options?: ToastOptions) => void;
  success: (message: string) => void;
  error: (message: string) => void;
};

export type LoadingStateProps = { label?: string };

export type EmptyStateProps = { title: string; description?: string; action?: ReactNode; icon?: IconName };

// ---------------------------------------------------------------------------------------------
// Data

export type DataTableColumn<Row> = {
  id: string;
  header: string;
  cell: (row: Row) => ReactNode;
  align?: "left" | "center" | "right";
};

export type DataTableProps<Row> = {
  /** Accessible name of the table. */
  label: string;
  rows: readonly Row[];
  columns: readonly DataTableColumn<Row>[];
  /** A stable id from the data. */
  getRowId: (row: Row) => string;
  /** True while the rows load, for example a query's isPending. */
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
};

// ---------------------------------------------------------------------------------------------
// The whole set. A template's index.ts builds an object that `satisfies UiTemplate`.

export type UiTemplate = {
  UiProvider: ComponentType<UiProviderProps>;
  AppShell: ComponentType<AppShellProps>;
  Page: ComponentType<PageProps>;
  SignInLayout: ComponentType<SignInLayoutProps>;
  ErrorScreen: ComponentType<ErrorScreenProps>;
  Stack: ComponentType<StackProps>;
  Heading: ComponentType<HeadingProps>;
  Text: ComponentType<TextProps>;
  Icon: ComponentType<IconProps>;
  Button: ComponentType<ButtonProps>;
  LinkButton: ComponentType<LinkButtonProps>;
  TextField: ComponentType<TextFieldProps>;
  SelectField: ComponentType<SelectFieldProps>;
  Form: <T extends FieldValues>(props: FormProps<T>) => ReactNode;
  FormTextField: ComponentType<FormTextFieldProps>;
  FormSelectField: ComponentType<FormSelectFieldProps>;
  FormSubmitButton: ComponentType<FormSubmitButtonProps>;
  Dialog: ComponentType<DialogProps>;
  Alert: ComponentType<AlertProps>;
  useToast: () => ToastApi;
  LoadingState: ComponentType<LoadingStateProps>;
  EmptyState: ComponentType<EmptyStateProps>;
  DataTable: <Row>(props: DataTableProps<Row>) => ReactNode;
};

// =============================================================================================
// The extended set (UiTemplateExtended): the core set plus the pieces org apps need for admin
// dashboards and public pages. Templates that implement it (asf, bare) satisfy
// UiTemplateExtended; a template on the core set only (minimal) still satisfies UiTemplate. A page
// that uses an extended piece fails the type check on a core-only template, which is the signal to
// switch templates or add the piece there.
//
// Every prop is plain data or ReactNode, like the core set: no template types, no `sx`.

/** Every core icon plus the icons admin and public pages use. */
export type ExtendedIconName =
  | IconName
  | "calendar"
  | "clock"
  | "check-in"
  | "check-out"
  | "briefcase"
  | "building"
  | "education"
  | "card"
  | "document"
  | "id-card"
  | "phone"
  | "mail"
  | "map-pin"
  | "family"
  | "child"
  | "money"
  | "chart"
  | "filter"
  | "bell"
  | "chevron-down"
  | "chevron-left"
  | "chevron-right"
  | "arrow-left"
  | "arrow-right"
  | "menu"
  | "sun"
  | "moon"
  | "eye"
  | "heart"
  | "hand-heart"
  | "play"
  | "more"
  | "external"
  | "refresh"
  | "star"
  | "gift"
  | "globe"
  | "leave"
  | "shield"
  | "check"
  | "hourglass"
  | "notebook"
  | "gallery"
  | "project"
  | "user-block"
  | "user-check"
  | "user-minus"
  | "user-add"
  | "key"
  | "clipboard"
  | "clipboard-check"
  | "block"
  | "devices"
  | "smartphone"
  | "laptop"
  | "history"
  | "video"
  | "undo"
  | "redo"
  | "checklist"
  | "checkbox"
  | "hash"
  | "file-edit"
  | "file-download"
  | "edit-line"
  | "arrow-up"
  | "arrow-down"
  | "transfer"
  | "send"
  | "message"
  | "lock"
  | "unlock"
  | "link"
  | "merge"
  | "branch"
  | "compare"
  | "copy"
  | "calculator"
  | "scale"
  | "zoom-in"
  | "zoom-out"
  | "maximize"
  | "collapse"
  | "sparkles"
  | "save"
  | "template"
  | "layers"
  | "cloud-upload"
  | "offline"
  | "rejected"
  | "camera"
  | "schedule"
  | "verified"
  | "text"
  | "text-input"
  | "table"
  | "list"
  | "list-add"
  | "server"
  | "storage"
  | "rocket"
  | "phone-call"
  | "pause"
  | "attachment"
  | "package"
  | "organogram"
  | "library"
  | "book"
  | "language"
  | "gallery-add"
  | "handshake"
  | "hand"
  | "folder-edit"
  | "folder-open"
  | "water"
  | "radio"
  | "activity"
  | "eye-off"
  | "minus"
  | "sort"
  | "drag"
  | "dot"
  | "more-vertical";

/** Colour names a piece can take: the token scales plus a quiet neutral. */
export type ColorTone = "neutral" | "primary" | "secondary" | Tone;

export type ExtendedIconProps = Omit<IconProps, "name"> & { name: ExtendedIconName };

// ---------------------------------------------------------------------------------------------
// Root

/**
 * The words the template itself shows (buttons, landmarks, pagination). English by default; a
 * Bengali app passes its own. `{page}`, `{pages}`, `{from}`, `{to}` and `{total}` are filled in.
 */
export type UiLabels = {
  mainNavigation: string;
  accountLinks: string;
  socialLinks: string;
  openNavigation: string;
  closeNavigation: string;
  collapseNavigation: string;
  expandNavigation: string;
  search: string;
  searchPlaceholder: string;
  searchEmpty: string;
  breadcrumb: string;
  back: string;
  close: string;
  dismiss: string;
  loading: string;
  rowsPerPage: string;
  /** For example "1–10 of 42". */
  rowsRange: string;
  previous: string;
  next: string;
  colorMode: string;
  lightMode: string;
  darkMode: string;
  signOut: string;
  filters: string;
  /** For example "2 active", beside the filters button. */
  filtersActive: string;
  clearFilters: string;
  applyFilters: string;
  /** For example "Remove District: Dhaka". */
  removeFilter: string;
  clearAll: string;
  selectAll: string;
  /** For example "Select Amina Khatun". */
  selectRow: string;
  /** For example "3 selected". */
  selectedCount: string;
  /** The bulk bar's line while no row is ticked, so the bar keeps its place. */
  selectHint: string;
  /** The header of the row actions column. */
  rowActions: string;
  loadMore: string;
  /** The name of the page numbers' navigation. */
  pages: string;
  /** For example "Page 3". */
  page: string;
  /** The text box an "other" choice opens. */
  otherSpecify: string;
  /** An empty select's text. */
  selectPlaceholder: string;
  noResults: string;
  /** The button that opens a combobox's list. */
  showOptions: string;
  /** The button that empties a combobox. */
  clear: string;
  openCalendar: string;
  previousMonth: string;
  nextMonth: string;
  datePartDay: string;
  datePartMonth: string;
  datePartYear: string;
  datePartEmpty: string;
  /** The twelve month names from January, separated by commas. */
  monthNames: string;
  /** The seven short day names from Sunday, separated by commas, for a calendar's head. */
  weekdayNames: string;
  /** The calendar's button while it shows the days. */
  switchToYearView: string;
  /** The calendar's button while it shows the years. */
  switchToDayView: string;
  /** The empty state of a table whose page names none of its own. */
  tableEmpty: string;
  /** The Intl locale counts are written in (its grouping; the digits stay English). */
  numberLocale: string;
  locked: string;
  requestCorrection: string;
  changed: string;
  /** For example "Previous value: 01711000000". */
  previousValue: string;
  officialOnly: string;
  showPassword: string;
  hidePassword: string;
  /** The heading of the error summary at the top of a form. */
  errorSummaryTitle: string;
  cancel: string;
  /** The reason box of a confirm dialog. */
  reason: string;
  takePhoto: string;
  chooseFile: string;
  chooseFromGallery: string;
  dropHere: string;
  /** For example "Remove photo.jpg". */
  removeFile: string;
  retryUpload: string;
  /** For example "2 of 5 files". */
  fileCount: string;
  /** For example "photo.jpg is larger than 5 MB". */
  fileTooLarge: string;
  /** For example "report.exe: this file type is not accepted". */
  fileWrongType: string;
  /** For example "photo.jpg: no more than 5 files can be added". */
  fileLimit: string;
  uploadSelected: string;
  uploadCompressing: string;
  uploadQueued: string;
  uploadUploading: string;
  uploadQuarantined: string;
  uploadReady: string;
  uploadFailed: string;
  uploadRejected: string;
  /** Read after a step that still needs something. */
  stepMissing: string;
  stepDone: string;
  stepCurrent: string;
  stepUpcoming: string;
  stepSkipped: string;
  stepRejected: string;
  /** For example "1,240 of 2,000 (62%)". */
  progressText: string;
  /** For example "Copy NID". */
  copy: string;
  copied: string;
  copyFailed: string;
  /** The name of a profile's action panel. */
  actions: string;
  offline: string;
  backOnline: string;
  syncing: string;
  syncFailed: string;
  /** For example "3 waiting to sync". */
  pendingSync: string;
  openOutbox: string;
  /** The name of the offline banner's landmark. */
  connectionStatus: string;
  moreActions: string;
  showDetails: string;
  hideDetails: string;
  /** A link with a count, for example "Registrations, 3 pending". */
  countName: string;
  /** A phone's trail, for example "Back to Staff". */
  backTo: string;
  /** The flip card's button that turns it to its back, for example "Details". */
  flipDetails: string;
  /** That button's name for a screen reader, with the card's title, for example "{title}: show details". */
  flipDetailsOf: string;
  /** The button on the back that turns it to its front, for example "Back". */
  flipBack: string;
  /** That button's name for a screen reader, for example "Back to the front". */
  flipBackOf: string;
  /** The photo viewer's name, for example "Photo". */
  photoViewer: string;
  /** Which photo of how many, for example "{index} of {count}". */
  photoPosition: string;
  previousPhoto: string;
  nextPhoto: string;
  zoomIn: string;
  zoomOut: string;
  /** Back to the whole photo, for example "Fit to screen". */
  zoomReset: string;
  fullScreen: string;
  leaveFullScreen: string;
  /** The button and the panel of the photo's details, for example "Details". */
  photoDetails: string;
  /** The strip of the record's photos, for example "Photos". */
  photoStrip: string;
  /** The in-app camera while it starts, for example "Starting the camera…". */
  cameraStarting: string;
  /** The camera refused by the person or the browser, with the way out. */
  cameraDenied: string;
  /** No camera on the device, or none the browser offers. */
  cameraMissing: string;
  /** The camera failed to start for another reason, for example another app holds it. */
  cameraFailed: string;
  /** The button that asks for the camera again, for example "Try again". */
  cameraRetry: string;
  locationFinding: string;
  locationFound: string;
  /** No position for the photo, and that it is kept without one. */
  locationMissing: string;
  /** Said to a screen reader after each photo, for example "Photo taken". */
  photoTaken: string;
  /** A shutter press that gave no picture, with the way out. */
  photoFailed: string;
};

export type UiProviderExtendedProps = UiProviderProps & { labels?: Partial<UiLabels> };

// ---------------------------------------------------------------------------------------------
// Shell and page extras

/** One step in a breadcrumb trail. The last step is the current page and has no `to`. */
export type Crumb = { label: string; to?: string };

/** The trail to a page; the last step is the page itself and is not a link. */
export type BreadcrumbsProps = { items: readonly Crumb[] };

/** A parent with `children` opens and closes its group, so its own `to` is optional. */
export type ExtendedNavItem = Omit<NavItem, "icon" | "children" | "to"> & {
  to?: string;
  icon?: ExtendedIconName;
  children?: ExtendedNavItem[];
  /** What waits there, beside the label (99+ above 99) and in the link's name. */
  count?: number;
  /** Marks the link current by the app's own rule, for example on the pages under it. */
  current?: boolean;
};

export type ExtendedNavGroup = { title?: string; items: ExtendedNavItem[] };

export type AppShellExtendedProps = Omit<AppShellProps, "navigation"> & {
  navigation: ExtendedNavGroup[];
  /** The product name in the navigation, with an optional tagline and logo (a URL under public/). */
  brand?: { name: string; tagline?: string; logoSrc?: string };
  /** A ⌘K / Ctrl+K search over the navigation links. On by default. */
  search?: boolean;
  /** The header's left side: the page's trail, or the brand where no sidebar carries it. */
  headerStart?: ReactNode;
  /** Under the header, above the page: the offline banner, the update notice. */
  banner?: ReactNode;
  /** Under the sidebar's links: a help card, the signed-in person. */
  sidebarFooter?: ReactNode;
  /**
   * The phone's tabs and the tablet's rail in place of the drawer: the tabs below the sm
   * breakpoint, the rail up to lg, and the rail on every width when `navigation` is empty.
   */
  compactNav?: CompactNavProps;
};

export type CompactNavItem = {
  key: string;
  label: string;
  to: string;
  icon: ExtendedIconName;
  current?: boolean;
  count?: number;
};

/** The few main destinations as tabs or a rail, and "more" for the rest. */
export type CompactNavProps = {
  /** The accessible name of the navigation. */
  label: string;
  items: readonly CompactNavItem[];
  more?: { label: string; current?: boolean; onClick: () => void };
};

/** The tabs at a phone's bottom, or the same destinations as a rail at a tablet's side. */
export type BottomNavProps = CompactNavProps & { variant: "tabs" | "rail" };

export type PageExtendedProps = PageProps & {
  breadcrumbs?: readonly Crumb[];
  /** A "Back" link above the heading, for sub-pages such as a form. */
  back?: { label: string; to: string };
  /** A short area label above the title, for example "Work centre". */
  eyebrow?: string;
  /** False when the app sets the document title itself, in its own words and language. */
  documentTitle?: boolean;
  /** The page draws its own head with the heading in it (a `FieldHeader`): no heading block here. */
  ownHeader?: boolean;
};

// ---------------------------------------------------------------------------------------------
// Containers and display

/** A titled surface that groups related content. Never nest one inside another. */
export type CardProps = {
  title?: string;
  icon?: ExtendedIconName;
  /** Right of the title, for example a "View all" LinkButton. */
  action?: ReactNode;
  children: ReactNode;
  /** "none" lets a table or list run edge to edge. */
  padding?: "normal" | "none";
  /** The title's heading level: 2 by default, 3 for a card inside a titled Section. */
  headingLevel?: 2 | 3;
};

/** Columns per screen width. `base` is phones; wider sizes inherit the last one set. */
export type ResponsiveColumns = { base?: number; sm?: number; md?: number; lg?: number };

export type GridProps = { children: ReactNode; columns: ResponsiveColumns; gap?: SpaceStep };

export type DescriptionItem = { label: string; value: ReactNode };

/** Label and value pairs. "rows" puts the value at the right; "grid" puts it under its label. */
export type DescriptionListProps = {
  items: readonly DescriptionItem[];
  layout?: "rows" | "grid";
  /** Columns for the grid layout on wide screens. */
  columns?: 2 | 3 | 4;
  /** Shown for an empty value (null, undefined or ""). Defaults to an em dash. */
  emptyValue?: string;
};

/** A short status word, for example "Approved". */
export type ChipProps = { children: ReactNode; tone?: ColorTone; variant?: "soft" | "outline" | "solid"; size?: "small" | "medium" };

/** `decorative` hides it from screen readers when the name is already written next to it. */
export type AvatarProps = { name: string; src?: string; size?: "small" | "medium" | "large" | "xlarge"; decorative?: boolean };

/** One figure with its label, for example "Present days 18". */
export type StatCardProps = {
  label: string;
  value: ReactNode;
  icon?: ExtendedIconName;
  tone?: ColorTone;
  /** "tinted" fills the card with the tone's light shade and outlines it. */
  variant?: "plain" | "tinted";
  /** The whole card is a link to this app path, for example the list the figure counts. */
  to?: string;
};

/** A figure with a ring that shows how much of a whole it is. `percent` is 0–100, clamped and rounded. */
export type ProgressStatProps = { label: string; value: ReactNode; percent: number; tone?: ColorTone };

/** The coloured welcome band at the top of a dashboard: who, and today's key figures. */
export type SummaryBannerProps = {
  title: string;
  /** The band's accessible name where the title is a greeting; the title otherwise. */
  label?: string;
  subtitle?: string;
  /** The one action of the band, a link to an app path: where the person starts. */
  action?: { label: string; to: string };
  avatar?: { name: string; src?: string };
  items: readonly { label: string; value: ReactNode; icon?: ExtendedIconName; tone?: ColorTone }[];
};

/**
 * The green head of a volunteer's field screen: the way back, the heading of the page, how far the
 * day's work is as a ring, and a few figures. It stands in place of the page's heading block
 * (`Page` with `ownHeader`).
 */
export type FieldHeaderProps = {
  title: string;
  /** 1 by default: the heading of the page. */
  headingLevel?: 1 | 2;
  back?: { label: string; to: string };
  /** One line under the title: the project, what is left. */
  subtitle?: string;
  /** The ring: its label says the progress in words, the ring shows "value/max" (English digits). */
  progress?: { label: string; value: number; max: number };
  facts?: readonly { label: string; value: ReactNode }[];
};

export type TabItem = {
  value: string;
  label: string;
  icon?: ExtendedIconName;
  content: ReactNode;
  /** How many the tab holds, as the page words it (English digits), after its label. */
  count?: string;
};

/**
 * Tabs with their panels. Pass `value` and `onChange` to control them, for example from the URL.
 * A `value` that matches no item selects the first tab.
 */
export type TabsProps = {
  /** Accessible name of the tab list. */
  label: string;
  items: readonly TabItem[];
  value?: string;
  onChange?: (value: string) => void;
  /** "underline" for sections of one record; "segmented" for views of one list. */
  variant?: "underline" | "segmented";
};

// ---------------------------------------------------------------------------------------------
// Dates and times. Values are ISO strings: "2026-10-25", "09:30", "2026-10"; "" when empty.

type PickerBase = FieldBase & { value: string; onChange: (value: string) => void; onBlur?: () => void };

export type DateFieldProps = PickerBase & { min?: string; max?: string };
export type TimeFieldProps = PickerBase;
export type MonthFieldProps = PickerBase & { min?: string; max?: string };

export type FormDateFieldProps = Omit<DateFieldProps, "value" | "onChange" | "onBlur" | "error" | "name"> & { name: string };
export type FormTimeFieldProps = Omit<TimeFieldProps, "value" | "onChange" | "onBlur" | "error" | "name"> & { name: string };

// ---------------------------------------------------------------------------------------------
// Data

/** Page numbers start at 1. */
export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  /** Numbered page buttons beside the range, for lists people page through; it has no page-size choice. */
  showPageNumbers?: boolean;
};

/** Previous and next for a list read by cursor, where the total may only be known as "10000+". */
export type CursorPagination = {
  /** The count line in the caller's words, for example "1–10 of 10000+". */
  summary?: string;
  hasPrevious?: boolean;
  hasNext?: boolean;
  onPrevious?: () => void;
  onNext?: () => void;
  /** Phones show "load more" instead of previous and next when this is given. */
  onLoadMore?: () => void;
  /**
   * Page numbers beside previous and next, for a list whose first rows are counted and whose later
   * rows go by cursor: the current page, how many are numbered, and how to open one.
   */
  page?: number;
  pageCount?: number;
  onPage?: (page: number) => void;
};

export type DataTableSort = { columnId: string; direction: "asc" | "desc" };

export type DataTableExtendedColumn<Row> = DataTableColumn<Row> & {
  /** 1 always shown, 2 from the sm breakpoint, 3 from lg. */
  priority?: 1 | 2 | 3;
  /** Right-aligned with tabular digits. */
  numeric?: boolean;
  sortable?: boolean;
  /** The column that names the row for screen readers, usually the name. */
  isRowHeader?: boolean;
};

export type DataTableExtendedProps<Row> = Omit<DataTableProps<Row>, "columns"> & {
  columns: readonly DataTableExtendedColumn<Row>[];
  /** Shown above the table; the table then sits in its own card. `label` still names the table. */
  title?: string;
  description?: string;
  /** Right of the title, for example an "Export" button. */
  actions?: ReactNode;
  /** Above the header row, usually a FilterBar. */
  toolbar?: ReactNode;
  pagination?: Pagination;
  cursorPagination?: CursorPagination;
  /** A row's name for its checkbox and its card's open button. */
  rowLabel?: (row: Row) => string;
  /** Below the md breakpoint the rows show as these cards instead of the table. */
  cardRenderer?: (row: Row) => ReactNode;
  selectionMode?: "none" | "single" | "multiple";
  /**
   * The selected rows' ids when the caller keeps them; otherwise the table keeps its own. Rows chosen
   * on other pages stay chosen and are counted; "select all" adds or removes the rows shown.
   */
  selectedIds?: ReadonlySet<string>;
  onSelectionChange?: (ids: Set<string>) => void;
  /** Beside the count of selected rows while any is selected, for example "Approve". */
  bulkActions?: ReactNode;
  sort?: DataTableSort;
  onSortChange?: (sort: DataTableSort) => void;
  /** Opens a row: a click on it, or Enter while it has focus. */
  onRowOpen?: (row: Row) => void;
  /** Buttons or a menu at the row's end, under the header labels.rowActions. */
  rowActions?: (row: Row) => ReactNode;
  dense?: boolean;
  /** Shown instead of the rows, for example an error with a retry. */
  error?: ReactNode;
  /** In the empty state, for example "Add the first project". */
  emptyAction?: ReactNode;
};

export type FilterChip = { id: string; label: string; count?: number };

export type ActiveFilter = {
  id: string;
  /** What is filtered, in words, for example "District: Dhaka". */
  label: string;
  onRemove: () => void;
};

/**
 * Filter fields in one responsive row above a list: a `group` named by `label` (default:
 * labels.filters). On phones the fields sit behind a filters button, in a panel.
 */
export type FilterBarProps = {
  children?: ReactNode;
  label?: string;
  /** A search box first in the bar, called 300 ms after typing stops, with '' under 2 characters. */
  onSearch?: (term: string) => void;
  /** The search the list starts with, for example from the address. */
  initialSearch?: string;
  searchPlaceholder?: string;
  /** One-tap status choices under the bar; the one with `activeChip`'s id is pressed. */
  chips?: readonly FilterChip[];
  activeChip?: string;
  onChipChange?: (id: string) => void;
  /** The filters in force as removable chips, with "clear all" after them. */
  activeFilters?: readonly ActiveFilter[];
  onClearFilters?: () => void;
  /** The fields stay behind the filters button on wide screens too, opening in place. */
  collapsible?: boolean;
};

// ---------------------------------------------------------------------------------------------
// Overlays

/** A panel that slides in from the side, for details or a short task beside the page. */
export type DrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  /** On a phone every drawer is a bottom sheet. */
  side?: "left" | "right" | "bottom";
};

// ---------------------------------------------------------------------------------------------
// Choices

/** A choice of a select, combobox, radio or checkbox group. */
export type ChoiceOption = SelectOption & { disabled?: boolean };

/**
 * The choice that means "other" opens a text box inside the same field, labelled
 * labels.otherSpecify unless `label` is given.
 */
export type OtherChoice = { value: string; text: string; onTextChange: (text: string) => void; label?: string };

/** One checkbox: a visible `label`, or `ariaLabel` when the label is elsewhere (a table row). */
export type CheckboxProps = {
  label?: string;
  ariaLabel?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  indeterminate?: boolean;
  disabled?: boolean;
  hint?: string;
  name?: string;
};

export type CheckboxGroupProps = FieldBase & {
  options: readonly ChoiceOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  /** Two columns from the sm breakpoint. */
  columns?: 1 | 2;
  other?: OtherChoice;
};

export type RadioGroupProps = FieldBase & {
  options: readonly ChoiceOption[];
  value: string | null;
  onChange: (value: string) => void;
  orientation?: "vertical" | "horizontal";
  other?: OtherChoice;
};

/** An on/off setting that applies at once, unlike a checkbox in a form that is saved later. */
export type SwitchProps = {
  label?: string;
  ariaLabel?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  hint?: string;
};

/** A select with the app's extras; `searchable` turns it into a combobox, on by default above 10 options. */
export type SelectFieldExtendedProps = Omit<SelectFieldProps, "options"> & {
  options: readonly ChoiceOption[];
  placeholder?: string;
  /** A list to type into (above 10 options by default); on a phone the list is never typed into. */
  searchable?: boolean;
  other?: OtherChoice;
  /**
   * On a phone, opens its list by itself once it turns ready with nothing chosen, such as the next
   * level of an address after the one above it is picked.
   */
  autoOpen?: boolean;
};

/** Type to narrow a long list; `freeText` keeps text that is not one of the options. */
export type ComboboxProps = FieldBase & {
  options: readonly ChoiceOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  onBlur?: () => void;
  placeholder?: string;
  /** Called with the typed text, for a server search or free text. */
  onInputChange?: (text: string) => void;
  /** The chosen value's label while it is not among the options, such as a saved record before a search. */
  valueLabel?: string;
  /** The options come from a server search on the typed text and are not filtered again here. */
  serverSearch?: boolean;
  /** True while the server search runs. */
  loading?: boolean;
  /** Called when the list opens, so a server search can offer its first options before any text. */
  onOpen?: () => void;
  /** Text that is not one of the options is kept; `onChange` then receives the text itself. */
  freeText?: boolean;
};

// ---------------------------------------------------------------------------------------------
// Text fields and form parts

/** The states a field of an ERP record can be in, beside its value. */
export type FieldStates = {
  /** Names the control, so an error summary can link to it. */
  id?: string;
  /** Read-only with a lock: the value stays readable and copyable, and changes only by a correction. */
  locked?: boolean;
  /** Shows the "request correction" link of a locked field. */
  onRequestCorrection?: () => void;
  readOnly?: boolean;
  /** Marks a changed field with the value it had before. */
  previousValue?: string;
  /** Marks a field only officials see. */
  officialOnly?: boolean;
};

/**
 * A text field with the app's kinds: `nid` (an identity number on the numeric keypad), `integer`,
 * `decimal` and `money` (Bengali digits typed become English digits, other characters are dropped,
 * money has the taka sign), `tel` (a mobile number, English digits, no autofill unless asked) and
 * `password` (with a show and hide button).
 */
export type TextFieldExtendedProps = Omit<TextFieldProps, "type"> &
  FieldStates & {
    type?: TextFieldProps["type"] | "nid" | "integer" | "decimal" | "money";
    maxLength?: number;
    inputMode?: "text" | "numeric" | "decimal" | "email" | "tel";
    /** The language of the value when it is in the other language. */
    lang?: string;
    /** A small action or state inside the field at its end, for example "Verify" or a verified mark. */
    endAction?: ReactNode;
  };

/**
 * A text field of the extended set bound to the enclosing Form by `name`. `normalize` turns what
 * is typed into the value the form keeps, for example only the digits of a code.
 */
export type FormTextFieldExtendedProps = Omit<TextFieldExtendedProps, "value" | "onChange" | "onBlur" | "error" | "name"> & {
  name: string;
  normalize?: (value: string) => string;
};

/** A select field of the extended set (placeholder, an "other" choice) bound to the enclosing Form by `name`. */
export type FormSelectFieldExtendedProps = Omit<SelectFieldExtendedProps, "value" | "onChange" | "onBlur" | "error" | "name"> & { name: string };

export type ErrorSummaryItem = { fieldId: string; message: string };

/** The errors of a submitted form, each a link to its field; it takes focus when they appear. */
export type ErrorSummaryProps = {
  errors: readonly ErrorSummaryItem[];
  title?: string;
  /**
   * It takes focus when errors appear, and again when this changes, for example the form's submit
   * count; never while the person corrects a field.
   */
  focusKey?: string | number;
};

/** A part of a long form: a fieldset named by its title. */
export type FormSectionProps = { title: string; description?: string; children: ReactNode };

/**
 * The actions of a form or of a day's list, the main one first. Under 600 px the bar stays at the
 * bottom of the screen, above the phone's tabs, and its buttons share the width, so the main action
 * is under the thumb however long the form is. On a wider screen it sits where it is written. It
 * belongs at the end of a page's one form, not inside a card.
 */
export type FormBarProps = {
  /** The buttons. */
  children: ReactNode;
  /** The accessible name of the group, for example "Form actions". */
  label: string;
  /** What stops the form now, said as an alert above the buttons. */
  message?: string | undefined;
  /** A quiet line beside the buttons: how much is chosen, changed or left. */
  note?: ReactNode;
  /** `phone` (the default) sticks under 600 px only; `always` at every width. */
  stick?: "phone" | "always";
};

// ---------------------------------------------------------------------------------------------
// Overlays of the app

export type DialogExtendedProps = DialogProps & {
  /** False while saving: Escape, a click outside and the close button no longer close it. */
  dismissible?: boolean;
  /** Fills the screen on a phone, for a long form. */
  fullScreenOnPhone?: boolean;
};

/**
 * Asks before an action that matters. The title names the record and what happens; the confirm
 * button is a verb ("Reject application"), never "OK".
 */
export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message?: ReactNode;
  tone?: "default" | "danger";
  confirmLabel: string;
  /** What will follow, listed before confirming. */
  consequences?: readonly string[];
  /** A reason must be written before confirming (reject, waitlist, blocklist, unlock). */
  reasonRequired?: boolean;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  /** The action runs: the confirm button is busy and the dialog stays open. */
  pending?: boolean;
};

/** A choice of a menu: a link to an app path, or an action. */
export type MenuItemSpec = {
  id: string;
  label: string;
  icon?: ExtendedIconName;
  to?: string;
  onSelect?: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
};

/** A button that opens a list of choices, for a row's actions or a profile's. */
export type MenuProps = {
  /** The accessible name of the button and its list. */
  label: string;
  items: readonly MenuItemSpec[];
  /** What the button shows; three dots when left out. */
  children?: ReactNode;
};

// ---------------------------------------------------------------------------------------------
// Files

/** Where a file is on its way: picked, made smaller, waiting offline, sent, checked, ready, or not. */
export type UploadState = "selected" | "compressing" | "queued" | "uploading" | "quarantined" | "ready" | "failed" | "rejected";

export type UploadItem = {
  id: string;
  name: string;
  state: UploadState;
  /** A local preview of an image (an object URL). */
  previewUrl?: string;
  /** 0 to 100 while uploading. */
  progress?: number;
  /** Why it failed or was not accepted, in the person's language. */
  reason?: string;
  /** A photo's capture time and place, as the caller words it. */
  meta?: string;
  /** Files can be removed only before the form is sent. */
  removable?: boolean;
};

/** Photos and files with previews and each file's state; the caller uploads and reports back. */
export type FileUploadProps = Omit<FieldBase, "name"> & {
  /** The camera, the gallery, either, or any file, from the project's photo-source setting. */
  source?: "camera" | "gallery" | "camera_or_gallery" | "file";
  /** Accepted types, for example ["image/jpeg", "image/png"], ["image/*"] or [".pdf"]. */
  accept?: readonly string[];
  /** The largest accepted size in bytes, and its text such as "5 MB". */
  maxSize?: number;
  maxSizeText?: string;
  multiple?: boolean;
  maxFiles?: number;
  value: readonly UploadItem[];
  /** The files that passed the type and size checks. */
  onAdd: (files: File[]) => void;
  /** A file that failed a check, with the reason in words. */
  onReject?: (file: File, reason: string) => void;
  onRemove?: (id: string) => void;
  onRetry?: (id: string) => void;
};

/** A photo the in-app camera took: a JPEG, the moment the shutter was pressed, and where. */
export type CapturedPhoto = {
  file: File;
  /** ISO time of the shutter press. */
  capturedAt: string;
  /** The device's position at most two minutes before the shutter; absent when it gave none. */
  gps?: { lat: number; lng: number; accuracy?: number };
};

/**
 * A camera inside the app, over the whole screen: the live picture of the back camera, a shutter,
 * and the device's position looked up while it is open. Each press of the shutter hands one photo
 * to `onCapture` and the camera stays open; the page closes it. `camera` offers no gallery at all;
 * `camera_or_gallery` adds the gallery, also when the camera is refused or missing. A refused or
 * missing camera says so and how to go on.
 */
export type CameraCaptureProps = {
  open: boolean;
  onClose: () => void;
  /** The camera's name and title, for example "Proof photo". */
  label: string;
  /** The project's photo source. */
  source: "camera" | "camera_or_gallery";
  onCapture: (photo: CapturedPhoto) => void;
  /** The photos chosen from the gallery, offered only under `camera_or_gallery`. */
  onGallery?: (files: File[]) => void;
};

// ---------------------------------------------------------------------------------------------
// Progress and steps

/** A step's own mark, for a wizard that knows what each step still needs. */
export type StepMark = "complete" | "missing" | undefined;

/** The steps of a task in order, the current one marked; given `onSelect`, each step opens itself. */
export type StepperProps = {
  /** The accessible name of the list, for example "Registration steps". */
  label: string;
  steps: readonly string[];
  /** The current step's index, from 0. */
  current: number;
  /** Without marks the steps before the current one count as done. */
  marks?: readonly StepMark[];
  onSelect?: (index: number) => void;
};

export type TimelineStatus = "done" | "current" | "upcoming" | "skipped" | "rejected";

export type TimelineStep = {
  id: string;
  title: string;
  /** Who acted; shown only with `showActor`, which a page sets for officials. */
  actor?: string;
  /** The time as the page words it, in English digits. */
  time?: string;
  comment?: ReactNode;
  status: TimelineStatus;
};

/** What happened to a record, in order: a vertical history, or a short strip of stages; a step's time stands under its title in both. */
export type TimelineProps = {
  label: string;
  steps: readonly TimelineStep[];
  orientation?: "vertical" | "horizontal";
  showActor?: boolean;
};

/** One part of a stacked bar, for example "spent". */
export type ProgressSegment = { label: string; value: number };

/** How far a figure is towards its target; the numbers are always written beside the bar. */
export type ProgressBarProps = {
  /** The visible label and the accessible name. */
  label: string;
  value: number;
  max: number;
  showValue?: boolean;
  /** primary by default; warning or error for a budget overrun or a quota exceeded. */
  tone?: "primary" | "success" | "warning" | "error";
  size?: "small" | "medium";
  /** Up to four stacked parts with a written legend. */
  segments?: readonly ProgressSegment[];
};

/** Grey shapes in the layout of what is loading: a line of text, a list row, a card or a figure. */
export type SkeletonProps = { shape?: "text" | "row" | "card" | "stat"; count?: number };

// ---------------------------------------------------------------------------------------------
// People and profiles

/** A soft square with an icon, a person's initial or a photo; decorative beside its words. */
export type IconTileProps = {
  icon?: ExtendedIconName;
  /** Its first letter shows when there is no icon or photo. */
  name?: string;
  /** Never a sensitive photo such as an NID photo. */
  src?: string;
  tone?: ColorTone;
  size?: "small" | "medium" | "large";
};

/** The first cell of a list of people or records: a tile, the name (a link when `to` is given) and a second line. */
export type PersonCellProps = {
  name: string;
  /** The app path of the person's or the record's page. */
  to?: string;
  /** A quiet second line: an id, a type, a family size. */
  secondary?: string;
  photo?: string;
  /** The language of the name when it is in the other language. */
  lang?: string;
};

/** Copies a value and says so to screen readers, each time it is pressed. */
export type CopyButtonProps = { value: string; label: string };

/**
 * A key fact of a profile. A fact with `copy` or `prominent` stands in the banner's lower band with its
 * label above it; the others form the short line under the name, for example the gender and the date.
 */
export type ProfileFact = {
  id: string;
  /** Above the value in the band; in the line under the name written before it with `showLabel`, otherwise only read out. */
  label: string;
  /** What a copy takes. */
  value: string;
  /** Shown in place of the value, for example a number in groups; the copy keeps the value. */
  display?: string;
  icon?: ExtendedIconName;
  showLabel?: boolean;
  copy?: boolean;
  prominent?: boolean;
};

/** The dark banner at the top of a person's profile: photo or initial, name, states, key facts and actions. */
export type ProfileBannerProps = {
  name: string;
  /** 2 when the page has its own title above the banner. */
  headingLevel?: 1 | 2;
  photo?: string;
  /** The state chips beside the name. */
  status?: ReactNode;
  facts?: readonly ProfileFact[];
  /** Right of the person where both fit, under the person otherwise; a contained button is the light main one. */
  actions?: ReactNode;
  /** Set apart after the actions, drawn as an outline in the error colour (a block). */
  dangerAction?: ReactNode;
  /** The name of the action panel; labels.actions when left out. */
  actionsLabel?: string;
  /** A smaller banner, the photo beside the name at every width: the head of a panel beside a list. */
  compact?: boolean;
  /** The phone's form at every width: the person's card in a narrow column beside the page. */
  narrow?: boolean;
};

/** A section of a profile whose title opens and closes it; `action`, such as an edit button, sits beside the title. */
export type ProfileSectionProps = {
  title: string;
  icon?: ExtendedIconName;
  /** A few quiet words beside the title, read after its name: "nothing yet" on a section that starts closed. */
  note?: string;
  action?: ReactNode;
  defaultOpen?: boolean;
  headingLevel?: 2 | 3;
  children: ReactNode;
};

export type ContactItem = {
  id: string;
  icon: ExtendedIconName;
  /** What it is, for example "Mobile", read out before the value. */
  label: string;
  value: string;
  /** tel:, mailto: or a web address that the action link opens. */
  href?: string;
  /** The words of the action link, for example "Call". */
  actionLabel?: string;
  /** The link leads to another site (WhatsApp, Facebook) and opens in a new tab. */
  external?: boolean;
  copy?: boolean;
};

export type ContactListProps = { items: readonly ContactItem[] };

// ---------------------------------------------------------------------------------------------
// States, counts and lists of the app

/** Every state a record shows, each with its own colour and icon; the words come from the page. */
export type StatusKey =
  | "draft"
  | "needs_verification"
  | "submitted"
  | "under_review"
  | "reviewed"
  | "waitlisted"
  | "approved"
  | "rejected"
  | "implementation"
  | "completed"
  | "closed"
  | "deleted"
  | "sync_pending"
  | "sync_syncing"
  | "sync_synced"
  | "sync_failed"
  | "photo_verified"
  | "photo_flagged"
  | "photo_pending"
  | "blocklisted";

/** A state as a soft chip with its icon and its words, never colour alone. */
export type StatusChipProps = { status: StatusKey; label: string; size?: "small" | "medium"; lang?: string };

export type StatFilterItem = {
  id: string;
  label: string;
  value: number;
  icon: ExtendedIconName;
  tone?: ColorTone;
  /** False for a count that is shown but does not filter the list. */
  selectable?: boolean;
};

/** Counts above a list that filter it when chosen; past `visible`, the rest sit behind a last card. */
export type StatFilterBarProps = {
  label: string;
  items: readonly StatFilterItem[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  visible?: number;
  /** The last card's label, for example "More states". */
  moreLabel: string;
  /** The last card's figure for the hidden counts, for example "4 more". */
  moreValue: (hidden: number) => string;
  loading?: boolean;
};

export type OfflineState = "offline" | "back_online" | "syncing" | "sync_failed";

/** The connection and sync state under the app bar; "back online" hides itself after 4 seconds. */
export type OfflineBannerProps = {
  state: OfflineState;
  /** Records waiting in the outbox; shown, not announced on each change. */
  pendingCount?: number;
  onOpenOutbox?: () => void;
  onHidden?: () => void;
  /** Words in place of the state's own. */
  text?: string;
  /** The landmark's name in place of labels.connectionStatus. */
  label?: string;
};

/** A part of a page that opens and closes by its title; open from outside with `open` and `onToggle`. */
export type DisclosureProps = {
  title: string;
  /** A short note beside the title: a count, "optional". */
  hint?: string;
  icon?: ExtendedIconName;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  headingLevel?: 2 | 3 | 4;
  children: ReactNode;
};

export type ChoiceTile = { id: string; title: string; description?: string; icon?: ExtendedIconName; disabled?: boolean };

export type ChoiceTileGroup = { title: string; tiles: readonly ChoiceTile[] };

/** One choice among a few larger tiles, each with a line on what it means; flat or under group titles. */
export type ChoiceTilesProps = FieldBase & {
  tiles: readonly ChoiceTile[] | readonly ChoiceTileGroup[];
  value: string | null;
  onChange: (id: string) => void;
  columns?: 1 | 2;
};

export type BulkState = { status: StatusKey; label: string };

/** One row of a day's work on a phone: choose it, act on it at once, or open its details. */
export type BulkRowProps = {
  title: string;
  /** The application number and village, as the page words them. */
  meta?: string;
  selected?: boolean;
  onSelect?: (selected: boolean) => void;
  state?: BulkState;
  photoState?: BulkState;
  syncState?: BulkState;
  quickAction?: { label: string; icon?: ExtendedIconName; onClick: () => void; disabled?: boolean };
  /** The two other outcomes met most, as buttons beside each other under the quick action. */
  sideActions?: readonly { id: string; label: string; onSelect: () => void }[];
  /** The other outcomes (absent, later, not distributed, damaged, partial), behind labels.moreActions. */
  menuActions?: readonly { id: string; label: string; onSelect: () => void }[];
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** The row's details: quantities and a note. */
  children?: ReactNode;
};

/** The list of bulk rows with "select all remaining" and the count chosen. */
export type BulkListProps = {
  label: string;
  selectAllLabel?: string;
  allSelected?: boolean;
  someSelected?: boolean;
  onSelectAll?: (selected: boolean) => void;
  selectedCount?: number;
  children: ReactNode;
};

/** An item that needs the person: why, how long it has waited, and a link or one action. */
export type AttentionCardProps = {
  tone?: Tone;
  icon: ExtendedIconName;
  title: string;
  /** How many wait, in large type before the title (English digits). */
  count?: string;
  /** The words of the action the card's link stands for, drawn as a button at its end. */
  actionLabel?: string;
  /** The first task of a list: its action is the dark button, the others are outlined. */
  lead?: boolean;
  /** The link's accessible name, where the count stands apart from the title. */
  label?: string;
  reason?: string;
  /** For example "waiting 6 days". */
  meta?: string;
  /** The whole card is a link to this app path. */
  to?: string;
  action?: ReactNode;
};

/** A button that shows only its icon; `label` is its name and its tooltip. */
export type IconButtonProps = {
  label: string;
  icon: ExtendedIconName;
  onClick?: () => void;
  /** A link to this app path instead of a button, for example the bell that opens the inbox. */
  to?: string;
  disabled?: boolean;
  tone?: "default" | "danger";
  size?: "small" | "medium";
};

/** `text` is the quiet button of row actions and links in a sentence; `small` for dense rows. */
export type ButtonExtendedProps = Omit<ButtonProps, "startIcon" | "variant"> & {
  variant?: ButtonVariant;
  size?: "small" | "medium";
  startIcon?: ExtendedIconName;
  /** After the words, for example the arrow of "Next". */
  endIcon?: ExtendedIconName;
  /** A longer name that holds the visible words, for example "Personal details: edit" for "Edit". */
  ariaLabel?: string;
};

/** A small wait inside a field or a row; its label is read out. */
export type SpinnerProps = { label: string; size?: number };

/** The signed-in user's button in the header and the panel it opens. */
export type AccountMenuProps = {
  user: { name: string; email?: string; avatarSrc?: string };
  links?: readonly { label: string; to: string; icon?: ExtendedIconName }[];
  /** Without it there is no sign-out button. */
  onSignOut?: () => void;
  signOutLabel?: string;
};

// ---------------------------------------------------------------------------------------------
// Public pages

export type LanguageSwitchProps = SegmentedControlProps;

export type FooterColumn = { title: string; links: readonly { label: string; to: string }[] };

/** The frame of a public site: a floating top bar with navigation and actions, and the footer. */
export type PublicShellProps = {
  children: ReactNode;
  brand: { name: string; logoSrc?: string };
  navigation: readonly { label: string; to: string }[];
  /** Right of the navigation, for example a LanguageSwitch and a "Donate" LinkButton. */
  actions?: ReactNode;
  footer?: {
    about?: ReactNode;
    columns?: readonly FooterColumn[];
    /** Links out of the site (http URLs). */
    social?: readonly { label: string; href: string }[];
    copyright: string;
  };
};

/** The opening band of a public page. "large" for a home page; "compact" for an inner page title. */
export type HeroProps = {
  title: string;
  description?: ReactNode;
  image?: { src: string; alt: string };
  actions?: ReactNode;
  size?: "large" | "compact";
  /** Content that overlaps the hero's lower edge, for example a quick donation form. */
  overlap?: ReactNode;
};

/** One band of a public page with a centred heading. */
export type SectionProps = {
  title?: string;
  description?: string;
  children: ReactNode;
  tone?: "default" | "muted" | "brand";
  /** Below the content, for example a "See all" LinkButton. */
  action?: ReactNode;
};

/** An image card for an activity, fund or article. `to` makes the whole card a link. */
export type MediaCardProps = {
  image: { src: string; alt: string };
  title: string;
  description?: string;
  /** A small label above the title, for example the activity's category. */
  category?: string;
  /** Under the text, for example the date. */
  meta?: string;
  action?: ReactNode;
  to?: string;
  orientation?: "vertical" | "horizontal";
  /** The title's heading level: 3 by default (cards sit under a Section's h2). */
  headingLevel?: 2 | 3 | 4;
};

/** A row of items that scrolls sideways, with previous and next buttons. */
export type CarouselProps = { label: string; children: ReactNode; itemsPerView?: ResponsiveColumns };

/** Short points side by side, each with an icon, title and text. */
export type FeatureListProps = { items: readonly { icon: ExtendedIconName; title: string; description: string }[] };

/** A large coloured link with an icon, for a few top-level choices. */
export type LinkTileProps = { to: string; label: string; icon: ExtendedIconName; tone?: ColorTone };

/** A coloured band that asks for one action, for example a newsletter sign-up. */
export type CalloutBandProps = { title: string; description?: string; children?: ReactNode };

/** The light and dark switch; until the person picks, the device's mode applies. */
export type ColorModeButtonProps = Record<string, never>;

/**
 * Two to four choices side by side, one chosen: a button per choice that says whether it is
 * pressed, in a group named by `label`. For a switch between views of the same content (the cards
 * and the list of a tab); the language switch is this control with the languages.
 */
export type SegmentedControlProps = {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
};

/** One photo of a viewer, as the page has it. */
export type ViewerPhoto = {
  id: string;
  /** The photo to show, an address the page made (a data or object address); none while loading. */
  src?: string;
  /** A small picture for the strip; the photo itself when none is given. */
  thumbSrc?: string;
  /** What the photo shows, read out for it. */
  alt: string;
  /** Said in place of the photo when it cannot be shown, for example while its scan runs. */
  message?: string;
};

/**
 * A photo seen large: the photo as big as the screen allows, zoomed by its buttons, the wheel, two
 * fingers or a double press and moved by dragging, a full screen, the record's other photos one
 * press away and in a strip, and the photo's details beside it from 1024 px and in a sheet under
 * it below. Arrows move between the photos, + and - zoom, 0 shows the whole photo again, Escape
 * closes. It deletes nothing; the page adds its own actions, such as a download.
 */
export type PhotoViewerProps = {
  open: boolean;
  onClose: () => void;
  photos: ViewerPhoto[];
  /** The photo shown, an index into `photos`. */
  index: number;
  onIndexChange: (index: number) => void;
  /** Over the photo, for example the record or the question it answers. */
  title?: string;
  /** The details of the photo shown. */
  details?: ReactNode;
  /** The page's actions for the photo shown, in the toolbar. */
  actions?: ReactNode;
};

/**
 * A card with a front and a back of one size, for example a program with its figures in front and
 * its people behind. On a computer it turns over while the pointer rests on it; on a touch screen,
 * and from the keyboard everywhere, "Details" turns it and "Back" turns it back. The hidden face is
 * out of the tab order and of the accessibility tree; with reduced motion the faces change
 * without the turn.
 */
export type FlipCardProps = {
  /** The card's name: its heading on the front, and the name of the card and of its turn button. */
  title: string;
  /** The app path the title opens; the whole front leads there. */
  to?: string;
  headingLevel?: 2 | 3;
  /** The picture across the top of the front, 150 px high: a cover photo or a drawing, decorative. */
  media?: ReactNode;
  /** A short word over the picture's top left, for example "Program". */
  badge?: string;
  /** Over the picture's top right, for example a chip with the days left. */
  mediaCorner?: ReactNode;
  /** Over the picture's bottom left, for example the state of the current session. */
  mediaFoot?: ReactNode;
  /**
   * Under the title on the front: its figures, never a control. The title's link covers the whole
   * front, so a button or a link here could not be pressed; the actions belong on the back.
   */
  front: ReactNode;
  /** A short word above the title on the back, for example "Program details". */
  backEyebrow?: string;
  /** The back, under its title and the turn button: the people, more figures, the actions. */
  back: ReactNode;
  /** The height of both faces in pixels; 460 by default. */
  height?: number;
};

/** A fact on the line under a record's name, for example its session or its code. */
export type RecordFact = { id: string; label: string; value: string; icon?: ExtendedIconName };

/**
 * The head of a record's page, for example a project: a picture beside the name and its state, a
 * line of facts, a short description and the actions, with the record's tabs under it in the same
 * card. `compact` keeps a small picture, the name, the state and the actions, for the pages under
 * the tabs. On a phone the picture stands above the name and the actions under the text.
 */
export type RecordHeaderProps = {
  title: string;
  headingLevel?: 1 | 2;
  /** The picture, decorative: a cover photo or a drawing that fills its box. */
  media?: ReactNode;
  /** The state chips beside the name. */
  status?: ReactNode;
  /** Each value shows with its icon; its label is read out before it. */
  facts?: readonly RecordFact[];
  /** Two lines at most show; the whole text is in the element's title. Left out when compact. */
  description?: string;
  actions?: ReactNode;
  /** The name of the action group; labels.actions when left out. */
  actionsLabel?: string;
  compact?: boolean;
  /** Under the header inside its card, for example the record's link tabs. */
  footer?: ReactNode;
};

/**
 * One page of a record, reached by a tab. `to` is a path of this app starting with one slash; any
 * other address is left out of the row. `current` marks the page shown now.
 */
export type LinkTab = { to: string; label: string; icon?: ExtendedIconName; current?: boolean };

/**
 * Tabs that are links to a record's pages, in a navigation named by `label`: the look of the
 * underline tabs, the current page marked for screen readers, scrolling sideways on a narrow screen
 * with the current tab kept in view. For panels on one page use `Tabs`.
 */
export type LinkTabsProps = { label: string; items: readonly LinkTab[] };

// ---------------------------------------------------------------------------------------------

export type UiTemplateExtended = Omit<
  UiTemplate,
  "UiProvider" | "AppShell" | "Page" | "Icon" | "DataTable" | "SelectField" | "TextField" | "Dialog" | "Button" | "FormSubmitButton" | "FormTextField" | "FormSelectField"
> & {
  Button: ComponentType<ButtonExtendedProps>;
  FormSubmitButton: ComponentType<FormSubmitButtonExtendedProps>;
  Dialog: ComponentType<DialogExtendedProps>;
  TextField: ComponentType<TextFieldExtendedProps>;
  SelectField: ComponentType<SelectFieldExtendedProps>;
  FormTextField: ComponentType<FormTextFieldExtendedProps>;
  FormSelectField: ComponentType<FormSelectFieldExtendedProps>;
  UiProvider: ComponentType<UiProviderExtendedProps>;
  AppShell: ComponentType<AppShellExtendedProps>;
  Page: ComponentType<PageExtendedProps>;
  Icon: ComponentType<ExtendedIconProps>;
  DataTable: <Row>(props: DataTableExtendedProps<Row>) => ReactNode;
  Card: ComponentType<CardProps>;
  Grid: ComponentType<GridProps>;
  DescriptionList: ComponentType<DescriptionListProps>;
  Chip: ComponentType<ChipProps>;
  Avatar: ComponentType<AvatarProps>;
  StatCard: ComponentType<StatCardProps>;
  ProgressStat: ComponentType<ProgressStatProps>;
  SummaryBanner: ComponentType<SummaryBannerProps>;
  Tabs: ComponentType<TabsProps>;
  DateField: ComponentType<DateFieldProps>;
  TimeField: ComponentType<TimeFieldProps>;
  MonthField: ComponentType<MonthFieldProps>;
  FormDateField: ComponentType<FormDateFieldProps>;
  FormTimeField: ComponentType<FormTimeFieldProps>;
  FilterBar: ComponentType<FilterBarProps>;
  Drawer: ComponentType<DrawerProps>;
  Checkbox: ComponentType<CheckboxProps>;
  CheckboxGroup: ComponentType<CheckboxGroupProps>;
  RadioGroup: ComponentType<RadioGroupProps>;
  Switch: ComponentType<SwitchProps>;
  Combobox: ComponentType<ComboboxProps>;
  ErrorSummary: ComponentType<ErrorSummaryProps>;
  FormSection: ComponentType<FormSectionProps>;
  ConfirmDialog: ComponentType<ConfirmDialogProps>;
  Menu: ComponentType<MenuProps>;
  FileUpload: ComponentType<FileUploadProps>;
  Stepper: ComponentType<StepperProps>;
  Timeline: ComponentType<TimelineProps>;
  ProgressBar: ComponentType<ProgressBarProps>;
  Skeleton: ComponentType<SkeletonProps>;
  IconTile: ComponentType<IconTileProps>;
  PersonCell: ComponentType<PersonCellProps>;
  CopyButton: ComponentType<CopyButtonProps>;
  ProfileBanner: ComponentType<ProfileBannerProps>;
  ProfileSection: ComponentType<ProfileSectionProps>;
  ContactList: ComponentType<ContactListProps>;
  StatusChip: ComponentType<StatusChipProps>;
  StatFilterBar: ComponentType<StatFilterBarProps>;
  OfflineBanner: ComponentType<OfflineBannerProps>;
  Disclosure: ComponentType<DisclosureProps>;
  ChoiceTiles: ComponentType<ChoiceTilesProps>;
  BulkList: ComponentType<BulkListProps>;
  BulkRow: ComponentType<BulkRowProps>;
  AttentionCard: ComponentType<AttentionCardProps>;
  IconButton: ComponentType<IconButtonProps>;
  BottomNav: ComponentType<BottomNavProps>;
  Spinner: ComponentType<SpinnerProps>;
  Breadcrumbs: ComponentType<BreadcrumbsProps>;
  AccountMenu: ComponentType<AccountMenuProps>;
  LanguageSwitch: ComponentType<LanguageSwitchProps>;
  PublicShell: ComponentType<PublicShellProps>;
  Hero: ComponentType<HeroProps>;
  Section: ComponentType<SectionProps>;
  MediaCard: ComponentType<MediaCardProps>;
  Carousel: ComponentType<CarouselProps>;
  FeatureList: ComponentType<FeatureListProps>;
  LinkTile: ComponentType<LinkTileProps>;
  CalloutBand: ComponentType<CalloutBandProps>;
  ColorModeButton: ComponentType<ColorModeButtonProps>;
  FlipCard: ComponentType<FlipCardProps>;
  SegmentedControl: ComponentType<SegmentedControlProps>;
  FormBar: ComponentType<FormBarProps>;
  FieldHeader: ComponentType<FieldHeaderProps>;
  PhotoViewer: ComponentType<PhotoViewerProps>;
  CameraCapture: ComponentType<CameraCaptureProps>;
  RecordHeader: ComponentType<RecordHeaderProps>;
  LinkTabs: ComponentType<LinkTabsProps>;
};
