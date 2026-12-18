import { Queue } from 'bullmq';
import { getBullConnectionOptions } from './redis';

export const EXPIRY_QUEUE_NAME = 'reservation-expiry';

export interface ExpiryJobData {
  bookingId: string;
}

let expiryQueue: Queue<ExpiryJobData> | null = null;

export function getExpiryQueue(): Queue<ExpiryJobData> {
  if (!expiryQueue) {
    expiryQueue = new Queue<ExpiryJobData>(EXPIRY_QUEUE_NAME, {
      connection: getBullConnectionOptions(),
      defaultJobOptions: {
        removeOnComplete: true,
        removeOnFail: 100,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
      },
    });
    expiryQueue.on('error', (err) => {
      console.error('Expiry queue error:', err.message);
    });
  }
  return expiryQueue;
}

export async function scheduleBookingExpiry(
  bookingId: string,
  delayMs: number,
): Promise<void> {
  const queue = getExpiryQueue();
  await queue.add(
    'expire-booking',
    { bookingId },
    {
      delay: Math.max(0, delayMs),
      jobId: `expire-${bookingId}`,
    },
  );
}

export async function closeExpiryQueue(): Promise<void> {
  if (expiryQueue) {
    await expiryQueue.close().catch(() => undefined);
    expiryQueue = null;
  }
}
