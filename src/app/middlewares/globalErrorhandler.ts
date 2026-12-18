import { ErrorRequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import status from 'http-status';
import { ZodError } from 'zod';
import { TErrorSources } from '../globalTypes/error.type';
import config from '../config';
import handleZodError from '../errors/handleZodError';
import AppError from '../helpers/AppError';

const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let statusCode = status.INTERNAL_SERVER_ERROR as number;
  let message =
    config.node_env === 'development'
      ? err?.message || 'Internal Server Error'
      : 'Internal Server Error';
  let errorSources: TErrorSources = [
    {
      path: '',
      message,
    },
  ];

  if (err instanceof ZodError) {
    const simplifiedError = handleZodError(err);
    statusCode = simplifiedError.statusCode;
    message = simplifiedError.message;
    errorSources = simplifiedError.errorSources;
  } else if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    statusCode = status.BAD_REQUEST;
    message = 'Invalid JSON payload';
    errorSources = [{ path: '', message }];
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      statusCode = status.CONFLICT;
      message = 'Duplicate value violates unique constraint';
      errorSources = [{ path: '', message }];
    } else if (err.code === 'P2025') {
      statusCode = status.NOT_FOUND;
      message = 'Requested resource was not found';
      errorSources = [{ path: '', message }];
    }
  } else if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    errorSources = [{ path: '', message: err.message }];
  }

  res.status(statusCode).json({
    success: false,
    statusCode,
    message,
    errorSources,
    ...(config.node_env === 'development' ? { stack: err?.stack } : {}),
  });
};

export default globalErrorHandler;
