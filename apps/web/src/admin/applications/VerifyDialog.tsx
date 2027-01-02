import {
  formatBenNo,
  matchKey,
  nameVariantsOf,
  startingNameVariantRows,
} from '@css/shared/beneficiaries';
import { identityColumn } from '@css/shared/forms';
import {
  Alert,
  Button,
  DescriptionList,
  Dialog,
  Form,
  FormSelectField,
  Grid,
  Skeleton,
  Text,
} from '@/ui';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import { z } from 'zod';
import { ApiFailure } from '../../api/client';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { lookupBeneficiary } from '../beneficiaries/beneficiaries-api';
import { assignments, volunteersKey } from '../projects/volunteers/project-volunteers-api';
import {
  identityNumberOf,
  type OfficeApplication,
  officeAct,
  textAnswerOf,
} from './applications-api';
import { LoadError } from '../../components/LoadError';

/**
 * The starting spellings of names, for the comparison of the two names: a spelling the office
 * added later only makes a warning more likely, never less.
 */
const VARIANTS = nameVariantsOf(startingNameVariantRows());

/** The volunteer who takes the application, or none: it stays the office's. */
const VERIFY_SCHEMA = z.object({ ownerVolunteerId: z.string() });
type VerifyFields = z.infer<typeof VERIFY_SCHEMA>;

/** Every volunteer of the project, page by page. */
async function allVolunteers(projectId: string) {
  const rows = [];
  let cursor: string | null = null;
  do {
    const page = await assignments(projectId, cursor);
    rows.push(...page.data);
    cursor = page.meta.nextCursor;
  } while (cursor);
  return rows;
}

/**
 * The verification of a public or offline entry: the entry's number is looked up now, through the
 * audited lookup. A profile that holds it is shown with the lookup's own fields (never the whole
 * profile) and the entry is linked to it; without one a new profile is made from the entry; a
 * blocked person's entry can only be refused, which the record's own button does. An entry without
 * a number that looks like a blocked person names that person's profile, so the official compares
 * the two before making a new profile. The server makes the same comparison when it is asked for
 * a new profile of an entry that waits for another reason: on a match it makes none, the record
 * is read again, and the dialog shows that line with the profile to compare; a second press then
 * makes the profile. Either way the application may take a volunteer of the project as its owner,
 * or stay the office's. A profile found by the number is shown beside the entry's own answers; when
 * the two names differ by their name key, the link asks a second press.
 */
export function VerifyDialog({
  application: a,
  etag,
  onClose,
  onDone,
  onChanged,
}: {
  application: OfficeApplication;
  etag: string;
  onClose: () => void;
  onDone: (action: 'verify_link' | 'verify_create') => Promise<unknown> | void;
  /** The entry changed on the server without leaving the queue: the record is read again. */
  onChanged: () => Promise<unknown> | void;
}) {
  const t = useTranslations('applications.office.verify');
  const ts = useTranslations('applications.office.signals');
  const tc = useTranslations('common');
  const number = identityNumberOf(a);
  // the match the server found at this dialog's own press, until the record read again says so
  const [matched, setMatched] = useState(false);
  // a link to a profile of another name is pressed twice
  const [askedAgain, setAskedAgain] = useState(false);
  const blockedMatch = matched || a.flags.includes('blocked_name_match');
  const form = useForm<VerifyFields>({
    resolver: useSchemaResolver(VERIFY_SCHEMA),
    defaultValues: { ownerVolunteerId: '' },
    reValidateMode: 'onSubmit',
  });
  const pending = form.formState.isSubmitting;
  const error = form.formState.errors.root?.server?.message;
  const lookup = useQuery({
    queryKey: ['admin', 'verify-lookup', a.id, number],
    queryFn: () =>
      lookupBeneficiary(
        identityColumn(number ?? '') === 'nid'
          ? { nid: number ?? '', projectId: a.projectId }
          : { birthReg: number ?? '', projectId: a.projectId },
      ),
    enabled: Boolean(number),
  });
  const people = useQuery({
    queryKey: [...volunteersKey(a.projectId), 'verify'],
    queryFn: () => allVolunteers(a.projectId),
    // only an official who may give the entry its volunteer chooses one
    enabled: Boolean(a.mayGiveVolunteer),
  });
  const blocked = Boolean(lookup.data?.blocked);
  const found = lookup.data?.found && !blocked ? lookup.data.autofill : undefined;
  // the lookup decides: a known number links, an unknown one makes the profile
  const action: 'verify_link' | 'verify_create' | null = !number
    ? 'verify_create'
    : lookup.data
      ? blocked
        ? null
        : found
          ? 'verify_link'
          : 'verify_create'
      : null;
  const entryName = textAnswerOf(a, 'name');
  const namesDiffer = Boolean(
    found && matchKey(entryName ?? '', VARIANTS) !== matchKey(found.name, VARIANTS),
  );
  const send = async ({ ownerVolunteerId }: VerifyFields) => {
    if (!action) return;
    if (action === 'verify_link' && namesDiffer && !askedAgain) {
      setAskedAgain(true);
      return;
    }
    try {
      await officeAct(a.id, etag, action, {
        ...(action === 'verify_link' && found ? { linkBeneficiaryId: found.beneficiaryId } : {}),
        ...(ownerVolunteerId ? { ownerVolunteerId } : {}),
      });
      await onDone(action);
    } catch (failure) {
      if (failure instanceof ApiFailure && failure.code === 'application.verify_blocked_match') {
        setMatched(true);
        // the entry now carries the match, the profile to compare and a new version
        await onChanged();
        return;
      }
      showFailure(form, failure, tc('state.error.text'));
    }
  };
  return (
    <Dialog
      title={t('title')}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {tc('action.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void form.handleSubmit(send)()}
            disabled={!action || people.isError}
            loading={pending}
          >
            {t(
              action === 'verify_create'
                ? 'confirm_create'
                : askedAgain
                  ? 'confirm_link_anyway'
                  : 'confirm_link',
            )}
          </Button>
        </>
      }
    >
      <Form form={form} onSubmit={send} label={t('title')} error={error}>
        {number && lookup.isPending ? (
          <Skeleton shape="text" />
        ) : lookup.isError ? (
          <LoadError error={lookup.error} onRetry={() => void lookup.refetch()} />
        ) : blocked ? (
          <Alert tone="error">{t('blocked')}</Alert>
        ) : found ? (
          <>
            <Grid columns={{ base: 1, md: 2 }} gap={2}>
              <Side title={t('entry_side')}>
                <DescriptionList
                  items={[
                    { label: t('name'), value: entryName },
                    { label: t('father'), value: textAnswerOf(a, 'father_or_husband_name') },
                    { label: t('mobile'), value: textAnswerOf(a, 'mobile') },
                    { label: t('village'), value: textAnswerOf(a, 'village') },
                  ]}
                />
              </Side>
              <Side title={t('profile_side')}>
                <DescriptionList
                  items={[
                    { label: t('ben_no'), value: formatBenNo(found.benNo) },
                    { label: t('name'), value: found.name },
                    { label: t('father'), value: found.fatherOrHusbandName },
                    { label: t('mobile'), value: found.mobile },
                    { label: t('village'), value: found.village },
                  ]}
                />
              </Side>
            </Grid>
            {namesDiffer ? <Alert tone="warning">{t('name_mismatch')}</Alert> : null}
          </>
        ) : blockedMatch ? (
          <>
            <Alert
              tone="error"
              action={
                a.candidateBeneficiaryId ? (
                  <Link to={`/admin/beneficiaries/${a.candidateBeneficiaryId}`}>
                    {t('blocked_profile')}
                  </Link>
                ) : undefined
              }
            >
              {ts('flag.blocked_name_match')}
            </Alert>
            <Text tone="muted">{t('create_other_help')}</Text>
          </>
        ) : (
          <Text tone="muted">{t('create_help')}</Text>
        )}
        {!a.mayGiveVolunteer ? null : people.isError ? (
          <LoadError error={people.error} onRetry={() => void people.refetch()} />
        ) : (
          <FormSelectField
            name="ownerVolunteerId"
            label={t('owner')}
            hint={t('owner_help')}
            options={(people.data ?? []).map((p) => ({
              value: p.volunteerId,
              label: p.displayName,
            }))}
          />
        )}
      </Form>
    </Dialog>
  );
}

/** One side of the comparison, named for a screen reader as a group. */
function Side({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <Text>
        <strong id={id}>{title}</strong>
      </Text>
      {children}
    </div>
  );
}
