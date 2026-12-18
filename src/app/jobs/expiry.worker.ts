import { Worker } from 'bullmq';
import { BookingService } from '../modules/Booking/booking.service';
import { EXPIRY_QUEUE_NAME, ExpiryJobData } from './expiry.queue';
import { getBullConnectionOptions } from './redis';

export function startExpiryWorker(): Worker<ExpiryJobData> {
  const worker = new Worker<ExpiryJobData>(
    EXPIRY_QUEUE_NAME,
    async (job) => {
      await BookingService.expireBookingIfPending(job.data.bookingId);
    },
    {
      connection: getBullConnectionOptions(),
      concurrency: 10,
    },
  );

  worker.on('failed', (job, err) => {
    console.error(
      `Expiry job failed for booking ${job?.data?.bookingId}:`,
      err,
    );
  });

  worker.on('error', (err) => {
    console.error('Expiry worker error:', err.message);
  });

  return worker;
}

export function startExpirySweeper(intervalMs = 30_000): NodeJS.Timeout {
  void BookingService.sweepExpiredBookings().catch((err) => {
    console.error('Initial expiry sweep failed:', err);
  });

  const timer = setInterval(() => {
    void BookingService.sweepExpiredBookings().catch((err) => {
      console.error('Periodic expiry sweep failed:', err);
    });
  }, intervalMs);

  timer.unref();
  return timer;
}
