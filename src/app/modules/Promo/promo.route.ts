import { Role } from '@prisma/client';
import { Router } from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { PromoController } from './promo.controller';
import { PromoValidation } from './promo.validation';

const router = Router();

router.post(
  '/',
  auth(Role.ORGANIZER, Role.ADMIN),
  validateRequest(PromoValidation.createPromoSchema),
  PromoController.createPromo,
);

router.get('/', auth(Role.ORGANIZER, Role.ADMIN), PromoController.listPromos);

router.post(
  '/validate',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  validateRequest(PromoValidation.validatePromoSchema),
  PromoController.validatePromo,
);

export const PromoRoutes = router;
