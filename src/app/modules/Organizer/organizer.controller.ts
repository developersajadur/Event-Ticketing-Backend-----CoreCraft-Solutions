import status from 'http-status';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { OrganizerService } from './organizer.service';

const getOrganizerSummary = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await OrganizerService.getOrganizerSummary({
    id: req.user.id,
    role: req.user.role,
  });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Organizer summary fetched successfully',
    data: result,
  });
});

const getEventSummary = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await OrganizerService.getEventSummary(String(req.params.id), {
    id: req.user.id,
    role: req.user.role,
  });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Event summary fetched successfully',
    data: result,
  });
});

export const OrganizerController = {
  getOrganizerSummary,
  getEventSummary,
};
