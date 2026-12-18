import { DiscountType } from '@prisma/client';

export interface ICreatePromoInput {
  code: string;
  eventId?: string;
  discountType: DiscountType;
  discountValue: number;
  maxUses: number;
  expiresAt?: string;
}

export interface IValidatePromoInput {
  code: string;
  eventId: string;
  tierId: string;
  quantity: number;
}
