import { describe, expect, it } from 'vitest';
import { returnedMoney, settleAdvances } from './settlement.js';

describe('the settlement of the advances of an application', () => {
  it('books the verified vouchers as spent and returns the rest of the advances', () => {
    expect(settleAdvances(['20000.00', '10000.00'], ['14000.50', '12499.50'])).toEqual({
      advances: '30000.00',
      verified: '26500.00',
      actualExpense: '26500.00',
      returned: '3500.00',
      short: '0.00',
    });
  });

  it('returns nothing when the vouchers come to the advances', () => {
    expect(settleAdvances(['30000.00'], ['30000.00'])).toMatchObject({
      actualExpense: '30000.00',
      returned: '0.00',
      short: '0.00',
    });
  });

  it('is short by what the verified vouchers pass the advances', () => {
    expect(settleAdvances(['30000.00'], ['31250.75'])).toEqual({
      advances: '30000.00',
      verified: '31250.75',
      actualExpense: '31250.75',
      returned: '0.00',
      short: '1250.75',
    });
  });

  it('returns every advance when no voucher is verified', () => {
    expect(settleAdvances(['10000.00', '5000.00'], [])).toMatchObject({
      actualExpense: '0.00',
      returned: '15000.00',
      short: '0.00',
    });
  });

  it('comes to nothing without an advance and a voucher', () => {
    expect(settleAdvances([], [])).toEqual({
      advances: '0.00',
      verified: '0.00',
      actualExpense: '0.00',
      returned: '0.00',
      short: '0.00',
    });
  });
});

describe('the returned money that came back', () => {
  it('leaves out what is still to come', () => {
    expect(returnedMoney('8000.00', ['3000.00', '1500.50'])).toEqual({
      returned: '8000.00',
      received: '4500.50',
      outstanding: '3499.50',
    });
  });

  it('is all back once the records come to the returned amount, and nothing is out before any money returns', () => {
    expect(returnedMoney('8000.00', ['8000.00']).outstanding).toBe('0.00');
    expect(returnedMoney('0.00', [])).toEqual({
      returned: '0.00',
      received: '0.00',
      outstanding: '0.00',
    });
  });
});
