import { Role } from '@prisma/client';
import { Router } from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { EventController } from './event.controller';
import { EventValidation } from './event.validation';

const router = Router();

router.get(
  '/',
  validateRequest(EventValidation.listEventsSchema),
  EventController.listEvents,
);

router.get(
  '/:id',
  validateRequest(EventValidation.getEventByIdSchema),
  EventController.getEventById,
);

router.post(
  '/',
  auth(Role.ORGANIZER, Role.ADMIN),
  validateRequest(EventValidation.createEventSchema),
  EventController.createEvent,
);

router.patch(
  '/:id',
  auth(Role.ORGANIZER, Role.ADMIN),
  validateRequest(EventValidation.updateEventSchema),
  EventController.updateEvent,
);

router.post(
  '/:id/cancel',
  auth(Role.ORGANIZER, Role.ADMIN),
  validateRequest(EventValidation.getEventByIdSchema),
  EventController.cancelEvent,
);

export const EventRoutes = router;
