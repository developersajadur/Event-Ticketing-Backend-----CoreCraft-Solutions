import { Role } from '@prisma/client';
import { Router } from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { UserController } from './user.controller';
import { UserValidation } from './user.validation';

const router = Router();

router.post(
  '/register',
  validateRequest(UserValidation.createUserSchema),
  UserController.createUserIntoDb,
);

router.get(
  '/',
  auth(Role.ADMIN),
  validateRequest(UserValidation.listUsersSchema),
  UserController.getAllUsers,
);

router.patch(
  '/me',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  validateRequest(UserValidation.updateUserSchema),
  UserController.updateUserInDb,
);

router.get(
  '/me',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  UserController.getUserOwnDataById,
);

export const UserRoutes = router;
