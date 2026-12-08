import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jsonSchemaOf } from '../../src/openapi/registry.js';
import { buildTestApp, type TestApp } from '../support/app.js';

// The accounts team pays, mostly by mobile banking, and sends the transaction id; the ERP only
// records the payment it was told of. So no operation moves money, the payment operations take
// what was already paid, and nothing in the money code calls out to a provider.
const api = join(import.meta.dirname, '../..');
let open: TestApp;
beforeAll(() => {
  open = buildTestApp();
});
afterAll(async () => open.close());

describe('the payments the ERP keeps', () => {
  it('has no operation that sends, charges or pays out money', () => {
    const named = open.registry
      .list()
      .filter((o) =>
        /disburs|payout|pay-out|charge|checkout|gateway|wallet|send-money|cash-out/i.test(
          `${o.operationId} ${o.path} ${o.summary}`,
        ),
      )
      .map((o) => o.operationId);
    expect(named).toEqual([]);
  });

  it('records a payment with the date, amount, method and transaction id of one already made', () => {
    const recording = open.registry
      .list()
      .filter((o) => o.permission === 'payment.record')
      .map((o) => o.operationId)
      .sort();
    expect(recording).toEqual([
      'money.payment.claim',
      'money.payment.create',
      'money.payment.reconcile',
    ]);
    for (const id of ['money.payment.claim', 'money.payment.create']) {
      const op = open.registry.list().find((o) => o.operationId === id)!;
      expect(op.method).toBe('post');
      expect(op.idempotency).toBe('header');
      const body = jsonSchemaOf(op.body!) as { properties: Record<string, unknown> };
      expect(Object.keys(body.properties)).toEqual(
        expect.arrayContaining(['paidOn', 'amount', 'methodCode', 'transactionId']),
      );
    }
  });

  it('carries no payment provider and calls no address from the money code', () => {
    const manifest = JSON.parse(readFileSync(join(api, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const providers = Object.keys(manifest.dependencies ?? {}).filter((name) =>
      /bkash|nagad|rocket|sslcommerz|stripe|paypal|razorpay|shurjopay|aamarpay|portwallet/i.test(
        name,
      ),
    );
    expect(providers).toEqual([]);
    for (const file of ['payments', 'expense-claims', 'vouchers', 'budget-ledger']) {
      const source = readFileSync(join(api, 'src/services', `${file}.ts`), 'utf8');
      expect(source, file).not.toMatch(/\bfetch\(|from 'node:https?'|from 'undici'|from 'axios'/);
    }
  });
});
