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

const registerUser = async (data: ICreateUserInput) => {
  const user = await UserService.createUserIntoDb(data);

  const token = jwtHelpers.createToken(
    {
      id: user.id,
      role: user.role,
      email: user.email,
    },
    config.jwt_token_secret as Secret,
    config.jwt_token_expires_in,
  );

  return {
    user,
    token,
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

  const token = jwtHelpers.createToken(
    {
      id: userData.id,
      role: userData.role,
      email: userData.email,
    },
    config.jwt_token_secret as Secret,
    config.jwt_token_expires_in,
  );

  return {
    token,
    user: withoutPassword(userData),
  };
};

export const AuthService = {
  registerUser,
  loginUser,
};
