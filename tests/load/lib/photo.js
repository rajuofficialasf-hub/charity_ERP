// The photo of a distribution row, as the phone uploads it after its row is synced: an upload
// session on the row's activity, the 256 KB parts, the finalize. The seed's photo has the size a
// phone sends (300 KB at 1,600 pixels at most); each upload adds its own comment segment after the
// JPEG's first marker, so its bytes and SHA-256 are new while it stays a JPEG by its first bytes,
// since the API refuses a file the project already holds. The file is opened once for all virtual
// users and read at each upload, so 2,000 of them do not each keep a copy in the load generator.
import { open, SeekMode } from 'k6/experimental/fs';
import { expect } from './client.js';
import { newId, now } from './ids.js';

// a plain path resolved from this module: the file module misreads a relative path and a file
// address on Windows (a leading slash before the drive, the space left encoded)
const PATH = decodeURIComponent(
  import.meta.resolve('../.data/photo.jpg').replace(/^file:\/\//, ''),
);
const FILE = await open(/^\/[a-z]:/i.test(PATH) ? PATH.slice(1) : PATH);

async function photoBytes() {
  const { size } = await FILE.stat();
  const bytes = new Uint8Array(size);
  await FILE.seek(0, SeekMode.Start);
  let read = 0;
  while (read < size) {
    const n = await FILE.read(bytes.subarray(read));
    if (n === null) throw new Error('the photo file ended early');
    read += n;
  }
  return bytes;
}

/** The photo with a comment segment that only this upload carries. */
async function uniquePhoto() {
  const photo = await photoBytes();
  // ASCII only, so each character is one byte
  const text = Uint8Array.from(`load ${newId()}`, (c) => c.charCodeAt(0));
  const length = text.length + 2;
  const out = new Uint8Array(photo.length + 2 + length);
  out.set(photo.subarray(0, 2), 0);
  out.set([0xff, 0xfe, length >> 8, length & 255], 2);
  out.set(text, 6);
  out.set(photo.subarray(2), 6 + text.length);
  return out;
}

async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Uploads one photo of a row's activity; true once the file is finalized. */
export async function uploadRowPhoto(phone, activityId) {
  const bytes = await uniquePhoto();
  const created = expect(
    phone.json(
      'POST',
      '/upload-sessions',
      {
        clientUuid: newId(),
        kind: 'distribution_proof',
        entityType: 'activity',
        entityId: activityId,
        slot: 'distribution_proof',
        mime: 'image/jpeg',
        sizeBytes: bytes.length,
        sha256: await sha256Hex(bytes),
        capturedAt: now(),
        source: 'camera',
      },
      'upload_start',
    ),
    'upload_start',
    [201],
    (b) => b && b.data && b.data.id && b.data.chunkSize > 0,
  );
  if (!created) return false;
  const { id, chunkSize, partCount } = created.data;
  for (let n = 1; n <= partCount; n += 1) {
    const part = bytes.slice((n - 1) * chunkSize, n * chunkSize);
    const sent = expect(
      phone.bytes(`/upload-sessions/${id}/parts/${n}`, part.buffer, 'upload_part'),
      'upload_part',
      [200],
      (b) => b && b.data && Array.isArray(b.data.partsReceived),
    );
    if (!sent) return false;
  }
  return Boolean(
    expect(
      phone.json('POST', `/upload-sessions/${id}/finalize`, undefined, 'upload_finalize'),
      'upload_finalize',
      [201],
      (b) => b && b.data && b.data.id && b.data.kind === 'distribution_proof',
    ),
  );
}
