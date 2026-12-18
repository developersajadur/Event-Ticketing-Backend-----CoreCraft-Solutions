import { Router } from 'express';
import { AuthRoutes } from '../modules/Auth/auth.route';
import { BookingRoutes } from '../modules/Booking/booking.route';
import { EventRoutes } from '../modules/Event/event.route';
import { OrganizerRoutes } from '../modules/Organizer/organizer.route';
import { PromoRoutes } from '../modules/Promo/promo.route';
import { UserRoutes } from '../modules/User/user.route';

const router = Router();

const moduleRoutes = [
  {
    path: '/auth',
    route: AuthRoutes,
  },
  {
    path: '/users',
    route: UserRoutes,
  },
  {
    path: '/events',
    route: EventRoutes,
  },
  {
    path: '/promos',
    route: PromoRoutes,
  },
  {
    path: '/bookings',
    route: BookingRoutes,
  },
  {
    path: '/organizer',
    route: OrganizerRoutes,
  },
];

moduleRoutes.forEach((item) => router.use(item.path, item.route));

export default router;
