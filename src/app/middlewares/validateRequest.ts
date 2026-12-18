import { Request, Response, NextFunction } from 'express';
import { AnyZodObject } from 'zod';
import catchAsync from '../helpers/catchAsync';

const validateRequest = (schema: AnyZodObject) => {
  return catchAsync(
    async (req: Request, _res: Response, next: NextFunction) => {
      const parsed = await schema.parseAsync({
        body: req.body,
        params: req.params,
        query: req.query,
        cookies: req.cookies,
      });

      if (parsed.body !== undefined) {
        req.body = parsed.body;
      }
      if (parsed.params !== undefined) {
        req.params = parsed.params;
      }
      if (parsed.query !== undefined) {
        req.query = parsed.query;
      }

      next();
    },
  );
};

export default validateRequest;
