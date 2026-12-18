export interface ICreateBookingInput {
  eventId: string;
  tierId: string;
  quantity: number;
  promoCode?: string;
}

export interface IRefundBookingInput {
  reason?: string;
}
