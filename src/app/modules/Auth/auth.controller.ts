import status from 'http-status';
import config from '../../config';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { UserService } from '../User/user.service';
import { AuthService } from './auth.service';

const registerUser = catchAsync(async (req, res) => {
  const result = await AuthService.registerUser(req.body);

  sendResponse(res, {
    success: true,
    statusCode: status.CREATED,
    message: 'User registered successfully',
    data: result,
  });
});

const loginUser = catchAsync(async (req, res) => {
  const result = await AuthService.loginUser(req.body);

  res.cookie('token', result.token, {
    secure: config.node_env === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });

  sendResponse(res, {
    success: true,
    statusCode: status.OK,
    message: 'Logged in successfully',
    data: result,
  });
});

const getMe = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const user = await UserService.getUserOwnDataById(req.user.id);

  sendResponse(res, {
    success: true,
    statusCode: status.OK,
    message: 'Authenticated user fetched successfully',
    data: user,
  });
});

export const AuthController = {
  registerUser,
  loginUser,
  getMe,
};
