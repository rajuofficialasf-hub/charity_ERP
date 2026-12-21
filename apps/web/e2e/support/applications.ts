import { type APIRequestContext, type Browser, devices, expect, type Page } from '@playwright/test';
import { apiAs } from './admin';

// Shared steps of the specs that bring applications through the API (application-rules.spec.ts,
// media.spec.ts) against the demo seed (docs/testing/DEMO_ACCOUNTS.md).
type Api = Awaited<ReturnType<typeof apiAs>>;

/** A desktop page of its own for an official, closed whatever happens on it. */
export async function onDesk<T>(browser: Browser, work: (desk: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext({ ...devices['Desktop Chrome'] });
  try {
    return await work(await context.newPage());
  } finally {
    await context.close();
  }
}

/** The application the office's list holds open beside it on a wide screen. */
export const openPanel = (page: Page) => page.getByRole('region', { name: 'খোলা আবেদন' });

/**
 * Opens an application's own page from the office's list on a desktop: its row opens it beside
 * the list, and the panel's link goes on to the page.
 */
export async function openRecord(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole('link', { name }).first().click();
  await openPanel(page).getByRole('link', { name: 'পুরো আবেদন খুলুন' }).click();
  await page.waitForURL(/\/admin\/applications\/[0-9a-f-]{36}$/);
}

/** The Savar union of Dhaka with its places above, as the address answer names them. */
export async function savar(api: Api) {
  const child = async (parentId: string | null, name: string) => {
    const res = await api.get(`/locations${parentId ? `?parentId=${parentId}` : ''}`);
    expect(res.ok()).toBe(true);
    const rows = ((await res.json()) as { data: { id: string; name: { bn: string } }[] }).data;
    const found = rows.find((r) => r.name.bn === name);
    expect(found, name).toBeDefined();
    return found!.id;
  };
  const division = await child(null, 'ঢাকা');
  const district = await child(division, 'ঢাকা');
  const upazila = await child(district, 'সাভার');
  const union = await child(upazila, 'সাভার');
  return { division, district, upazila, union };
}

/** The volunteer's id, by the mobile they sign in with. */
export async function volunteerId(head: Api, mobile: string) {
  const res = await head.get(`/volunteers?q=${mobile}`);
  expect(res.ok()).toBe(true);
  const [found] = ((await res.json()) as { data: { id: string }[] }).data;
  expect(found, mobile).toBeDefined();
  return found!.id;
}

/** The volunteer accepts the project's rules through the API, as the consent screen would. */
export async function consent(request: APIRequestContext, mobile: string, projectId: string) {
  const me = await apiAs(request, mobile);
  const detail = await me.get(`/me/projects/${projectId}`);
  expect(detail.ok()).toBe(true);
  const { data } = (await detail.json()) as {
    data: { rules: { version: number; parts: { part: string }[] } };
  };
  const res = await me.post(`/me/projects/${projectId}/consent`, {
    rulesVersion: data.rules.version,
    decision: 'accepted',
    parts: data.rules.parts.map((p) => p.part),
  });
  expect(res.ok(), 'the consent').toBe(true);
}

/**
 * One approved application per name, brought by the volunteer through the API on a project whose
 * form is the identity section alone (`IDENTITY_SECTION`), for people of the Savar union, then
 * reviewed and approved by the region's official. Answers their ids in the order of the names.
 */
export async function approvedApplications(
  request: APIRequestContext,
  projectId: string,
  volunteerMobile: string,
  approverLogin: string,
  names: readonly string[],
  gender: 'male' | 'female' = 'female',
): Promise<string[]> {
  const me = await apiAs(request, volunteerMobile);
  const approver = await apiAs(request, approverLogin);
  const places = await savar(approver);
  const form = await me.get(`/projects/${projectId}/application-form`);
  expect(form.ok(), await form.text()).toBe(true);
  const { data: version } = (await form.json()) as { data: { id: string } };
  const random = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
  const ids: string[] = [];
  for (const name of names) {
    const made = await me.post(`/projects/${projectId}/applications`, {
      clientUuid: crypto.randomUUID(),
      projectId,
      formVersionId: version.id,
      answers: [
        { fieldKey: 'q_id', value: { t: 'short_text', v: `3${random(9)}` } },
        { fieldKey: 'q_name', value: { t: 'short_text', v: name } },
        { fieldKey: 'q_father', value: { t: 'short_text', v: `${name} এর পিতা` } },
        { fieldKey: 'q_mobile', value: { t: 'phone', v: `018${random(8)}` } },
        { fieldKey: 'q_gender', value: { t: 'single_select', v: gender } },
        {
          fieldKey: 'q_address',
          value: {
            t: 'bd_address',
            division_id: places.division,
            district_id: places.district,
            upazila_id: places.upazila,
            union_id: places.union,
          },
        },
        { fieldKey: 'q_village', value: { t: 'short_text', v: 'পূর্বপাড়া' } },
      ],
    });
    expect(made.status(), await made.text()).toBe(201);
    const id = ((await made.json()) as { data: { id: string } }).data.id;
    await act(me, id, 'submit');
    await act(approver, id, 'review');
    await act(approver, id, 'send_for_approval');
    await act(approver, id, 'approve');
    ids.push(id);
  }
  return ids;
}

/** Moves an application with the version it has now. */
export async function act(
  api: Api,
  id: string,
  action: string,
  body: Record<string, unknown> = {},
) {
  const read = await api.get(`/applications/${id}`);
  const res = await api.post(`/applications/${id}/actions/${action}`, body, {
    'If-Match': read.headers()['etag'] ?? '',
  });
  expect(res.ok(), `${action}: ${await res.text()}`).toBe(true);
}
