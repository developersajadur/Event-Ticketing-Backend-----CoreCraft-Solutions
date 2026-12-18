import { Request } from 'express';
import status from 'http-status';
import config from '../config';
import { jwtHelpers } from './jwtHelpers';
import AppError from './AppError';
import { extractToken } from '../middlewares/auth';

export type TJwtPayload = {
  id: string;
  email: string;
  role: string;
  iat?: number;
  exp?: number;
};

export const tokenDecoder = (req: Request) => {
  const token = extractToken(req);
  if (!token) {
    throw new AppError(status.UNAUTHORIZED, 'You Are Not Authorized');
  }
  return jwtHelpers.verifyToken(token, config.jwt_access_secret);
};
