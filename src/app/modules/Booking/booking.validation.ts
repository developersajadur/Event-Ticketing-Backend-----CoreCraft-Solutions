import { z } from 'zod';

const createBookingSchema = z.object({
  body: z.object({
    eventId: z.string().uuid('Invalid event ID'),
    tierId: z.string().uuid('Invalid tier ID'),
    quantity: z
      .number()
      .int('Quantity must be an integer')
      .positive('Quantity must be at least 1')
      .max(20, 'Maximum 20 tickets per reservation'),
    promoCode: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .transform((v) => v.toUpperCase())
      .optional(),
  }),
});

const bookingIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid booking ID'),
  }),
});

const refundBookingSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid booking ID'),
  }),
  body: z
    .object({
      reason: z.string().trim().max(500).optional(),
    })
    .optional()
    .default({}),
});

export const BookingValidation = {
  createBookingSchema,
  bookingIdParamSchema,
  refundBookingSchema,
};
