import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createScanner, skippingScanner } from './scanner.js';

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe('the scanner the configuration names', () => {
  it('marks files skipped with the development scanner', () => {
    expect(
      createScanner({ FILE_SCANNER: 'skip', CLAMAV_PORT: 3310, CLAMAV_TIMEOUT_MS: 60_000 }),
    ).toBe(skippingScanner);
  });

  it('scans with clamd on the configured host and port', async () => {
    let connections = 0;
    server = createServer((socket) => {
      connections += 1;
      socket.on('data', (chunk: Buffer) => {
        if (chunk.subarray(-4).equals(Buffer.alloc(4))) socket.end('stream: OK\0');
      });
    });
    const port = await new Promise<number>((resolve) =>
      server!.listen(0, '127.0.0.1', () => {
        const address = server!.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      }),
    );
    const scanner = createScanner({
      FILE_SCANNER: 'clamav',
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: port,
      CLAMAV_TIMEOUT_MS: 5_000,
    });
    expect(scanner.name).toBe('clamav');
    await expect(scanner.scan(Buffer.from('a small photo'))).resolves.toBe('clean');
    expect(connections).toBe(1);
  });
});
