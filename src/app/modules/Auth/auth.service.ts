import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import status from 'http-status';
import { Secret } from 'jsonwebtoken';
import config from '../../config';
import AppError from '../../helpers/AppError';
import { jwtHelpers } from '../../helpers/jwtHelpers';
import prisma from '../../shared/prisma';
import { ICreateUserInput, UserService } from '../User/user.service';
import withoutPassword from '../User/user.utils';
import { ILogin } from './auth.interface';

function issueTokens(user: { id: string; role: Role; email: string }) {
  const accessToken = jwtHelpers.createToken(
    {
      id: user.id,
      role: user.role,
      email: user.email,
      tokenType: 'access',
    },
    config.jwt_access_secret as Secret,
    config.jwt_access_expires_in,
  );

  const refreshToken = jwtHelpers.createToken(
    {
      id: user.id,
      role: user.role,
      email: user.email,
      tokenType: 'refresh',
    },
    config.jwt_refresh_secret as Secret,
    config.jwt_refresh_expires_in,
  );

  return { accessToken, refreshToken };
}

const registerUser = async (data: ICreateUserInput) => {
  const user = await UserService.createUserIntoDb(data);
  const { accessToken, refreshToken } = issueTokens(user);

  return {
    user,
    accessToken,
    refreshToken,
  };
};

const loginUser = async (data: ILogin) => {
  const userData = await prisma.user.findUnique({
    where: {
      email: data.email.toLowerCase(),
    },
  });

  if (!userData || userData.isDeleted) {
    throw new AppError(status.UNAUTHORIZED, 'Invalid email or password');
  }

  if (userData.isBlocked) {
    throw new AppError(status.FORBIDDEN, 'User is blocked!');
  }

  const isCorrectPassword = await bcrypt.compare(
    data.password,
    userData.password,
  );

  if (!isCorrectPassword) {
    throw new AppError(status.UNAUTHORIZED, 'Invalid email or password');
  }

  const { accessToken, refreshToken } = issueTokens(userData);

  return {
    accessToken,
    refreshToken,
    user: withoutPassword(userData),
  };
};

const refreshAccessToken = async (rawRefreshToken: string) => {
  const decoded = jwtHelpers.verifyToken(
    rawRefreshToken,
    config.jwt_refresh_secret as Secret,
  );

  if (decoded.tokenType !== 'refresh') {
    throw new AppError(status.UNAUTHORIZED, 'Invalid refresh token');
  }

  const userData = await prisma.user.findUnique({
    where: { id: decoded.id },
  });

  if (!userData || userData.isDeleted) {
    throw new AppError(status.UNAUTHORIZED, 'User not found');
  }

  if (userData.isBlocked) {
    throw new AppError(status.FORBIDDEN, 'User is blocked!');
  }

  const { accessToken, refreshToken } = issueTokens(userData);

  return {
    accessToken,
    refreshToken,
    user: withoutPassword(userData),
  };
};

export const AuthService = {
  registerUser,
  loginUser,
  refreshAccessToken,
};
