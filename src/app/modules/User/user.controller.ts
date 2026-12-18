import status from 'http-status';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { UserService } from './user.service';

const createUserIntoDb = catchAsync(async (req, res) => {
  const result = await UserService.createUserIntoDb(req.body);
  sendResponse(res, {
    statusCode: status.CREATED,
    success: true,
    message: 'User Created Successfully',
    data: result,
  });
});

const updateUserInDb = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await UserService.updateUserInDb(req.user.id, req.body);

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'User updated successfully',
    data: result,
  });
});

const getUserOwnDataById = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await UserService.getUserOwnDataById(req.user.id);

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'User fetched successfully',
    data: result,
  });
});

const getAllUsers = catchAsync(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const search = typeof req.query.search === 'string' ? req.query.search : '';

  const result = await UserService.getAllUsersFromDb({ page, limit, search });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Users fetched successfully',
    meta: result.meta,
    data: result.data,
  });
});

export const UserController = {
  createUserIntoDb,
  updateUserInDb,
  getUserOwnDataById,
  getAllUsers,
};
