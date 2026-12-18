import status from 'http-status';
import AppError from '../../helpers/AppError';
import catchAsync from '../../helpers/catchAsync';
import sendResponse from '../../helpers/sendResponse';
import { PromoService } from './promo.service';

const createPromo = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await PromoService.createPromo(
    { id: req.user.id, role: req.user.role },
    req.body,
  );

  sendResponse(res, {
    statusCode: status.CREATED,
    success: true,
    message: 'Promo code created successfully',
    data: result,
  });
});

const listPromos = catchAsync(async (req, res) => {
  if (!req.user) {
    throw new AppError(status.UNAUTHORIZED, 'Unauthorized');
  }

  const result = await PromoService.listPromos({
    id: req.user.id,
    role: req.user.role,
  });

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Promo codes fetched successfully',
    data: result,
  });
});

const validatePromo = catchAsync(async (req, res) => {
  const result = await PromoService.validatePromoPreview(req.body);

  sendResponse(res, {
    statusCode: status.OK,
    success: true,
    message: 'Promo code is valid',
    data: result,
  });
});

export const PromoController = {
  createPromo,
  listPromos,
  validatePromo,
};
