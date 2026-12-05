// @vitest-environment jsdom
// The in-app camera this app added to the asf template (listed in local.json): the shutter hands a
// JPEG with the moment it was pressed and the device's fresh position, a refused, missing or failed
// camera says so, and the gallery is offered only when the project's photo source allows it.
import '@testing-library/jest-dom/vitest';

import type { CapturedPhoto, CameraCaptureProps } from '@/ui/contract';

import userEvent from '@testing-library/user-event';
import { it, vi, expect, describe, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';

import { UiProvider, CameraCapture } from './index';
import { resetPage, stubWidth, expectNoAxeViolations } from './local-test-support';

const SHUTTER_AT = '2026-11-20T03:55:00.000Z';

function giveNavigator(key: 'mediaDevices' | 'geolocation', value: unknown) {
  Object.defineProperty(navigator, key, { value, configurable: true });
}

/** The size and readiness of the camera's picture; jsdom plays no video, so the test sets them. */
function givePicture(width: number, height = width ? 720 : 0) {
  const video = HTMLVideoElement.prototype as unknown as Record<string, unknown>;
  Object.defineProperty(video, 'videoWidth', { get: () => width, configurable: true });
  Object.defineProperty(video, 'videoHeight', { get: () => height, configurable: true });
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => (width ? 4 : 0), configurable: true });
}

/** A device whose camera answers `camera` and whose position answers `position`. */
function device({
  camera,
  position = 'found',
  fixAgeMs = 0,
}: {
  camera: 'works' | 'starting' | 'refused' | 'missing' | 'busy' | 'aborted' | 'none';
  position?: 'found' | 'refused';
  fixAgeMs?: number;
}) {
  const track = { stop: vi.fn(), kind: 'video' };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const errors = { refused: 'NotAllowedError', missing: 'NotFoundError', busy: 'NotReadableError', aborted: 'AbortError' } as const;
  const getUserMedia = vi.fn(() => {
    if (camera === 'starting') return new Promise<never>(() => {});
    return camera === 'works' || camera === 'none' ? Promise.resolve(stream) : Promise.reject(new DOMException('no', errors[camera]));
  });
  giveNavigator('mediaDevices', camera === 'none' ? undefined : { getUserMedia });
  const clearWatch = vi.fn();
  giveNavigator('geolocation', {
    watchPosition: (ok: (p: GeolocationPosition) => void, fail: (e: { code: number }) => void) => {
      if (position === 'found')
        ok({ coords: { latitude: 23.8103, longitude: 90.4125, accuracy: 12 }, timestamp: Date.now() - fixAgeMs } as GeolocationPosition);
      else fail({ code: 1 });
      return 7;
    },
    clearWatch,
  });
  return { getUserMedia, track, clearWatch };
}

beforeEach(() => {
  stubWidth(true);
  givePicture(1280);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  // jsdom draws nothing: the canvas hands back a JPEG of a few bytes
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done, type) {
    done(new Blob([new Uint8Array(64)], { type: type ?? 'image/png' }));
  });
});

afterEach(() => {
  cleanup();
  resetPage();
  vi.useRealTimers();
  vi.restoreAllMocks();
  giveNavigator('mediaDevices', undefined);
  giveNavigator('geolocation', undefined);
  for (const key of ['videoWidth', 'videoHeight']) delete (HTMLVideoElement.prototype as unknown as Record<string, unknown>)[key];
  delete (HTMLMediaElement.prototype as unknown as Record<string, unknown>).readyState;
});

function Camera(props: Partial<CameraCaptureProps> & { labels?: Record<string, string> }) {
  const { labels, ...rest } = props;
  return (
    <UiProvider labels={labels}>
      <CameraCapture open label="Proof photo" source="camera" onClose={() => {}} onCapture={() => {}} {...rest} />
    </UiProvider>
  );
}

/** The shutter, once the camera shows its picture. */
async function readyShutter(name = 'Take photo') {
  const shutter = await screen.findByRole('button', { name });
  await waitFor(() => expect(shutter).toBeEnabled());
  return shutter;
}

describe('the in-app camera', () => {
  it('takes a JPEG at the moment of the shutter with the position, by keyboard', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(SHUTTER_AT));
    const { getUserMedia } = device({ camera: 'works' });
    const taken: CapturedPhoto[] = [];
    render(<Camera onCapture={(photo) => taken.push(photo)} />);

    expect(screen.getByRole('dialog', { name: 'Proof photo' })).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: expect.objectContaining({ facingMode: { ideal: 'environment' } }) }));
    const shutter = await readyShutter();
    expect(screen.getByText('Location found')).toBeInTheDocument();

    shutter.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(taken).toHaveLength(1));
    const [photo] = taken;
    expect(photo!.file.type).toBe('image/jpeg');
    expect(photo!.file.name).toBe('photo-20261120-035500.jpg');
    expect(photo!.capturedAt).toBe(SHUTTER_AT);
    expect(photo!.gps).toEqual({ lat: 23.8103, lng: 90.4125, accuracy: 12 });
    // the camera stays open for the next photo, and a screen reader hears that one was taken
    expect(screen.getByRole('status')).toHaveTextContent('Photo taken');
    expect(shutter).toBeEnabled();
  });

  it('keeps a photo without a position when the device gives none, and says so', async () => {
    device({ camera: 'works', position: 'refused' });
    const taken: CapturedPhoto[] = [];
    render(<Camera onCapture={(photo) => taken.push(photo)} />);
    const shutter = await readyShutter();
    expect(screen.getByText('No location: the photo is kept without it.')).toBeInTheDocument();
    await userEvent.click(shutter);
    await waitFor(() => expect(taken).toHaveLength(1));
    expect(taken[0]!.gps).toBeUndefined();
  });

  it('leaves out a position older than two minutes', async () => {
    device({ camera: 'works', fixAgeMs: 3 * 60_000 });
    const taken: CapturedPhoto[] = [];
    render(<Camera onCapture={(photo) => taken.push(photo)} />);
    await userEvent.click(await readyShutter());
    await waitFor(() => expect(taken).toHaveLength(1));
    expect(taken[0]!.gps).toBeUndefined();
  });

  it('hands over nothing while the camera shows no picture, and says the photo was not taken', async () => {
    device({ camera: 'works' });
    givePicture(0);
    const onCapture = vi.fn();
    render(<Camera onCapture={onCapture} />);
    await userEvent.click(await readyShutter());
    expect(await screen.findByText('The photo could not be taken. Try again.')).toBeInTheDocument();
    expect(onCapture).not.toHaveBeenCalled();
  });

  it('stops the camera and the position lookup when it closes', async () => {
    const { track, clearWatch } = device({ camera: 'works' });
    const onClose = vi.fn();
    const { rerender } = render(<Camera onClose={onClose} />);
    await readyShutter();

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
    rerender(<Camera open={false} />);
    await waitFor(() => expect(track.stop).toHaveBeenCalled());
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it('says a refused camera is not allowed and offers no gallery under camera only', async () => {
    device({ camera: 'refused' });
    render(<Camera />);
    expect(await screen.findByText(/may not use the camera/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Choose from gallery' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it.each(['busy', 'aborted'] as const)('offers a second try when the camera is %s', async (camera) => {
    const { getUserMedia } = device({ camera });
    render(<Camera />);
    expect(await screen.findByText('The camera could not start.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('offers the gallery when the camera is missing and the source allows it', async () => {
    device({ camera: 'missing' });
    const chosen: File[][] = [];
    render(<Camera source="camera_or_gallery" onGallery={(files) => chosen.push(files)} />);
    expect(await screen.findByText('This device has no camera the app can use.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();

    const photo = new File([new Uint8Array(10)], 'door.jpg', { type: 'image/jpeg' });
    await userEvent.upload(screen.getByLabelText('Choose from gallery', { selector: 'input' }), photo);
    expect(chosen).toEqual([[photo]]);
  });

  it('says so when the browser has no camera at all', async () => {
    device({ camera: 'none' });
    render(<Camera />);
    expect(await screen.findByText('This device has no camera the app can use.')).toBeInTheDocument();
  });

  it('says the camera is starting while it waits, with no accessibility violations', async () => {
    device({ camera: 'starting' });
    render(<Camera />);
    expect(screen.getByText('Starting the camera…').closest('[role="status"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeDisabled();
    await expectNoAxeViolations(document.body);
  });

  it('speaks Bengali and has no accessibility violations', async () => {
    device({ camera: 'works' });
    render(<Camera source="camera_or_gallery" onGallery={() => {}} labels={{ takePhoto: 'ছবি তুলুন', chooseFromGallery: 'গ্যালারি থেকে বাছুন' }} />);
    await readyShutter('ছবি তুলুন');
    expect(screen.getByRole('button', { name: 'গ্যালারি থেকে বাছুন' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });
});
