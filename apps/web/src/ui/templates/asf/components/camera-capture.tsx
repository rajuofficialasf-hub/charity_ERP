import type { CapturedPhoto, CameraCaptureProps } from '@/ui/contract';

import { useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MuiDialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';

import { Icon } from './icon';
import { useLabels } from './labels';

// ----------------------------------------------------------------------

type CameraState = 'starting' | 'ready' | 'denied' | 'missing' | 'failed';
type LocationState = 'finding' | 'found' | 'missing';
type Fix = { gps: NonNullable<CapturedPhoto['gps']>; at: number };

/** The longest side of a photo; a larger camera picture is drawn smaller. */
const LONGEST_SIDE = 2560;
const JPEG_QUALITY = 0.9;
/** A position older than this at the shutter is not the photo's place. */
const FRESH_FIX_MS = 120_000;
/** The video has a picture to draw (HAVE_CURRENT_DATA). */
const HAS_PICTURE = 2;

/** The browser offers a camera: an insecure page or an old browser has no `mediaDevices`. */
const hasCamera = () => typeof (navigator.mediaDevices as MediaDevices | undefined)?.getUserMedia === 'function';

/** Why the camera did not start: refused, not there, or another fault worth a second try. */
function failureOf(error: unknown): CameraState {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError') return 'missing';
  return 'failed';
}

/** The picture now on the video as a JPEG, or null while the video shows none. */
function snapshot(video: HTMLVideoElement): Promise<Blob | null> {
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height || video.readyState < HAS_PICTURE) return Promise.resolve(null);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
}

/** A file name from the moment of the shutter, such as photo-20261120-095500.jpg. */
const fileName = (at: Date) => `photo-${at.toISOString().slice(0, 19).replaceAll('-', '').replace('T', '-').replaceAll(':', '')}.jpg`;

/**
 * The in-app camera (`CameraCaptureProps` in the contract): the back camera's live picture on a dark
 * stage over the whole screen, the shutter under it, and the device's position looked up while it
 * is open. The stage is mounted only while the dialog shows, so each opening starts afresh, and the
 * camera and the position lookup stop when it closes. Nothing is stored here; each photo goes to
 * the page.
 */
export function CameraCapture(props: CameraCaptureProps) {
  const { open, onClose, label } = props;
  return (
    <MuiDialog
      open={open}
      onClose={onClose}
      fullScreen
      slotProps={{ paper: { 'aria-label': label, sx: { bgcolor: 'grey.900', color: 'common.white', borderRadius: 0 } } }}
    >
      <CameraStage {...props} />
    </MuiDialog>
  );
}

function CameraStage({ open, onClose, label, source, onCapture, onGallery }: CameraCaptureProps) {
  const labels = useLabels();
  const video = useRef<HTMLVideoElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const fix = useRef<Fix | undefined>(undefined);
  const [camera, setCamera] = useState<CameraState>(() => (hasCamera() ? 'starting' : 'missing'));
  const [location, setLocation] = useState<LocationState>(() => (navigator.geolocation ? 'finding' : 'missing'));
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState(0);
  const [shotFailed, setShotFailed] = useState(false);
  const withGallery = source === 'camera_or_gallery' && Boolean(onGallery);

  // the camera, asked again on each try; the stream stops when the camera closes or tries again
  useEffect(() => {
    const devices = navigator.mediaDevices as MediaDevices | undefined;
    const element = video.current;
    if (!open || !devices || !hasCamera()) return undefined;
    let stream: MediaStream | null = null;
    let stopped = false;
    devices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(async (given) => {
        if (stopped) {
          given.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = given;
        if (element) {
          element.srcObject = given;
          await element.play();
        }
        if (!stopped) setCamera('ready');
      })
      .catch((error: unknown) => {
        if (!stopped) setCamera(failureOf(error));
      });
    return () => {
      stopped = true;
      stream?.getTracks().forEach((track) => track.stop());
      if (element) element.srcObject = null;
    };
  }, [open, attempt]);

  // the position, kept fresh while the camera is open; a photo takes the last fresh one
  useEffect(() => {
    const geo = navigator.geolocation;
    if (!open || !geo) return undefined;
    const watch = geo.watchPosition(
      ({ coords, timestamp }) => {
        fix.current = {
          gps: { lat: coords.latitude, lng: coords.longitude, ...(Number.isFinite(coords.accuracy) ? { accuracy: coords.accuracy } : {}) },
          at: timestamp,
        };
        setLocation('found');
      },
      () => {
        if (!fix.current) setLocation('missing');
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
    return () => geo.clearWatch(watch);
  }, [open]);

  const shoot = useCallback(async () => {
    const element = video.current;
    if (!element || camera !== 'ready' || busy) return;
    setBusy(true);
    setShotFailed(false);
    try {
      const at = new Date();
      const blob = await snapshot(element);
      if (!blob) {
        setShotFailed(true);
        return;
      }
      const last = fix.current;
      const gps = last && at.getTime() - last.at <= FRESH_FIX_MS ? last.gps : undefined;
      onCapture({
        file: new File([blob], fileName(at), { type: 'image/jpeg', lastModified: at.getTime() }),
        capturedAt: at.toISOString(),
        ...(gps ? { gps } : {}),
      });
      setTaken((count) => count + 1);
    } catch {
      setShotFailed(true);
    } finally {
      setBusy(false);
    }
  }, [camera, busy, onCapture]);

  const message = new Map<CameraState, string>([
    ['denied', labels.cameraDenied],
    ['missing', labels.cameraMissing],
    ['failed', labels.cameraFailed],
  ]).get(camera);
  const locationText = new Map<LocationState, string>([
    ['finding', labels.locationFinding],
    ['found', labels.locationFound],
    ['missing', labels.locationMissing],
  ]).get(location);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 1, sm: 2 }, py: 1, borderBottom: 1, borderColor: 'grey.800' }}>
        <Box component="h2" sx={{ m: 0, flex: 1, minWidth: 0, typography: 'subtitle1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
        </Box>
        <IconButton color="inherit" aria-label={labels.close} onClick={onClose}>
          <Icon name="close" size={22} />
        </IconButton>
      </Box>

      <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', bgcolor: 'common.black' }}>
        <Box
          component="video"
          ref={video}
          muted
          playsInline
          aria-hidden
          sx={{ width: '100%', height: '100%', objectFit: 'contain', display: camera === 'ready' ? 'block' : 'none' }}
        />
        {camera === 'starting' && (
          <Box role="status" sx={{ display: 'grid', justifyItems: 'center', gap: 1.5, color: 'grey.400' }}>
            <CircularProgress color="inherit" size={32} aria-hidden />
            <Box component="span" sx={{ typography: 'body2' }}>
              {labels.cameraStarting}
            </Box>
          </Box>
        )}
        {message && (
          <Box sx={{ display: 'grid', justifyItems: 'center', gap: 2, maxWidth: 360, px: 3, textAlign: 'center' }}>
            <Icon name="camera" size={40} />
            <Box component="p" role="alert" sx={{ m: 0, typography: 'body2' }}>
              {message}
            </Box>
            {camera !== 'missing' && (
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<Icon name="refresh" size={20} />}
                onClick={() => {
                  setCamera('starting');
                  setAttempt((n) => n + 1);
                }}
              >
                {labels.cameraRetry}
              </Button>
            )}
          </Box>
        )}
        {shotFailed && camera === 'ready' && (
          <Box
            role="alert"
            sx={{ position: 'absolute', left: 16, right: 16, bottom: 16, mx: 'auto', maxWidth: 360, p: 1.5, borderRadius: 1, bgcolor: 'grey.800', typography: 'body2', textAlign: 'center' }}
          >
            {labels.photoFailed}
          </Box>
        )}
      </Box>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          gap: 2,
          px: 2,
          pt: 2,
          pb: 'calc(16px + env(safe-area-inset-bottom, 0px))',
          borderTop: 1,
          borderColor: 'grey.800',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, typography: 'caption', color: 'grey.400' }}>
          <Icon name="map-pin" size={16} />
          <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
            {locationText}
          </Box>
        </Box>
        <IconButton
          aria-label={labels.takePhoto}
          disabled={camera !== 'ready' || busy}
          onClick={() => void shoot()}
          sx={(theme) => ({
            width: 72,
            height: 72,
            border: '4px solid',
            borderColor: 'common.white',
            color: 'common.white',
            bgcolor: 'grey.800',
            transition: theme.transitions.create(['transform', 'background-color'], { duration: 200 }),
            '&:hover': { bgcolor: 'grey.700' },
            '&:active': { transform: 'scale(0.94)' },
            '&.Mui-disabled': { borderColor: 'grey.700', color: 'grey.600' },
            '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.light', outlineOffset: 3 },
          })}
        >
          <Icon name="camera" size={30} />
        </IconButton>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          {withGallery && (
            <>
              <input
                ref={gallery}
                type="file"
                hidden
                aria-label={labels.chooseFromGallery}
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = '';
                  if (files.length) onGallery?.(files);
                }}
              />
              <IconButton color="inherit" aria-label={labels.chooseFromGallery} onClick={() => gallery.current?.click()}>
                <Icon name="gallery" size={24} />
              </IconButton>
            </>
          )}
        </Box>
      </Box>
      <Box role="status" aria-live="polite" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' }}>
        {/* a new node for each photo, so a screen reader says it every time */}
        {taken > 0 && <span key={taken}>{labels.photoTaken}</span>}
      </Box>
    </Box>
  );
}
