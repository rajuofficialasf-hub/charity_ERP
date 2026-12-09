import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { clamavScanner } from './clamav.js';

/** What the fake clamd received: the command and every frame's length, the last one zero. */
interface Received {
  command: string;
  frames: number[];
  bytes: number;
}

/**
 * A stand-in clamd on a local port: reads `zINSTREAM\0` and the length-prefixed frames, and
 * answers with `reply` once the zero-length frame arrives (or never, when `reply` is null).
 */
function fakeClamd(
  reply: string | null,
): Promise<{ server: Server; port: number; received: Received }> {
  const received: Received = { command: '', frames: [], bytes: 0 };
  const server = createServer((socket: Socket) => {
    let buffer = Buffer.alloc(0);
    let commandRead = false;
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!commandRead) {
        const end = buffer.indexOf(0);
        if (end < 0) return;
        received.command = buffer.subarray(0, end).toString('ascii');
        buffer = buffer.subarray(end + 1);
        commandRead = true;
      }
      while (buffer.length >= 4) {
        const length = buffer.readUInt32BE(0);
        if (buffer.length < 4 + length) return;
        received.frames.push(length);
        received.bytes += length;
        buffer = buffer.subarray(4 + length);
        if (length === 0) {
          if (reply !== null) socket.end(`${reply}\0`);
          return;
        }
      }
    });
    socket.on('error', () => undefined);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, port, received });
    });
  });
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

async function scannerAgainst(reply: string | null, timeoutMs = 2_000) {
  const clamd = await fakeClamd(reply);
  servers.push(clamd.server);
  const scanner = clamavScanner({
    host: '127.0.0.1',
    port: clamd.port,
    timeoutMs,
    chunkBytes: 64 * 1024,
  });
  return { scanner, received: clamd.received };
}

describe('the ClamAV scanner', () => {
  it('reports a file clamd finds nothing in as clean', async () => {
    const { scanner, received } = await scannerAgainst('stream: OK');
    await expect(scanner.scan(Buffer.from('a small photo'))).resolves.toBe('clean');
    expect(scanner.name).toBe('clamav');
    expect(received.command).toBe('zINSTREAM');
  });

  it('reports a file clamd names a signature in as infected', async () => {
    const { scanner } = await scannerAgainst('stream: Eicar-Test-Signature FOUND');
    await expect(scanner.scan(Buffer.from('payload'))).resolves.toBe('infected');
  });

  it('throws on an error reply, so the file stays quarantined', async () => {
    const { scanner } = await scannerAgainst('INSTREAM size limit exceeded. ERROR');
    await expect(scanner.scan(Buffer.from('payload'))).rejects.toThrow(/size limit exceeded/);
  });

  it('throws when clamd never answers', async () => {
    const { scanner } = await scannerAgainst(null, 300);
    await expect(scanner.scan(Buffer.from('payload'))).rejects.toThrow(/timed out/);
  });

  it('throws when nothing listens on the address', async () => {
    const clamd = await fakeClamd('stream: OK');
    const { port } = clamd;
    await new Promise<void>((resolve) => clamd.server.close(() => resolve()));
    const scanner = clamavScanner({ host: '127.0.0.1', port, timeoutMs: 2_000 });
    await expect(scanner.scan(Buffer.from('payload'))).rejects.toThrow(/ECONNREFUSED/);
  });

  it('sends a large file in frames no larger than a chunk, ending with an empty frame', async () => {
    const { scanner, received } = await scannerAgainst('stream: OK');
    const file = Buffer.alloc(5 * 1024 * 1024, 7);
    await expect(scanner.scan(file)).resolves.toBe('clean');
    expect(received.bytes).toBe(file.length);
    expect(received.frames.at(-1)).toBe(0);
    expect(Math.max(...received.frames)).toBeLessThanOrEqual(64 * 1024);
    expect(received.frames.length).toBe(81);
  });
});
