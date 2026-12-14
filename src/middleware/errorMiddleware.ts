import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import type { ApiErrorEnvelope } from '@/types/api';
import { AppError } from '@/utils/errors';

function hasMongoDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

export function notFoundMiddleware(req: Request, res: Response): void {
  const envelope: ApiErrorEnvelope = {
    success: false,
    message: `Route ${req.method} ${req.originalUrl} not found`,
    errorCode: 'ROUTE_NOT_FOUND',
    timestamp: new Date().toISOString(),
  };
  res.status(404).json(envelope);
}

export function errorMiddleware(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof AppError) {
    const envelope: ApiErrorEnvelope = {
      success: false,
      message: error.message,
      errorCode: error.errorCode,
      ...(error.details !== undefined ? { details: error.details } : {}),
      timestamp: new Date().toISOString(),
    };
    res.status(error.statusCode).json(envelope);
    return;
  }

  if (hasMongoDuplicateKey(error)) {
    const envelope: ApiErrorEnvelope = {
      success: false,
      message: 'A record with the same unique identifier already exists',
      errorCode: 'DUPLICATE_RECORD',
      timestamp: new Date().toISOString(),
    };
    res.status(409).json(envelope);
    return;
  }

  if (error instanceof mongoose.Error.CastError) {
    const envelope: ApiErrorEnvelope = {
      success: false,
      message: `Invalid identifier format for ${error.path}`,
      errorCode: 'INVALID_IDENTIFIER',
      timestamp: new Date().toISOString(),
    };
    res.status(400).json(envelope);
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    const envelope: ApiErrorEnvelope = {
      success: false,
      message: error.message,
      errorCode: 'DATABASE_VALIDATION_ERROR',
      timestamp: new Date().toISOString(),
    };
    res.status(400).json(envelope);
    return;
  }

  logger.error(
    { err: error, method: req.method, path: req.originalUrl },
    'Unhandled backend error'
  );

  const envelope: ApiErrorEnvelope = {
    success: false,
    message:
      env.NODE_ENV === 'production'
        ? 'Internal server error'
        : error instanceof Error
          ? error.message
          : 'Internal server error',
    errorCode: 'INTERNAL_SERVER_ERROR',
    timestamp: new Date().toISOString(),
  };
  res.status(500).json(envelope);
}
