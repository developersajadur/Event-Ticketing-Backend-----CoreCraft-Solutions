import { TicketTierName } from '@prisma/client';
import { z } from 'zod';

const tierSchema = z.object({
  name: z.nativeEnum(TicketTierName),
  priceCents: z.number().int().min(0, 'Price must be non-negative'),
  capacity: z.number().int().positive('Tier capacity must be positive'),
});

const createEventSchema = z.object({
  body: z
    .object({
      title: z.string().trim().min(1, 'Title is required').max(150),
      description: z.string().trim().max(2000).optional().default(''),
      venue: z.string().trim().min(1, 'Venue is required').max(200),
      venueCapacity: z
        .number()
        .int()
        .positive('Venue capacity must be positive'),
      startsAt: z.string().datetime('startsAt must be a valid ISO datetime'),
      tiers: z.array(tierSchema).min(1, 'At least one ticket tier is required'),
    })
    .superRefine((data, ctx) => {
      const seenNames = new Set<string>();
      let totalTierCapacity = 0;

      for (const tier of data.tiers) {
        if (seenNames.has(tier.name)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['tiers'],
            message: `Duplicate ticket tier name: ${tier.name}`,
          });
        }
        seenNames.add(tier.name);
        totalTierCapacity += tier.capacity;
      }

      if (totalTierCapacity > data.venueCapacity) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['tiers'],
          message: `Sum of tier capacities (${totalTierCapacity}) exceeds venueCapacity (${data.venueCapacity})`,
        });
      }

      if (new Date(data.startsAt).getTime() <= Date.now()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startsAt'],
          message: 'Event start time must be in the future',
        });
      }
    }),
});

const updateEventSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid event ID'),
  }),
  body: z.object({
    title: z.string().trim().min(1).max(150).optional(),
    description: z.string().trim().max(2000).optional(),
    venue: z.string().trim().min(1).max(200).optional(),
    venueCapacity: z.number().int().positive().optional(),
    startsAt: z.string().datetime().optional(),
  }),
});

const getEventByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid event ID'),
  }),
});

const listEventsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().positive().max(100).optional().default(20),
    search: z.string().trim().optional().default(''),
    includeCancelled: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
  }),
});

export const EventValidation = {
  createEventSchema,
  updateEventSchema,
  getEventByIdSchema,
  listEventsSchema,
};
