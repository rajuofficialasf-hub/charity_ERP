import { describe, expect, it } from 'vitest';
import { cpuPercent, parsePs, parseWindowsProcesses } from './load-sampler.js';

describe('cpuPercent', () => {
  it('gives the share of one core over the interval', () => {
    expect(cpuPercent(10, 12.5, 5)).toBe(50);
    expect(cpuPercent(10, 20, 5)).toBe(200);
  });

  it('gives nothing without an interval or when the counter went back', () => {
    expect(cpuPercent(10, 12, 0)).toBeNull();
    expect(cpuPercent(12, 10, 5)).toBeNull();
  });
});

describe('parseWindowsProcesses', () => {
  it('reads one process and a list of them', () => {
    expect(parseWindowsProcesses('{"Id":7,"CPU":1.5,"WorkingSet64":2097152}')).toEqual(
      new Map([[7, { cpuSeconds: 1.5, memoryBytes: 2_097_152 }]]),
    );
    const list = parseWindowsProcesses(
      '[{"Id":7,"CPU":1.5,"WorkingSet64":1024},{"Id":9,"CPU":null,"WorkingSet64":2048}]',
    );
    expect(list.get(9)).toEqual({ cpuSeconds: 0, memoryBytes: 2048 });
    expect(list.size).toBe(2);
  });

  it('reads an empty answer when every process ended', () => {
    expect(parseWindowsProcesses('').size).toBe(0);
  });
});

describe('parsePs', () => {
  it('reads the processor time with and without days, and the memory in KB', () => {
    const uses = parsePs('  101 00:01:05  2048\n  102 1-02:00:00 1024\n');
    expect(uses.get(101)).toEqual({ cpuSeconds: 65, memoryBytes: 2_097_152 });
    expect(uses.get(102)).toEqual({ cpuSeconds: 93_600, memoryBytes: 1_048_576 });
  });

  it('reads a time of minutes and seconds only', () => {
    expect(parsePs('5 01:30 10').get(5)).toEqual({ cpuSeconds: 90, memoryBytes: 10_240 });
  });
});
