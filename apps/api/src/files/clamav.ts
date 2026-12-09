import { Socket } from 'node:net';
import type { ScanResult, Scanner } from './scanner.js';

/** Where clamd listens and how long a scan may take. */
export interface ClamavOptions {
  host: string;
  port: number;
  timeoutMs: number;
  /** The largest frame sent at once; clamd's own stream limit caps the whole file, not a frame. */
  chunkBytes?: number;
}

const DEFAULT_CHUNK_BYTES = 64 * 1024;
const COMMAND = Buffer.from('zINSTREAM\0', 'ascii');

/** The four-byte big-endian length that opens every frame of the stream. */
function lengthPrefix(length: number): Buffer {
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(length, 0);
  return prefix;
}

/** clamd's one-line answer: `stream: OK`, `stream: <signature> FOUND`, or an error. */
function resultOf(reply: string): ScanResult {
  const line = reply.replace(/\0+$/, '').trim();
  if (line.endsWith(' OK')) return 'clean';
  if (line.endsWith(' FOUND')) return 'infected';
  throw new Error(`clamd answered: ${line || 'nothing'}`);
}

/**
 * The organization's scanner: clamd over TCP with the INSTREAM command. The file goes in frames
 * with a zero-length frame at the end; anything but a clean or infected answer throws, so the
 * caller keeps the file quarantined and tries again later.
 */
export function clamavScanner(options: ClamavOptions): Scanner {
  const chunkBytes = options.chunkBytes ?? DEFAULT_CHUNK_BYTES;
  return {
    name: 'clamav',
    scan(bytes: Buffer): Promise<ScanResult> {
      return new Promise<ScanResult>((resolve, reject) => {
        const socket = new Socket();
        const received: Buffer[] = [];
        let settled = false;
        const finish = (outcome: () => ScanResult) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          try {
            resolve(outcome());
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        };
        const fail = (error: Error) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          reject(error);
        };

        socket.setTimeout(options.timeoutMs, () =>
          fail(new Error(`clamd timed out after ${options.timeoutMs} ms`)),
        );
        socket.on('error', fail);
        socket.on('data', (chunk: Buffer) => {
          received.push(chunk);
          if (chunk.includes(0)) finish(() => resultOf(Buffer.concat(received).toString('utf8')));
        });
        socket.on('end', () => finish(() => resultOf(Buffer.concat(received).toString('utf8'))));

        socket.connect(options.port, options.host, () => {
          socket.write(COMMAND);
          for (let start = 0; start < bytes.length; start += chunkBytes) {
            const frame = bytes.subarray(start, Math.min(start + chunkBytes, bytes.length));
            socket.write(lengthPrefix(frame.length));
            socket.write(frame);
          }
          socket.write(lengthPrefix(0));
        });
      });
    },
  };
}
