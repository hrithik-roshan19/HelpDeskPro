import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { StructuredLogger } from './logger.ts';

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, 'bad_request', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, 'unauthorized', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Access denied for the requested branch or action') {
    super(403, 'forbidden', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'not_found', message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(409, 'conflict', message);
  }
}

export class NotImplementedParityError extends AppError {
  constructor(route: string) {
    super(501, 'not_implemented', `Endpoint ${route} is registered in the compatibility inventory and pending Phase 3 implementation`);
  }
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`No route registered for ${req.method} ${req.path}`));
};

export function createErrorHandler(logger: StructuredLogger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    if ((err as { status?: number; type?: string })?.type === 'entity.too.large' || (err as { status?: number })?.status === 413) {
      res.status(413).json({
        success: false,
        code: 'payload_too_large',
        error: 'Request payload exceeds maximum allowed size',
      });
      return;
    }
    if (err instanceof ZodError) {
      const details = err.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
      res.status(400).json({
        success: false,
        code: 'bad_request',
        error: details || 'Validation failed',
      });
      return;
    }
    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error('http_app_error', { method: req.method, path: req.path, statusCode: err.statusCode, code: err.code });
      }
      res.status(err.statusCode).json({
        success: false,
        code: err.code,
        error: err.message,
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }

    const isSyntaxError = err instanceof SyntaxError && 'body' in (err as unknown as Record<string, unknown>);
    if (isSyntaxError) {
      res.status(400).json({
        success: false,
        code: 'invalid_json',
        error: 'Invalid JSON request body',
      });
      return;
    }

    logger.error('http_unhandled_error', {
      method: req.method,
      path: req.path,
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });

    res.status(500).json({
      success: false,
      code: 'internal_error',
      error: 'Internal server error',
    });
  };
}
