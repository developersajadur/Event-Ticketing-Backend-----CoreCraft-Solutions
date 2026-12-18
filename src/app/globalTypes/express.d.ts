import { ITokenUser } from '../middlewares/auth';

declare global {
  namespace Express {
    interface Request {
      user?: ITokenUser;
    }
  }
}

export {};
