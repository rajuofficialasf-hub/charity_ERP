import { PHOTO_MAX_BYTES } from '@css/shared/registration';
import { maxSizeOf, UPLOAD_RULES } from '@css/shared/files';
import express, { type RequestHandler } from 'express';
import { ApiError } from '../i18n/api-error.js';

/**
 * A raw body of these types up to the limit, for one route only, so the JSON limit of every other
 * route stays small. A larger body answers 413 `file.too_large`; another type leaves no body, and
 * the route's own check answers it.
 */
export function rawBody(type: string | string[], limit: number): RequestHandler {
  const raw = express.raw({ type, limit });
  return (req, res, next) => {
    raw(req, res, (error?: unknown) => {
      if ((error as { type?: string } | undefined)?.type === 'entity.too.large')
        return next(new ApiError('file.too_large', 413));
      next(error);
    });
  };
}

const PHOTO_TYPES = ['image/jpeg', 'image/png'];

/**
 * The raw photo body of the upload routes only: JPEG or PNG headers, at most 2 MB. Any other type
 * leaves no body and the service answers 415 after the magic-byte check.
 */
export const photoBody = rawBody(PHOTO_TYPES, PHOTO_MAX_BYTES);

/** The raw photo body of the public form's photo route: the form photo kind's size, JPEG or PNG. */
export const formPhotoBody = rawBody(PHOTO_TYPES, maxSizeOf('form_photo', 'image/jpeg') ?? 0);

/** The raw photo body of a problem report: the report photo kind's size, JPEG or PNG. */
export const reportPhotoBody = rawBody(
  PHOTO_TYPES,
  maxSizeOf('problem_report_photo', 'image/jpeg') ?? 0,
);

/**
 * The raw body of one part of a chunked upload: at most 256 KB of bytes, whatever they are (the
 * type is decided from the joined file at finalize).
 */
export const partBody = rawBody('application/octet-stream', UPLOAD_RULES.partSize);
