import { uuidv7 } from '@css/shared';
import { type Locale, localized } from '@css/shared/i18n';
import { ISSUE_LIMITS, issueCreateSchema } from '@css/shared/issues';
import { Alert, Combobox, Dialog, Form, FormSelectField, FormTextField, Stack } from '@/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocale, useTranslations } from 'use-intl';
import type { z } from 'zod';
import type { IssueSummary } from '../../../api/schemas';
import {
  type Issue,
  type IssueAssignee,
  issueAssignees,
  type IssueDetail,
  ISSUES_KEY,
  raiseIssue,
} from '../../../features/issues/issues-api';
import { type IssueOutcome, useStep } from '../../../features/issues/IssueSteps';
import { showFailure, useSchemaResolver } from '../../../lib/form-schema';
import { DialogActions } from '../../DialogActions';
import { type House, housePage } from '../construction/construction-api';

/** Gives an issue to a person who works on the project, found by name. */
export function AssignDialog({
  issue,
  onDone,
  onCancel,
}: {
  issue: Issue;
  onDone: (outcome: IssueOutcome) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('issues.assign_dialog');
  const tr = useTranslations('issues.role');
  const tc = useTranslations('common.action');
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<IssueAssignee | null>(null);
  const { save, failure } = useStep(issue, onDone);
  const optionLabel = (p: IssueAssignee) =>
    tr.has(p.role as 'project_executive')
      ? t('option', { name: p.name, role: tr(p.role as 'project_executive') })
      : p.name;
  // the box shows the chosen person's label, which is no search
  const q = chosen && text === optionLabel(chosen) ? '' : text.trim().slice(0, 100);
  const found = useQuery({
    queryKey: ['issue-assignees', issue.id, q],
    queryFn: () => issueAssignees(issue.id, q),
    // who works on the project changes elsewhere: every opening waits for the current list
    gcTime: 0,
  });
  const people = [
    ...(chosen ? [chosen] : []),
    ...(found.data ?? []).filter((p) => p.userId !== chosen?.userId),
  ].filter((p) => p.userId !== issue.assignedTo?.id);
  return (
    <Dialog
      title={t('title')}
      size="small"
      open
      onClose={onCancel}
      dismissible={!save.isPending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onCancel}
          submitLabel={t('submit')}
          onSubmit={() =>
            chosen && save.mutate({ step: 'assign', body: { assigneeUserId: chosen.userId } })
          }
          pending={save.isPending}
          disabled={!chosen}
        />
      }
    >
      <Stack gap={2}>
        {failure && <Alert tone="error">{failure}</Alert>}
        <Combobox
          label={t('person')}
          hint={t('hint')}
          options={people.map((p) => ({ value: p.userId, label: optionLabel(p) }))}
          value={chosen?.userId ?? null}
          {...(chosen ? { valueLabel: optionLabel(chosen) } : {})}
          onInputChange={setText}
          serverSearch
          loading={found.isFetching}
          onChange={(id) => setChosen(people.find((p) => p.userId === id) ?? null)}
        />
      </Stack>
    </Dialog>
  );
}

const FIELDS = issueCreateSchema.pick({ typeCode: true, description: true });

/** A new issue: its type, what went wrong and, where the project builds houses, which house. */
export function RaiseDialog({
  projectId,
  types,
  houses,
  onDone,
  onCancel,
}: {
  projectId: string;
  types: IssueSummary['types'];
  houses: boolean;
  onDone: (issue: IssueDetail) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('issues.raise_dialog');
  const ti = useTranslations('issues');
  const tc = useTranslations('common.action');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  // one id per dialog, so a press repeated after a lost answer is the same issue
  const [clientUuid] = useState(uuidv7);
  const [house, setHouse] = useState<House | null>(null);
  const form = useForm<z.infer<typeof FIELDS>>({
    resolver: useSchemaResolver(FIELDS),
    defaultValues: { typeCode: '', description: '' },
  });
  const pending = form.formState.isSubmitting;
  const send = async (values: z.infer<typeof FIELDS>) => {
    try {
      const issue = await raiseIssue(projectId, {
        clientUuid,
        typeCode: values.typeCode,
        description: values.description.trim(),
        ...(house ? { applicationId: house.id } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ISSUES_KEY });
      onDone(issue);
    } catch (failure) {
      showFailure(form, failure, ti('offline'));
    }
  };
  return (
    <Dialog
      title={t('title')}
      size="small"
      open
      onClose={onCancel}
      dismissible={!pending}
      fullScreenOnPhone
      actions={
        <DialogActions
          cancelLabel={tc('cancel')}
          onCancel={onCancel}
          submitLabel={t('submit')}
          onSubmit={() => void form.handleSubmit(send)()}
          pending={pending}
        />
      }
    >
      <Form
        form={form}
        onSubmit={send}
        label={t('title')}
        error={form.formState.errors.root?.server?.message}
      >
        <FormSelectField
          name="typeCode"
          label={t('type')}
          options={types.map((x) => ({ value: x.code, label: localized(x.label, locale) }))}
          required
        />
        {houses && <HouseField projectId={projectId} chosen={house} onChoose={setHouse} />}
        <FormTextField
          name="description"
          label={t('description')}
          rows={4}
          maxLength={ISSUE_LIMITS.description}
          required
        />
      </Form>
    </Dialog>
  );
}

/** The approved house an issue is about, found by the person's name or the application number. */
function HouseField({
  projectId,
  chosen,
  onChoose,
}: {
  projectId: string;
  chosen: House | null;
  onChoose: (house: House | null) => void;
}) {
  const t = useTranslations('issues.raise_dialog');
  const to = useTranslations('issues.office');
  const [text, setText] = useState('');
  const label = (h: House) =>
    [h.beneficiaryName, h.appNo ?? to('no_number')].filter(Boolean).join(' · ');
  // the search asks for two letters, and the chosen house's own label is no search
  const typed = text.trim();
  const q = typed.length < 2 || (chosen && text === label(chosen)) ? '' : typed.slice(0, 100);
  const found = useQuery({
    queryKey: ['issue-houses', projectId, q],
    queryFn: () => housePage(projectId, {}, q, 1, null),
  });
  const rows = [
    ...(chosen ? [chosen] : []),
    ...(found.data?.data ?? []).filter((h) => h.id !== chosen?.id),
  ];
  return (
    <Combobox
      label={t('house')}
      hint={t('house_hint')}
      options={rows.map((h) => ({ value: h.id, label: label(h) }))}
      value={chosen?.id ?? null}
      {...(chosen ? { valueLabel: label(chosen) } : {})}
      onInputChange={setText}
      serverSearch
      loading={found.isFetching}
      onChange={(id) => onChoose(rows.find((h) => h.id === id) ?? null)}
    />
  );
}
