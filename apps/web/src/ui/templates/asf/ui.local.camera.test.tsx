// @vitest-environment jsdom
// The in-app camera this app added to the asf template (listed in local.json): the shutter hands a
// JPEG with the moment it was pressed and the device's position, a refused or missing camera says
// so, and the gallery is offered only when the project's photo source allows it.
import '@testing-library/jest-dom/vitest';

import type { CapturedPhoto, CameraCaptureProps } from '@/ui/contract';

import userEvent from '@testing-library/user-event';
import { it, vi, expect, describe, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';

import { UiProvider, CameraCapture } from './index';
import { resetPage, stubWidth, expectNoAxeViolations } from './local-test-support';

const POSITION = { coords: { latitude: 23.8103, longitude: 90.4125, accuracy: 12 } };

/** A camera stream with one track that records whether it was stopped. */
function stream() {
  const track = { stop: vi.fn(), kind: 'video' };
  return { track, value: { getTracks: () => [track], getVideoTracks: () => [track] } };
}

function giveNavigator(key: 'mediaDevices' | 'geolocation', value: unknown) {
  Object.defineProperty(navigator, key, { value, configurable: true });
}

/** A device whose camera answers `camera` and whose position answers `position`. */
function device({
  camera,
  position = 'found',
}: {
  camera: 'works' | 'refused' | 'missing' | 'none';
  position?: 'found' | 'refused';
}) {
  const s = stream();
  const getUserMedia = vi.fn(() => {
    if (camera === 'refused') return Promise.reject(new DOMException('no', 'NotAllowedError'));
    if (camera === 'missing') return Promise.reject(new DOMException('no', 'NotFoundError'));
    return Promise.resolve(s.value);
  });
  giveNavigator('mediaDevices', camera === 'none' ? undefined : { getUserMedia });
  const clearWatch = vi.fn();
  giveNavigator('geolocation', {
    watchPosition: (
      ok: (p: typeof POSITION) => void,
      fail: (e: { code: number; PERMISSION_DENIED: number }) => void,
    ) => {
      if (position === 'found') ok(POSITION);
      else fail({ code: 1, PERMISSION_DENIED: 1 });
      return 7;
    },
    clearWatch,
  });
  return { getUserMedia, track: s.track, clearWatch };
}

beforeEach(() => {
  stubWidth(true);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  // jsdom draws nothing: the canvas hands back a JPEG of a few bytes
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done, type) {
    done(new Blob([new Uint8Array(64)], { type: type ?? 'image/png' }));
  });
});

afterEach(() => {
  cleanup();
  resetPage();
  vi.restoreAllMocks();
  giveNavigator('mediaDevices', undefined);
  giveNavigator('geolocation', undefined);
});

function Camera(props: Partial<CameraCaptureProps> & { labels?: Record<string, string> }) {
  const { labels, ...rest } = props;
  return (
    <UiProvider labels={labels}>
      <CameraCapture
        open
        label="Proof photo"
        source="camera"
        onClose={() => {}}
        onCapture={() => {}}
        {...rest}
      />
    </UiProvider>
  );
}

describe('the in-app camera', () => {
  it('takes a JPEG with the moment of the shutter and the position, by keyboard', async () => {
    const { getUserMedia } = device({ camera: 'works' });
    const taken: CapturedPhoto[] = [];
    const before = Date.now();
    render(<Camera onCapture={(photo) => taken.push(photo)} />);

    expect(screen.getByRole('dialog', { name: 'Proof photo' })).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: false,
        video: expect.objectContaining({ facingMode: { ideal: 'environment' } }),
      }),
    );
    const shutter = await screen.findByRole('button', { name: 'Take photo' });
    await waitFor(() => expect(shutter).toBeEnabled());
    expect(screen.getByText('Location found')).toBeInTheDocument();

    shutter.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(taken).toHaveLength(1));
    const [photo] = taken;
    expect(photo!.file.type).toBe('image/jpeg');
    expect(photo!.file.name).toMatch(/\.jpg$/);
    expect(new Date(photo!.capturedAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(photo!.gps).toEqual({ lat: 23.8103, lng: 90.4125, accuracy: 12 });
    // the camera stays open for the next photo, and a screen reader hears that one was taken
    expect(screen.getByRole('status')).toHaveTextContent('Photo taken');
    expect(shutter).toBeEnabled();
  });

  it('keeps a photo without a position when the device gives none, and says so', async () => {
    device({ camera: 'works', position: 'refused' });
    const taken: CapturedPhoto[] = [];
    render(<Camera onCapture={(photo) => taken.push(photo)} />);
    const shutter = await screen.findByRole('button', { name: 'Take photo' });
    await waitFor(() => expect(shutter).toBeEnabled());
    expect(screen.getByText('No location: the photo is kept without it.')).toBeInTheDocument();
    await userEvent.click(shutter);
    await waitFor(() => expect(taken).toHaveLength(1));
    expect(taken[0]!.gps).toBeUndefined();
  });

  it('stops the camera and the position lookup when it closes', async () => {
    const { track, clearWatch } = device({ camera: 'works' });
    const onClose = vi.fn();
    const { rerender } = render(<Camera onClose={onClose} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Take photo' })).toBeEnabled());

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

  it('offers the gallery when the camera is missing and the source allows it', async () => {
    device({ camera: 'missing' });
    const chosen: File[][] = [];
    render(<Camera source="camera_or_gallery" onGallery={(files) => chosen.push(files)} />);
    expect(
      await screen.findByText('This device has no camera the app can use.'),
    ).toBeInTheDocument();

    const photo = new File([new Uint8Array(10)], 'door.jpg', { type: 'image/jpeg' });
    await userEvent.upload(
      screen.getByLabelText('Choose from gallery', { selector: 'input' }),
      photo,
    );
    expect(chosen).toEqual([[photo]]);
  });

  it('says so when the browser has no camera at all', async () => {
    device({ camera: 'none' });
    render(<Camera />);
    expect(
      await screen.findByText('This device has no camera the app can use.'),
    ).toBeInTheDocument();
  });

  it('asks for the camera again on Try again', async () => {
    const { getUserMedia } = device({ camera: 'refused' });
    render(<Camera />);
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('speaks Bengali and has no accessibility violations', async () => {
    device({ camera: 'works' });
    render(
      <Camera
        source="camera_or_gallery"
        onGallery={() => {}}
        labels={{ takePhoto: 'ছবি তুলুন', chooseFromGallery: 'গ্যালারি থেকে বাছুন' }}
      />,
    );
    const shutter = await screen.findByRole('button', { name: 'ছবি তুলুন' });
    await waitFor(() => expect(shutter).toBeEnabled());
    expect(screen.getByRole('button', { name: 'গ্যালারি থেকে বাছুন' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });
});
