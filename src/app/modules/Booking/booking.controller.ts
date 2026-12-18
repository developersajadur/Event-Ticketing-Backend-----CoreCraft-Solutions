import status from 'http-status';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { BookingService } from './booking.service';

const createBooking = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await BookingService.createBooking(req.user.id, req.body);

  sendResponse(res, {
    statusCode: status.CREATED,
    success: true,
    message: 'Seats reserved successfully. Complete payment before expiry.',
    data: result,
  });
});

const confirmBooking = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await BookingService.confirmBooking(String(req.params.id), {
    id: req.user.id,
    role: req.user.role,
  });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Booking confirmed successfully',
    data: result,
  });
});

const cancelBooking = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await BookingService.cancelPendingBooking(
    String(req.params.id),
    {
      id: req.user.id,
      role: req.user.role,
    },
  );

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Reservation cancelled and seats released',
    data: result,
  });
});

const getMyBookings = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await BookingService.getMyBookings(req.user.id);

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Bookings fetched successfully',
    data: result,
  });
});

const refundBooking = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await BookingService.refundBooking(
    String(req.params.id),
    { id: req.user.id, role: req.user.role },
    req.body?.reason,
  );

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Booking refunded successfully',
    data: result,
  });
});

export const BookingController = {
  createBooking,
  confirmBooking,
  cancelBooking,
  refundBooking,
  getMyBookings,
};
