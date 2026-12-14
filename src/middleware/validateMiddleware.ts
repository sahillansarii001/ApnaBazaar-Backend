import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { BadRequestError } from '@/utils/errors';

export function validateBody<TSchema extends ZodTypeAny>(schema: TSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        next(
          new BadRequestError(
            error.issues[0]?.message ?? 'Invalid request payload',
            'VALIDATION_ERROR',
            error.issues
          )
        );
        return;
      }
      next(error);
    }
  };
}

export function validateQuery<TSchema extends ZodTypeAny>(schema: TSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      req.query = schema.parse(req.query);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        next(
          new BadRequestError(
            error.issues[0]?.message ?? 'Invalid query parameters',
            'VALIDATION_ERROR',
            error.issues
          )
        );
        return;
      }
      next(error);
    }
  };
}
