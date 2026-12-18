import { Response } from 'express';
import status from 'http-status';
import config from '../../config';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { UserService } from '../User/user.service';
import { AuthService } from './auth.service';

const REFRESH_COOKIE_NAME = 'refreshToken';

function setRefreshCookie(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    secure: config.node_env === 'production',
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    secure: config.node_env === 'production',
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth',
  });
}

const registerUser = catchAsync(async (req, res) => {
  const result = await AuthService.registerUser(req.body);
  setRefreshCookie(res, result.refreshToken);

  sendResponse(res, {
    success: true,
    statusCode: status.CREATED,
    message: 'User registered successfully',
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
});

const loginUser = catchAsync(async (req, res) => {
  const result = await AuthService.loginUser(req.body);
  setRefreshCookie(res, result.refreshToken);

  sendResponse(res, {
    success: true,
    statusCode: status.OK,
    message: 'Logged in successfully',
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
});

const refreshToken = catchAsync(async (req, res) => {
  const tokenFromCookie = req.cookies?.[REFRESH_COOKIE_NAME];
  const tokenFromBody = req.body?.refreshToken;
  const rawToken =
    typeof tokenFromCookie === 'string' && tokenFromCookie
      ? tokenFromCookie
      : typeof tokenFromBody === 'string' && tokenFromBody
        ? tokenFromBody
        : null;

  if (!rawToken) {
    throw new AppError(status.UNAUTHORIZED, 'Refresh token is missing');
  }

  const result = await AuthService.refreshAccessToken(rawToken);
  setRefreshCookie(res, result.refreshToken);

  sendResponse(res, {
    success: true,
    statusCode: status.OK,
    message: 'Access token refreshed successfully',
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
});

const logoutUser = catchAsync(async (_req, res) => {
  clearRefreshCookie(res);

  sendResponse(res, {
    success: true,
    statusCode: status.OK,
    message: 'Logged out successfully',
    data: null,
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
  refreshToken,
  logoutUser,
  getMe,
};
