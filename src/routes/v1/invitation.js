const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { checkSubscriptionLimit } = require('../../middlewares/checkSubscriptionLimitMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');
const {
  sendInvitation,
  listInvitations,
  resendInvitation,
  cancelInvitation
} = require('../../controllers/invitationController');

const router = express.Router();

router.post('/',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.invitations.create.code),
  checkSubscriptionLimit('user_invitation'),
  sendInvitation
);

router.get('/',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.invitations.read.code),
  listInvitations
);

router.post('/:id/resend',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.invitations.resend.code),
  resendInvitation
);

router.delete('/:id',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.invitations.delete.code),
  cancelInvitation
);

module.exports = router;