import { describe, expect, it } from 'vitest';
import { isServerProcess, parseServerState } from './load-process.js';

const state = {
  server: { pid: 10, marker: 'scripts/load-server.ts' },
  api: { pid: 11, marker: 'dist/server.js' },
  worker: { pid: 12, marker: 'dist/worker.js' },
  storageRoot: 'C:/Temp/css-load-storage-abc',
};

describe('parseServerState', () => {
  it('reads the file the server wrote', () => {
    expect(parseServerState(JSON.stringify(state))).toEqual(state);
  });

  it('gives nothing for a damaged file or one of another shape', () => {
    expect(parseServerState('{"server":')).toBeNull();
    expect(parseServerState(JSON.stringify({ pid: 10, api: 11, worker: 12 }))).toBeNull();
    expect(
      parseServerState(JSON.stringify({ ...state, api: { pid: -1, marker: 'x' } })),
    ).toBeNull();
  });
});

describe('isServerProcess', () => {
  it('knows the node process that runs the recorded script, with either kind of slash', () => {
    expect(isServerProcess('C:\\fnm\\node.exe dist/server.js', 'dist/server.js')).toBe(true);
    expect(isServerProcess('C:\\fnm\\node.exe dist\\worker.js', 'dist/worker.js')).toBe(true);
    expect(isServerProcess('/usr/bin/node dist/server.js', 'dist/server.js')).toBe(true);
  });

  it('refuses a process that took the id since: another program, or node running something else', () => {
    expect(isServerProcess('C:\\Program Files\\Editor\\editor.exe', 'dist/server.js')).toBe(false);
    expect(isServerProcess('C:\\fnm\\node.exe other/server.js', 'dist/worker.js')).toBe(false);
    expect(isServerProcess('postgres: css css_erp_dev', 'dist/server.js')).toBe(false);
    expect(isServerProcess(null, 'dist/server.js')).toBe(false);
  });
});
