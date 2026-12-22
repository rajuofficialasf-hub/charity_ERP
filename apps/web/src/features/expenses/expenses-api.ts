import type { ClaimItems, ClaimState } from '@css/shared/expenses';
import type { Locale } from '@css/shared/i18n';
import type { ColorTone } from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useLocale } from 'use-intl';
import { api } from '../../api/client';
import type { Claim, MediaListItem } from '../../api/schemas';

export type { Claim };

/** The tone of each state of a claim: waiting ones warn, a paid one is done. */
export const CLAIM_TONE: Readonly<Record<ClaimState, ColorTone>> = {
  draft: 'neutral',
  submitted: 'warning',
  returned: 'warning',
  verified: 'info',
  paid: 'success',
  rejected: 'error',
};

const OWN_CLAIMS_KEY = ['me', 'expense-claims'] as const;
export const ownClaimsKey = (projectId: string) =>
  [...OWN_CLAIMS_KEY, 'project', projectId] as const;
export const ownClaimKey = (claimId: string) => [...OWN_CLAIMS_KEY, 'one', claimId] as const;

/** The caller's own claims on one project, newest first (a volunteer makes a few on a project). */
export const ownClaims = (projectId: string) =>
  api<Claim[]>(`/me/expense-claims?${new URLSearchParams({ projectId, limit: '100' })}`);
export const ownClaim = (claimId: string) => api<Claim>(`/me/expense-claims/${claimId}`);

/** A new draft, empty: a voucher photo is uploaded onto a claim that exists. */
export const startClaim = (projectId: string) =>
  api<Claim>(`/projects/${projectId}/expense-claims`, { method: 'POST', body: {} });

/** The items of a draft or of a claim sent back, replaced as a whole against its version. */
export const saveItems = (claim: Claim, items: ClaimItems['items']) =>
  api<Claim>(`/expense-claims/${claim.id}`, {
    method: 'PUT',
    body: { items },
    headers: { 'If-Match': claim.version },
  });

export const sendClaim = (claimId: string) =>
  api<Claim>(`/expense-claims/${claimId}/submit`, { method: 'POST', body: {} });

const CATEGORY_LIST = 'expense_category_default';

/** The entries of one of the admin's lists, read once for a few minutes. */
export function useReferenceList(listCode: string, enabled = true) {
  return useQuery({
    queryKey: ['reference-list', listCode],
    queryFn: () => api<MediaListItem[]>(`/reference-lists/${listCode}`),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/**
 * The name of an entry of one of the admin's lists in the page's language (an entry switched off
 * later keeps its name where it was used); the code until the list arrives. A page that may not
 * need the list reads it only while `enabled`.
 */
export function useReferenceName(listCode: string, enabled = true) {
  const locale = useLocale() as Locale;
  const items = useReferenceList(listCode, enabled).data;
  return useCallback(
    (code: string) => {
      const item = items?.find((i) => i.code === code);
      return item ? (locale === 'en' ? item.label.en : item.label.bn) : code;
    },
    [items, locale],
  );
}

/** The name of an expense category in the page's language. */
export const useCategoryName = () => useReferenceName(CATEGORY_LIST);
