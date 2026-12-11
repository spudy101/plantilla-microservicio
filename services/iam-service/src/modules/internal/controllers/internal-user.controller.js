// services/iam-service/src/modules/internal/controllers/internal-user.controller.js

const ApiResponse = require('@plantilla/shared/utils/app-response.util');
const { asyncHandler } = require('@plantilla/shared/middlewares/error.middleware');
const InternalUserService = require('../services/internal-user.service');

class InternalUserController {
  /** GET /internal/v1/users/:userId — contacto del usuario para otros servicios. */
  getContact = asyncHandler(async (req, res) => {
    const contact = await InternalUserService.getContact(req.params.userId, req.sourceService ?? null);
    return ApiResponse.success(res, 'Usuario obtenido', contact);
  });
}

module.exports = new InternalUserController();
