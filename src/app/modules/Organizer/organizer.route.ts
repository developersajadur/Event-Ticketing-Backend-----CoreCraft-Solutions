import { Role } from '@prisma/client';
import { Router } from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { EventValidation } from '../Event/event.validation';
import { OrganizerController } from './organizer.controller';

const router = Router();

router.get(
  '/summary',
  auth(Role.ORGANIZER, Role.ADMIN),
  OrganizerController.getOrganizerSummary,
);

router.get(
  '/events/:id/summary',
  auth(Role.ORGANIZER, Role.ADMIN),
  validateRequest(EventValidation.getEventByIdSchema),
  OrganizerController.getEventSummary,
);

export const OrganizerRoutes = router;
