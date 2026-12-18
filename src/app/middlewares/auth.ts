import { Role } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import httpStatus from 'http-status';
import { Secret } from 'jsonwebtoken';
import config from '../config';
import { jwtHelpers } from '../helpers/jwtHelpers';
import prisma from '../shared/prisma';
import AppError from '../helpers/AppError';

export interface ITokenUser {
  email: string;
  role: Role;
  id: string;
  tokenType?: 'access' | 'refresh';
  iat?: number;
  exp?: number;
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && typeof authHeader === 'string') {
    const trimmed = authHeader.trim();
    if (/^bearer$/i.test(trimmed)) {
      return null;
    }
    if (/^bearer\s+/i.test(trimmed)) {
      const token = trimmed.replace(/^bearer\s+/i, '').trim();
      return token || null;
    }
    return trimmed || null;
  }

  if (req.cookies?.token && typeof req.cookies.token === 'string') {
    return req.cookies.token;
  }

  return null;
}

const auth = (...roles: Role[]) => {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = extractToken(req);
      if (!token) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'You are not authorized!');
      }

      const verifiedUser = jwtHelpers.verifyToken(
        token,
        config.jwt_access_secret as Secret,
      ) as ITokenUser;

      if (verifiedUser.tokenType !== 'access') {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid access token');
      }

      const user = await prisma.user.findUnique({
        where: { id: verifiedUser.id },
        select: {
          id: true,
          email: true,
          role: true,
          isBlocked: true,
          isDeleted: true,
        },
      });

      if (!user || user.isDeleted) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'User not found!');
      }

      if (user.isBlocked) {
        throw new AppError(httpStatus.FORBIDDEN, 'You are blocked!');
      }

      req.user = {
        id: user.id,
        email: user.email,
        role: user.role,
      };

      if (roles.length && !roles.includes(user.role)) {
        throw new AppError(httpStatus.FORBIDDEN, 'Forbidden!');
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

export default auth;
