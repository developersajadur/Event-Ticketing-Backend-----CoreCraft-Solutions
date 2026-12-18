import status from 'http-status';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { EventService } from './event.service';

const createEvent = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await EventService.createEvent(req.user.id, req.body);

  sendResponse(res, {
    statusCode: status.CREATED,
    success: true,
    message: 'Event created successfully',
    data: result,
  });
});

const listEvents = catchAsync(async (req, res) => {
  const result = await EventService.listEvents({
    page: Number(req.query.page) || 1,
    limit: Number(req.query.limit) || 20,
    search: typeof req.query.search === 'string' ? req.query.search : '',
    includeCancelled: Boolean(req.query.includeCancelled),
  });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Events fetched successfully',
    meta: result.meta,
    data: result.data,
  });
});

const getEventById = catchAsync(async (req, res) => {
  const result = await EventService.getEventById(String(req.params.id));

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Event fetched successfully',
    data: result,
  });
});

const updateEvent = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await EventService.updateEvent(
    String(req.params.id),
    { id: req.user.id, role: req.user.role },
    req.body,
  );

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Event updated successfully',
    data: result,
  });
});

const cancelEvent = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await EventService.cancelEvent(String(req.params.id), {
    id: req.user.id,
    role: req.user.role,
  });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Event cancelled and confirmed bookings refunded',
    data: result,
  });
});

export const EventController = {
  createEvent,
  listEvents,
  getEventById,
  updateEvent,
  cancelEvent,
};
