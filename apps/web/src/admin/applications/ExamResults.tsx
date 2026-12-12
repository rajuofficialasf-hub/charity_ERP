import { formatDate } from '@css/shared/format';
import { Button, Card, Chip, DataTable, DescriptionList, Stack, Text } from '@/ui';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import type { ApplicationExamResult, OfficeApplication } from './applications-api';
import { ExamDialog } from './ExamDialog';

/** One result as a line: pass or fail, the marks if any, and who held it on which day. */
function ResultLine({ result: r }: { result: ApplicationExamResult }) {
  const t = useTranslations('applications.office.exams');
  return (
    <Stack gap={0}>
      <Stack direction="row" wrap gap={1}>
        <Chip tone={r.passed ? 'success' : 'error'} size="small">
          {r.passed ? t('passed') : t('failed')}
        </Chip>
        {r.score === null ? null : <Text>{t('score', { score: r.score })}</Text>}
      </Stack>
      <Text tone="muted">{t('by', { name: r.conductedBy.name, date: formatDate(r.heldOn) })}</Text>
    </Stack>
  );
}

/**
 * The beneficiary's initial and final results side by side, each cell listing the sittings oldest
 * first, so a failed final and its retake stand one above the other.
 */
export function ExamTable({
  results,
  label,
}: {
  results: readonly ApplicationExamResult[];
  label: string;
}) {
  const t = useTranslations('applications.office.exams');
  const row = {
    initial: results.filter((r) => r.type === 'initial'),
    final: results.filter((r) => r.type === 'final'),
  };
  const cell = (list: ApplicationExamResult[]) =>
    list.length ? (
      <Stack gap={1}>
        {list.map((r) => (
          <ResultLine key={r.id} result={r} />
        ))}
      </Stack>
    ) : (
      '—'
    );
  return (
    <DataTable
      label={label}
      rows={[row]}
      getRowId={() => 'beneficiary'}
      columns={[
        { id: 'initial', header: t('type.initial'), cell: (row) => cell(row.initial) },
        { id: 'final', header: t('type.final'), cell: (row) => cell(row.final) },
      ]}
    />
  );
}

/**
 * The exams of a self-reliance beneficiary on the review page: the latest final result, which
 * decides, and every result side by side. The project's Official দায়ী, or the family's own
 * Local দায়ী holding the exam duty, enters a result.
 */
export function ExamResults({
  application: a,
  onRecorded,
}: {
  application: OfficeApplication;
  onRecorded: () => Promise<unknown>;
}) {
  const t = useTranslations('applications.office.exams');
  const [recording, setRecording] = useState(false);
  const exams = a.exams;
  if (!exams || (!exams.results.length && !exams.mayRecord)) return null;
  const latest = exams.latestFinal;
  const name = a.beneficiaryName ?? '';
  return (
    <Card
      title={t('title')}
      headingLevel={2}
      action={
        exams.mayRecord ? (
          <Button variant="secondary" size="small" onClick={() => setRecording(true)}>
            {t('record')}
          </Button>
        ) : null
      }
    >
      <DescriptionList
        items={[
          {
            label: t('latest'),
            value: latest ? (
              <Stack direction="row" wrap gap={1}>
                <Chip tone={latest.passed ? 'success' : 'error'} size="small">
                  {latest.passed ? t('passed') : t('failed')}
                </Chip>
                <Text tone="muted">{formatDate(latest.heldOn)}</Text>
              </Stack>
            ) : (
              t('latest_none')
            ),
          },
        ]}
      />
      <Text tone="muted">{t('latest_help')}</Text>
      {exams.results.length ? (
        <ExamTable results={exams.results} label={t('table')} />
      ) : (
        <Text tone="muted">{t('none')}</Text>
      )}
      {recording ? (
        <ExamDialog
          applicationId={a.id}
          beneficiaryName={name}
          hasInitial={exams.results.some((r) => r.type === 'initial')}
          onClose={() => setRecording(false)}
          onDone={() => {
            setRecording(false);
            void onRecorded();
          }}
        />
      ) : null}
    </Card>
  );
}
