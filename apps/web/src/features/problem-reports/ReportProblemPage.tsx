import { maxSizeOf } from '@css/shared/files';
import {
  PAGE_PATH_PATTERN,
  PROBLEM_REPORT_LIMITS,
  problemReportCreateSchema,
} from '@css/shared/problem-reports';
import {
  Alert,
  Button,
  Card,
  FileUpload,
  Form,
  FormSubmitButton,
  FormTextField,
  LinkButton,
  Stack,
  Text,
  type UploadItem,
} from '@/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation } from 'react-router';
import { useLocale, useTranslations } from 'use-intl';
import { APP_VERSION } from '../../api/client';
import { AccountPage } from '../../components/AccountPage';
import { DocumentTitle } from '../../components/DocumentTitle';
import { useOnline } from '../../components/shell/use-online';
import { compressImage } from '../../lib/compress';
import { showFailure, useSchemaResolver } from '../../lib/form-schema';
import { PROBLEM_REPORTS_KEY, sendReport, sendReportPhoto } from './problem-reports-api';

/** The address of this page, which a report never names as the page it came from. */
export const REPORT_PROBLEM_PATH = '/report-problem';

/** The photo types the server takes; a phone's photo and screenshot are one of them. */
const ACCEPT = ['image/jpeg', 'image/png'];
// a larger photo is taken too: the phone makes it smaller before it goes
const PHOTO_MAX = maxSizeOf('problem_report_photo', 'image/jpeg') ?? 0;

type Fields = { description: string };
/** The photo chosen, made smaller on the phone, and kept until the report is sent. */
type Photo = { item: UploadItem; blob: Blob | null };
/** A report sent: its id, and whether its photo still has to go. */
type Sent = { id: string; photoLeft: boolean };

/** The page a person came from: a path of the app, never this page and never anything else. */
export function cameFrom(state: unknown): string | undefined {
  const from = typeof state === 'object' && state !== null && 'from' in state ? state.from : null;
  if (typeof from !== 'string' || from.startsWith(REPORT_PROBLEM_PATH)) return undefined;
  const path = from.split(/[?#]/)[0]!;
  return path.length <= PROBLEM_REPORT_LIMITS.pagePath && PAGE_PATH_PATTERN.test(path)
    ? path
    : undefined;
}

/**
 * Report a problem: what went wrong, in the person's own words, with one photo or screenshot if
 * they like. Sending needs the network; without it the text stays and the button waits. The page
 * it came from, the app's version and the language go with it by themselves.
 */
export function ReportProblemPage() {
  const t = useTranslations('problem-reports.send');
  return (
    <AccountPage title={() => t('title')} description={t('description')} wide>
      {() => (
        <div className="page-split">
          <DocumentTitle title={t('title')} />
          <ReportForm />
          <aside className="page-split-side" aria-label={t('tip_title')}>
            <Card title={t('tip_title')} headingLevel={2}>
              <Text tone="muted">{t('tip_body')}</Text>
              <LinkButton variant="text" to="/account/problem-reports">
                {t('mine')}
              </LinkButton>
            </Card>
          </aside>
        </div>
      )}
    </AccountPage>
  );
}

function ReportForm() {
  const t = useTranslations('problem-reports.send');
  const locale = useLocale();
  const online = useOnline();
  const { state } = useLocation();
  const pagePath = useMemo(() => cameFrom(state), [state]);
  const queryClient = useQueryClient();
  const form = useForm<Fields>({
    resolver: useSchemaResolver(problemReportCreateSchema.pick({ description: true })),
    defaultValues: { description: '' },
    reValidateMode: 'onSubmit',
  });
  const error = form.formState.errors.root?.server?.message;
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [photoSending, setPhotoSending] = useState(false);

  useEffect(
    () => () => {
      if (photo?.item.previewUrl) URL.revokeObjectURL(photo.item.previewUrl);
    },
    [photo?.item.previewUrl],
  );

  const choose = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const base = { id: file.name, name: file.name, previewUrl: URL.createObjectURL(file) };
    setPhoto({ item: { ...base, state: 'compressing' }, blob: null });
    const blob = await compressImage(file);
    // a photo chosen again or removed while this one was being made smaller wins
    setPhoto((now) =>
      now?.item.previewUrl === base.previewUrl
        ? { item: { ...base, state: 'ready', removable: true }, blob }
        : now,
    );
  };

  /** Sends the photo of a report just sent; false when it did not go. */
  const sendPhoto = async (reportId: string): Promise<boolean> => {
    if (!photo?.blob) return true;
    setPhotoSending(true);
    try {
      await sendReportPhoto(reportId, photo.blob);
      return true;
    } catch {
      return false;
    } finally {
      setPhotoSending(false);
    }
  };

  const submit = async ({ description }: Fields) => {
    try {
      const report = await sendReport({
        description,
        language: locale === 'en' ? 'en' : 'bn',
        appVersion: APP_VERSION,
        ...(pagePath ? { pagePath } : {}),
      });
      const photoSent = await sendPhoto(report.id);
      setSent({ id: report.id, photoLeft: !photoSent });
      await queryClient.invalidateQueries({ queryKey: PROBLEM_REPORTS_KEY });
    } catch (failure) {
      showFailure(form, failure, t('failed'));
    }
  };

  const again = () => {
    form.reset();
    setPhoto(null);
    setSent(null);
  };

  if (sent)
    return (
      <Card>
        <Stack gap={2}>
          <Alert tone="success" title={t('sent')}>
            {t('sent_hint')}
          </Alert>
          {sent.photoLeft && (
            <Alert
              tone="warning"
              action={
                <Button
                  variant="secondary"
                  loading={photoSending}
                  disabled={!online}
                  onClick={() =>
                    void sendPhoto(sent.id).then(
                      (ok) => ok && setSent({ ...sent, photoLeft: false }),
                    )
                  }
                >
                  {t('photo_retry')}
                </Button>
              }
            >
              {t('photo_failed')}
            </Alert>
          )}
          <Stack direction="row" gap={1} wrap>
            <LinkButton variant="secondary" to="/account/problem-reports">
              {t('mine')}
            </LinkButton>
            <Button variant="text" onClick={again}>
              {t('another')}
            </Button>
          </Stack>
        </Stack>
      </Card>
    );

  return (
    <Card>
      <Form form={form} onSubmit={submit} label={t('title')}>
        <div className="auth-shell-stack">
          <FormTextField
            name="description"
            label={t('field')}
            hint={t('hint')}
            rows={5}
            maxLength={PROBLEM_REPORT_LIMITS.description}
            required
          />
          <FileUpload
            label={t('photo')}
            hint={t('photo_hint')}
            source="camera_or_gallery"
            accept={ACCEPT}
            maxSize={PHOTO_MAX * 4}
            value={photo ? [photo.item] : []}
            onAdd={(files) => void choose(files)}
            onRemove={() => setPhoto(null)}
          />
          {!online && (
            <Alert tone="warning" title={t('offline')}>
              {t('offline_hint')}
            </Alert>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          <FormSubmitButton disabled={!online || photo?.item.state === 'compressing'}>
            {t('submit')}
          </FormSubmitButton>
        </div>
      </Form>
    </Card>
  );
}
