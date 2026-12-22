import { toEnglishDigits } from '@css/shared';
import { formatCount } from '@css/shared/format';
import type { Locale } from '@css/shared/i18n';
import { Alert, Dialog, Form, FormTextField, Text } from '@/ui';
import { type ReactNode, useEffect, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import { z } from 'zod';
import { useSchemaResolver } from '../../lib/form-schema';
import type { CommentReason, OfficeApplication } from './applications-api';
import { DialogActions } from '../DialogActions';

/** The texts a decision sends; each one only when the decision asks for it. */
export interface DecisionTexts {
  reason?: string;
  message?: string;
  comment?: string;
  /** On tree planting, the saplings an approval fixes. */
  approvedUnits?: number;
}

/** The saplings an approval may fix, as the server takes them. */
const MAX_UNITS = 100_000;
/** The number typed in the saplings field, or none while it is empty or no whole number. */
const unitsOf = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : null);
const digitsOnly = (value: string) => toEnglishDigits(value).replace(/[^0-9]/g, '');

/**
 * Each text the decision asks for has three letters at least, in the server's words; an approval
 * of saplings asks their number.
 */
function decisionSchema(asks: {
  reason: boolean;
  message: boolean;
  comment: boolean;
  units: boolean;
}) {
  const texts = {
    reason: z.string(),
    message: z.string(),
    comment: z.string(),
    units: z.string(),
  };
  return z.object(texts).superRefine((v, ctx) => {
    if (asks.units) {
      const units = unitsOf(v.units);
      if (units === null || units < 1 || units > MAX_UNITS)
        ctx.addIssue({ code: 'custom', path: ['units'], message: 'validation.saplings_range' });
    }
    const short = (text: string) => text.trim().length < 3;
    if (asks.reason && short(v.reason))
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'workflow.reason_required' });
    if (asks.message && short(v.message))
      ctx.addIssue({ code: 'custom', path: ['message'], message: 'workflow.message_required' });
    if (asks.comment && short(v.comment))
      ctx.addIssue({ code: 'custom', path: ['comment'], message: 'workflow.comment_required' });
  });
}
type DecisionFields = z.infer<ReturnType<typeof decisionSchema>>;

/**
 * Asks for a decision's texts before it is sent: the office's reason, kept in the record for the
 * officials; for a rejection the message written for the volunteer, which is all they read; and
 * the comment a decision against the score order, into a full quota or for a person who appears
 * again in a project that holds the repeat asks for, which says why. An approval that writes a
 * known person's new mobile to the profile says so first, or that the number stays on the
 * application because another profile has it. An approval of saplings asks their number, which
 * starts from what the field visit recommends.
 */
export function DecisionDialog({
  title,
  confirm,
  withReason = true,
  withMessage = false,
  note,
  lead,
  comments = [],
  warnings = [],
  mobileChange = null,
  danger = false,
  units,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  confirm: string;
  /** The office's reason; an approval has none. */
  withReason?: boolean;
  /** A rejection needs the volunteer's message beside the office's reason. */
  withMessage?: boolean;
  /** What follows from the decision, said before it is confirmed. */
  note?: string;
  /** Who or what the decision is about, shown first (the person a pull takes). */
  lead?: ReactNode;
  /** Why the decision asks for a comment; none asks no comment. */
  comments?: readonly CommentReason[];
  /** What an approval would pass (the target, the budget): told, with a comment the approver may write. */
  warnings?: readonly string[];
  /** The mobile an approval writes to the known person's profile, told before it is sent. */
  mobileChange?: OfficeApplication['profileMobileChange'];
  danger?: boolean;
  /**
   * On tree planting: the number the field starts from, what the visit recommended and what was
   * asked, and the number as it is typed, for the warnings of the approval room.
   */
  units?: {
    start: number | null;
    recommended: number | null;
    asked: number | null;
    onChange: (units: number | null) => void;
  };
  pending: boolean;
  /** Why the last try failed, in the reader's words. */
  error: string | null;
  onConfirm: (input: DecisionTexts) => void;
  onClose: () => void;
}) {
  const t = useTranslations('applications.office.decision');
  const tc = useTranslations('common.action');
  const locale = useLocale() as Locale;
  const withComment = comments.length > 0;
  // past a limit the approver may say why; a comment asked for already takes it
  const mayComment = !withComment && warnings.length > 0;
  const schema = useMemo(
    () =>
      decisionSchema({
        reason: withReason,
        message: withMessage,
        comment: withComment,
        units: Boolean(units),
      }),
    [withReason, withMessage, withComment, units],
  );
  const form = useForm<DecisionFields>({
    resolver: useSchemaResolver(schema),
    defaultValues: {
      reason: '',
      message: '',
      comment: '',
      units: units?.start ? String(units.start) : '',
    },
    reValidateMode: 'onSubmit',
  });
  const typed = useWatch({ control: form.control });
  const ready = schema.safeParse(typed).success;
  // the approval room counts the saplings as they are typed
  const typedUnits = unitsOf(typed.units ?? '');
  const tell = units?.onChange;
  useEffect(() => tell?.(typedUnits), [tell, typedUnits]);

  const send = (v: DecisionFields) =>
    onConfirm({
      ...(withReason ? { reason: v.reason.trim() } : {}),
      ...(withMessage ? { message: v.message.trim() } : {}),
      ...(withComment || (mayComment && v.comment.trim()) ? { comment: v.comment.trim() } : {}),
      ...(units ? { approvedUnits: Number(v.units) } : {}),
    });

  return (
    <Dialog
      title={title}
      size="small"
      open
      onClose={onClose}
      dismissible={!pending}
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onClose}
          submitLabel={confirm}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
          disabled={!ready}
          submitVariant={danger ? 'danger' : 'primary'}
        />
      }
    >
      <Form form={form} onSubmit={send} label={title} error={error ?? undefined}>
        {lead}
        {units ? (
          <FormTextField
            name="units"
            label={t('units')}
            hint={[
              units.recommended
                ? t('units_from_visit', { count: formatCount(units.recommended, locale) })
                : null,
              units.asked ? t('units_asked', { count: formatCount(units.asked, locale) }) : null,
            ]
              .filter(Boolean)
              .join(' ')}
            required
            inputMode="numeric"
            maxLength={6}
            normalize={digitsOnly}
          />
        ) : null}
        {note ? <Text>{note}</Text> : null}
        {mobileChange ? (
          mobileChange.kept ? (
            <Alert tone="warning">
              {t(`mobile_kept.${mobileChange.kept}`, { to: mobileChange.to })}
            </Alert>
          ) : (
            <Alert tone="info">
              {mobileChange.from
                ? t('mobile_change', { from: mobileChange.from, to: mobileChange.to })
                : t('mobile_new', { to: mobileChange.to })}
            </Alert>
          )
        ) : null}
        {warnings.length ? (
          <Alert tone="warning">
            {warnings.map((w) => (
              <Text key={w}>{w}</Text>
            ))}
          </Alert>
        ) : null}
        {mayComment ? (
          <FormTextField
            name="comment"
            rows={3}
            label={t('room.comment')}
            hint={t('room.comment_help')}
          />
        ) : null}
        {withReason ? (
          <FormTextField
            name="reason"
            rows={4}
            label={t('reason')}
            hint={t('reason_help')}
            required
          />
        ) : null}
        {withMessage ? (
          <>
            <FormTextField
              name="message"
              rows={4}
              label={t('message')}
              hint={t('message_help')}
              required
            />
            <Text tone="muted">{t('who_reads')}</Text>
          </>
        ) : null}
        {withComment ? (
          <>
            <Alert tone="warning">
              {comments.map((why) => (
                <Text key={why}>{t(`why.${why}`)}</Text>
              ))}
            </Alert>
            <FormTextField
              name="comment"
              rows={4}
              label={t('comment')}
              hint={t('comment_help')}
              required
            />
          </>
        ) : null}
      </Form>
    </Dialog>
  );
}
