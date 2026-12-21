import type { TabsProps, LinkTabsProps } from '@/ui/contract';

import { Link as RouterLink } from 'react-router';
import { useId, useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Tab from '@mui/material/Tab';
import MuiTabs from '@mui/material/Tabs';

import { Icon } from './icon';
import { appPath } from './shared';

// ----------------------------------------------------------------------

/**
 * Tabs with their panels. "underline" (a record's sections) scrolls sideways on phones;
 * "segmented" (views of one list) shares the width evenly.
 */
export function Tabs({ label, items, value, onChange, variant = 'underline' }: TabsProps) {
  const id = useId();
  const [own, setOwn] = useState(items[0]?.value ?? '');
  const current = items.some((item) => item.value === (value ?? own)) ? (value ?? own) : (items[0]?.value ?? '');
  const select = (next: string) => {
    if (value === undefined) setOwn(next);
    onChange?.(next);
  };
  const segmented = variant === 'segmented';
  const active = items.find((item) => item.value === current);

  return (
    <Box>
      <MuiTabs
        aria-label={label}
        value={current}
        onChange={(_, next: string) => select(next)}
        variant={segmented ? 'fullWidth' : 'scrollable'}
        scrollButtons={segmented ? false : 'auto'}
        allowScrollButtonsMobile={!segmented}
        sx={(theme) =>
          segmented
            ? {
                minHeight: 0,
                p: 0.5,
                borderRadius: 1.5,
                bgcolor: 'grey.200',
                ...theme.applyStyles('dark', { bgcolor: 'rgba(145 158 171 / 0.12)' }),
                '& .MuiTabs-indicator': { display: 'none' },
                '& .MuiTab-root': {
                  minHeight: { xs: 44, sm: 40 },
                  mr: 0,
                  px: 2,
                  borderRadius: 1,
                  transition: 'background-color 150ms, box-shadow 150ms',
                },
                '& .MuiTab-root.Mui-selected': {
                  bgcolor: 'background.paper',
                  boxShadow: '0 1px 2px 0 rgba(145 158 171 / 0.24)',
                  ...theme.applyStyles('dark', { bgcolor: 'grey.700' }),
                },
              }
            : { borderBottom: 1, borderColor: 'divider' }
        }
      >
        {items.map((item) => (
          <Tab
            key={item.value}
            value={item.value}
            label={
              item.count === undefined ? (
                item.label
              ) : (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                  {item.label}{' '}
                  <Box
                    component="span"
                    sx={(theme) => ({
                      minWidth: 24,
                      px: 0.75,
                      borderRadius: 0.75,
                      typography: 'caption',
                      fontWeight: 700,
                      lineHeight: '22px',
                      fontVariantNumeric: 'tabular-nums',
                      bgcolor: 'grey.200',
                      color: 'grey.800',
                      ...theme.applyStyles('dark', { bgcolor: 'grey.700', color: 'common.white' }),
                    })}
                  >
                    {item.count}
                  </Box>
                </Box>
              )
            }
            id={`${id}-tab-${item.value}`}
            aria-controls={`${id}-panel-${item.value}`}
            icon={item.icon ? <Icon name={item.icon} size={20} /> : undefined}
          />
        ))}
      </MuiTabs>
      {active && (
        <Box
          role="tabpanel"
          id={`${id}-panel-${active.value}`}
          aria-labelledby={`${id}-tab-${active.value}`}
          tabIndex={0}
          sx={{ pt: 3, '&:focus-visible': { outlineOffset: 4 } }}
        >
          {active.content}
        </Box>
      )}
    </Box>
  );
}

/** How far the row of link tabs fades at a side where more tabs wait. */
const LINK_TABS_FADE = 40;

/**
 * Tabs that are links to a record's pages: the underline look of `Tabs` on a navigation of links,
 * the current page marked for screen readers and by the line under it. Where the row is too
 * narrow for its tabs it scrolls sideways, keeps the current tab in view, and fades at the side
 * where more tabs wait.
 */
export function LinkTabs({ label, items }: LinkTabsProps) {
  const rowRef = useRef<HTMLUListElement | null>(null);
  const currentRef = useRef<HTMLAnchorElement | null>(null);
  const currentTo = items.find((item) => item.current)?.to;
  // the tabs the row holds: a record that gains or loses one is measured again
  const held = items.map((item) => item.to).join('|');
  const [more, setMore] = useState<'start' | 'end' | 'both' | undefined>(undefined);
  const measure = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const start = row.scrollLeft > 1;
    const end = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
    setMore(start && end ? 'both' : start ? 'start' : end ? 'end' : undefined);
  }, []);
  useEffect(() => {
    // the row alone scrolls, never the page, so a tab opened from a link keeps the page at its top
    const row = rowRef.current;
    const link = currentRef.current;
    if (row && link) row.scrollLeft = Math.max(0, link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2);
    measure();
  }, [currentTo, held, measure]);
  useEffect(() => {
    // a wider or a narrower screen changes what fits
    const row = rowRef.current;
    if (!row || typeof ResizeObserver !== 'function') return undefined;
    const seen = new ResizeObserver(measure);
    seen.observe(row);
    return () => seen.disconnect();
  }, [measure]);
  const fade = (side: 'start' | 'end') => (more === side || more === 'both' ? 'transparent' : '#000');

  return (
    <Box component="nav" aria-label={label}>
      <Box
        component="ul"
        ref={rowRef}
        data-more={more}
        onScroll={measure}
        sx={{
          position: 'relative',
          display: 'flex',
          gap: { xs: 3, md: 3.5 },
          ...(more && {
            maskImage: `linear-gradient(to right, ${fade('start')} 0, #000 ${LINK_TABS_FADE}px, #000 calc(100% - ${LINK_TABS_FADE}px), ${fade('end')} 100%)`,
          }),
          m: 0,
          px: { xs: 1, md: 0 },
          listStyle: 'none',
          overflowX: 'auto',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        {items.map((item) => {
          const to = appPath(item.to);
          if (!to) return null;
          return (
            <Box component="li" key={item.to} sx={{ flex: 'none' }}>
              <Link
                component={RouterLink}
                to={to}
                ref={item.current ? currentRef : undefined}
                aria-current={item.current ? 'page' : undefined}
                underline="none"
                sx={{
                  position: 'relative',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1,
                  minHeight: 48,
                  whiteSpace: 'nowrap',
                  typography: 'body2',
                  fontWeight: 600,
                  color: item.current ? 'text.primary' : 'text.secondary',
                  '&:hover': { color: 'text.primary' },
                  // inside the row that scrolls sideways, so the ring is drawn within the link
                  '&:focus-visible': { outlineOffset: -2 },
                  '&::after': {
                    content: '""',
                    position: 'absolute',
                    insetInline: 0,
                    bottom: 0,
                    height: 2,
                    bgcolor: item.current ? 'text.primary' : 'transparent',
                  },
                }}
              >
                {item.icon && <Icon name={item.icon} size={20} />}
                {item.label}
              </Link>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
