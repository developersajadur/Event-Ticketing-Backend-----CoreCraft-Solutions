import { z } from 'zod';

export const RoleEnum = z.enum(['BUYER', 'ORGANIZER', 'ADMIN']);

const createUserSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name is required').max(100),
    email: z.string().trim().email('Invalid email address').toLowerCase(),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(100),
  }),
});

const updateUserSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name is required').max(100).optional(),
  }),
});

const listUsersSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    search: z.string().trim().optional().default(''),
  }),
});

export const UserValidation = {
  createUserSchema,
  updateUserSchema,
  listUsersSchema,
};
