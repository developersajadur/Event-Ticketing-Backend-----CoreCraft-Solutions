import { Role, User } from '@prisma/client';
import status from 'http-status';
import { PrismaQueryBuilder } from '../../builders/PrismaQueryBuilder';
import AppError from '../../helpers/AppError';
import { hashPassword } from '../../helpers/password';
import prisma from '../../shared/prisma';
import withoutPassword from './user.utils';

export interface ICreateUserInput {
  name: string;
  email: string;
  password: string;
}

export interface IUpdateUserInput {
  name?: string;
}

const createUserIntoDb = async (payload: ICreateUserInput) => {
  const isExistUser = await prisma.user.findUnique({
    where: {
      email: payload.email.toLowerCase(),
    },
  });

  if (isExistUser) {
    throw new AppError(status.CONFLICT, 'User with this email already exists');
  }

  const hashedPassword = await hashPassword(payload.password);

  const result = await prisma.user.create({
    data: {
      name: payload.name.trim(),
      email: payload.email.toLowerCase(),
      password: hashedPassword,
      role: Role.BUYER,
    },
  });

  return withoutPassword(result);
};

const updateUserInDb = async (userId: string, payload: IUpdateUserInput) => {
  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(payload.name !== undefined ? { name: payload.name.trim() } : {}),
    },
  });

  return withoutPassword(updatedUser);
};

const getUserOwnDataById = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || user.isDeleted) {
    throw new AppError(status.NOT_FOUND, 'User not found');
  }
  if (user.isBlocked) {
    throw new AppError(status.FORBIDDEN, 'User is blocked');
  }

  return withoutPassword(user);
};

const getAllUsersFromDb = async (query: {
  page?: number;
  limit?: number;
  search?: string;
}) => {
  const result = await PrismaQueryBuilder<User>({
    model: prisma.user,
    searchFields: ['name', 'email'],
    search: query.search ?? '',
    page: query.page ?? 1,
    limit: query.limit ?? 20,
    softDelete: true,
  });

  return {
    meta: result.meta,
    data: result.data.map(withoutPassword),
  };
};

export const UserService = {
  createUserIntoDb,
  updateUserInDb,
  getUserOwnDataById,
  getAllUsersFromDb,
};
