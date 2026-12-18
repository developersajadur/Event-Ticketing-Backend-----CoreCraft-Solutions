import { DiscountType } from '@prisma/client';
import { z } from 'zod';

const createPromoSchema = z.object({
  body: z
    .object({
      code: z
        .string()
        .trim()
        .min(2, 'Promo code must be at least 2 characters')
        .max(40)
        .transform((v) => v.toUpperCase()),
      eventId: z.string().uuid('Invalid event ID').optional(),
      discountType: z.nativeEnum(DiscountType),
      discountValue: z
        .number()
        .int()
        .positive('Discount value must be positive'),
      maxUses: z.number().int().positive('maxUses must be positive'),
      expiresAt: z.string().datetime().optional(),
    })
    .superRefine((data, ctx) => {
      if (
        data.discountType === DiscountType.PERCENT &&
        (data.discountValue < 1 || data.discountValue > 100)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['discountValue'],
          message: 'Percentage discount must be between 1 and 100',
        });
      }

      if (data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['expiresAt'],
          message: 'Promo expiry must be in the future',
        });
      }
    }),
});

const validatePromoSchema = z.object({
  body: z.object({
    code: z
      .string()
      .trim()
      .min(1, 'Promo code is required')
      .transform((v) => v.toUpperCase()),
    eventId: z.string().uuid('Invalid event ID'),
    tierId: z.string().uuid('Invalid tier ID'),
    quantity: z.number().int().positive('Quantity must be positive'),
  }),
});

export const PromoValidation = {
  createPromoSchema,
  validatePromoSchema,
};
