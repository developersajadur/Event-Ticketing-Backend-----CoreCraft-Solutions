import { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import status from 'http-status';
import config from '../config';

export const appLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  skip: () => config.node_env === 'test',
  handler: (_req: Request, res: Response) => {
    res.status(status.TOO_MANY_REQUESTS).json({
      success: false,
      statusCode: status.TOO_MANY_REQUESTS,
      message: 'Too many requests from this IP. Please try again shortly.',
    });
  },
});
