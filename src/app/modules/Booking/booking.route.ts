import { Role } from '@prisma/client';
import { Router } from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { BookingController } from './booking.controller';
import { BookingValidation } from './booking.validation';

const router = Router();

router.get(
  '/me',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  BookingController.getMyBookings,
);

router.post(
  '/',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  validateRequest(BookingValidation.createBookingSchema),
  BookingController.createBooking,
);

router.post(
  '/:id/confirm',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  validateRequest(BookingValidation.bookingIdParamSchema),
  BookingController.confirmBooking,
);

router.post(
  '/:id/cancel',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  validateRequest(BookingValidation.bookingIdParamSchema),
  BookingController.cancelBooking,
);

router.post(
  '/:id/refund',
  auth(Role.BUYER, Role.ORGANIZER, Role.ADMIN),
  validateRequest(BookingValidation.refundBookingSchema),
  BookingController.refundBooking,
);

export const BookingRoutes = router;
