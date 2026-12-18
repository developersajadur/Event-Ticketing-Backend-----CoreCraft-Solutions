import status from 'http-status';
import jwt, { Secret, SignOptions } from 'jsonwebtoken';
import AppError from './AppError';
import { Role } from '@prisma/client';

export interface CustomPayload {
  id: string;
  role: Role;
  email: string;
  tokenType?: 'access' | 'refresh';
}

const createToken = (
  payload: CustomPayload,
  secret: Secret,
  expiresIn: string | number | undefined,
): string => {
  if (!secret || typeof secret !== 'string') {
    throw new AppError(
      status.INTERNAL_SERVER_ERROR,
      'JWT Secret is missing or invalid',
    );
  }

  if (
    !expiresIn ||
    (typeof expiresIn !== 'string' && typeof expiresIn !== 'number')
  ) {
    throw new AppError(status.INTERNAL_SERVER_ERROR, 'JWT Expiry is invalid');
  }

  const signOptions: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
    algorithm: 'HS256',
  };

  try {
    return jwt.sign(payload, secret, signOptions);
  } catch (error) {
    console.error('Error creating token:', error);
    throw new AppError(status.INTERNAL_SERVER_ERROR, 'Failed to create JWT');
  }
};

// Verify token
const verifyToken = (token: string, secret: Secret): CustomPayload => {
  try {
    const decoded = jwt.verify(token, secret) as CustomPayload;
    if (!decoded.id) {
      throw new AppError(status.UNAUTHORIZED, 'Token missing essential fields');
    }
    return decoded;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    const err = error as Error;
    if (err.name === 'JsonWebTokenError') {
      throw new AppError(status.UNAUTHORIZED, 'Invalid token');
    } else if (err.name === 'TokenExpiredError') {
      throw new AppError(status.UNAUTHORIZED, 'Token expired');
    }

    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }
};

export const jwtHelpers = {
  createToken,
  verifyToken,
};
