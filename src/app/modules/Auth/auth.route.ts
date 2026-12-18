import { Router } from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { AuthController } from './auth.controller';
import { loginLimiter } from './auth.rate-limiter';
import { AuthValidation } from './auth.validation';

const router = Router();

router.post(
  '/register',
  validateRequest(AuthValidation.RegisterSchema),
  AuthController.registerUser,
);

router.post(
  '/login',
  loginLimiter,
  validateRequest(AuthValidation.LoginSchema),
  AuthController.loginUser,
);

router.get('/me', auth(), AuthController.getMe);

export const AuthRoutes = router;
