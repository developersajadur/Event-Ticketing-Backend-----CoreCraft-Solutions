import { TicketTierName } from '@prisma/client';

export interface ICreateTierInput {
  name: TicketTierName;
  priceCents: number;
  capacity: number;
}

export interface ICreateEventInput {
  title: string;
  description?: string;
  venue: string;
  venueCapacity: number;
  startsAt: string;
  tiers: ICreateTierInput[];
}

export interface IUpdateEventInput {
  title?: string;
  description?: string;
  venue?: string;
  venueCapacity?: number;
  startsAt?: string;
}

export interface IListEventsQuery {
  page?: number;
  limit?: number;
  search?: string;
  includeCancelled?: boolean;
}
