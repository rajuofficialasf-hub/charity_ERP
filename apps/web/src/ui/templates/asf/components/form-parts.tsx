import type { Theme } from '@mui/material/styles';
import type { FormBarProps, FormSectionProps, ErrorSummaryProps } from '@/ui/contract';

import { useRef, useEffect } from 'react';

import Box from '@mui/material/Box';
import MuiAlert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import useMediaQuery from '@mui/material/useMediaQuery';

import { Icon } from './icon';
import { useLabels } from './labels';

// ----------------------------------------------------------------------

/**
 * The errors of a submitted form at its top, each a link that moves to its field. It takes focus
 * when errors appear and when `focusKey` changes, so a screen reader reads them at once, but not
 * while the person corrects a field and the list shrinks.
 */
export function ErrorSummary({ errors, title, focusKey }: ErrorSummaryProps) {
  const labels = useLabels();
  const ref = useRef<HTMLDivElement>(null);
  const shown = errors.length > 0;
  useEffect(() => {
    if (shown) ref.current?.focus();
  }, [shown, focusKey]);
  if (errors.length === 0) return null;
  return (
    <MuiAlert ref={ref} severity="error" tabIndex={-1} icon={<Icon name="error" size={22} />} sx={{ outline: 'none', '&:focus-visible': { outline: '2px solid', outlineOffset: 2 } }}>
      <AlertTitle>{title ?? labels.errorSummaryTitle}</AlertTitle>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {errors.map((error) => (
          <li key={error.fieldId}>
            <Box
              component="a"
              href={`#${error.fieldId}`}
              sx={{ color: 'inherit', fontWeight: 600 }}
              onClick={(event) => {
                const target = document.getElementById(error.fieldId);
                if (!target) return;
                event.preventDefault();
                target.focus();
                target.scrollIntoView?.({ block: 'center' });
              }}
            >
              {error.message}
            </Box>
          </li>
        ))}
      </Box>
    </MuiAlert>
  );
}

/** A part of a long form: a fieldset named by its title, the fields under it. */
export function FormSection({ title, description, children }: FormSectionProps) {
  return (
    <Box component="fieldset" sx={{ m: 0, p: 0, border: 0, minWidth: 0, display: 'grid', gap: 2 }}>
      <Box component="legend" sx={{ p: 0, mb: description ? 0 : 1, typography: 'subtitle1', fontWeight: 700 }}>
        {title}
      </Box>
      {description && (
        <Box component="p" sx={{ m: 0, mt: -1, typography: 'body2', color: 'text.secondary' }}>
          {description}
        </Box>
      )}
      {children}
    </Box>
  );
}

/**
 * The actions of a form. On a phone, or always when asked, the bar stays at the bottom of the
 * screen: above the shell's tabs, whose height the shell hands down as `--asf-bar-bottom`, and on
 * the screen's edge with the phone's own inset where there is no shell. A phone's buttons share
 * the width, so a single action fills it.
 */
export function FormBar({ children, label, message, note, stick = 'phone' }: FormBarProps) {
  const phone = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'), { noSsr: true });
  const stuck = phone || stick === 'always';
  return (
    <Box
      role="group"
      aria-label={label}
      data-stuck={stuck || undefined}
      sx={[
        { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: note ? 'space-between' : 'flex-start', columnGap: 2, rowGap: 1 },
        stuck && {
          position: 'sticky',
          bottom: 'var(--asf-bar-bottom, 0px)',
          // under the shell's tabs and every overlay, over the form it belongs to
          zIndex: 10,
          // out to the edges of the page's gutter
          mx: { xs: -2, sm: -3, lg: -4 },
          px: { xs: 2, sm: 3, lg: 4 },
          pt: 1.5,
          pb: 'calc(12px + var(--asf-bar-inset, env(safe-area-inset-bottom, 0px)))',
          borderTop: '1px solid',
          borderColor: 'divider',
          bgcolor: 'rgba(var(--asf-palette-background-paperChannel) / 0.94)',
          backdropFilter: 'blur(8px)',
        },
      ]}
    >
      {message && (
        <Box role="alert" sx={(theme) => ({ flexBasis: '100%', typography: 'body2', fontWeight: 700, color: 'error.dark', ...theme.applyStyles('dark', { color: 'error.light' }) })}>
          {message}
        </Box>
      )}
      {note && <Box sx={{ typography: 'body2', color: 'text.secondary', ...(phone && { flexBasis: '100%' }) }}>{note}</Box>}
      {/* a phone's buttons share the width; a bar that stays in place on a wider screen keeps them at its end */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, ...(phone ? { flex: '1 1 100%', '& > *': { flex: '1 1 auto' } } : stuck && { ml: 'auto' }) }}>{children}</Box>
    </Box>
  );
}
