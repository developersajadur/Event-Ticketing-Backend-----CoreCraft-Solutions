import { Router } from 'express';
import { AuthRoutes } from '../modules/Auth/auth.route';
import { EventRoutes } from '../modules/Event/event.route';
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
];

moduleRoutes.forEach((item) => router.use(item.path, item.route));

export default router;
