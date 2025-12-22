const { Server } = require('socket.io');

let ioInstance = null;

const DEFAULT_ALLOWED_ORIGINS = [
  'http://13.203.155.124:3000',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:8080',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5500',
  'https://unpampered-marg-unmet.ngrok-free.dev'
];

/**
 * Initialize Socket.IO with shared, common notification channels.
 * - Joins clients to `tenant:<tenantId>` and `user:<userId>` rooms on demand
 * - Exposes helper emitters for comments, messaging, and post lifecycle events
 */
function initWebsocket(server, options = {}) {
  if (ioInstance) return ioInstance;

  const allowedOrigins = options.allowedOrigins || DEFAULT_ALLOWED_ORIGINS;

  const io = new Server(server, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (
          allowedOrigins.includes(origin) ||
          origin.includes('localhost') ||
          origin.includes('127.0.0.1')
        ) {
          return callback(null, true);
        }
        // Allow any origin for now (aligning with app.js CORS behavior)
        return callback(null, true);
      },
      methods: ['GET', 'POST'],
      credentials: false
    }
  });

  io.on('connection', (socket) => {
    // Client should emit 'join' with identifiers to subscribe to rooms
    socket.on('join', ({ tenantId, userId }) => {
      if (tenantId) socket.join(`tenant:${tenantId}`);
      if (userId) socket.join(`user:${userId}`);
    });

    socket.on('leave', ({ tenantId, userId }) => {
      if (tenantId) socket.leave(`tenant:${tenantId}`);
      if (userId) socket.leave(`user:${userId}`);
    });

    socket.on('disconnect', () => {
      // No-op for now; hooks available for future audit/logging.
    });
  });

  ioInstance = io;
  return ioInstance;
}

function getIO() {
  if (!ioInstance) {
    throw new Error('Websocket not initialized. Call initWebsocket(server) first.');
  }
  return ioInstance;
}

// Helper: emit to tenant and optionally specific users
function emitToTenant(tenantId, event, payload) {
  getIO().to(`tenant:${tenantId}`).emit(event, payload);
}

function emitToUser(userId, event, payload) {
  getIO().to(`user:${userId}`).emit(event, payload);
}

// Domain-specific helpers
async function notifyCommentCreated({ tenantId, postId, comment, mentions = [] }) {
  const event = 'comment:created';
  const payload = { postId, comment };
  emitToTenant(tenantId, event, payload);

  // Persist tenant-wide notification
  try {
    const { Notification } = require('../../models');
    await Notification.create({
      tenant_id: tenantId,
      user_id: null,
      post_id: postId,
      type: event,
      message: `New comment on post ${postId}`,
      payload: payload
    });
  } catch (err) {
    // Silently log; do not block websocket
    console.warn('[Notifications] Failed to persist tenant notification:', err.message);
  }

  // Notify mentioned users individually, if provided
  const userIds = Array.isArray(mentions)
    ? mentions
        .map((m) => {
          if (typeof m === 'number') return m;
          if (typeof m === 'string') return Number(m);
          if (m && typeof m === 'object') {
            return m.user_id || m.id || m.userId;
          }
          return null;
        })
        .filter((id) => typeof id === 'number' && !Number.isNaN(id))
    : [];

  for (const uid of userIds) {
    emitToUser(uid, event, payload);
    // Persist user-targeted notifications
    try {
      const { Notification } = require('../../models');
      await Notification.create({
        tenant_id: tenantId,
        user_id: uid,
        post_id: postId,
        type: event,
        message: `You were mentioned in a comment on post ${postId}`,
        payload: payload
      });
    } catch (err) {
      console.warn('[Notifications] Failed to persist user notification:', err.message);
    }
  }
}

async function notifyPostStatusChanged({ tenantId, postId, previousStatus, nextStatus }) {
  emitToTenant(tenantId, 'post:status_changed', {
    postId,
    previousStatus,
    nextStatus
  });
  try {
    const { Notification } = require('../../models');
    await Notification.create({
      tenant_id: tenantId,
      user_id: null,
      post_id: postId,
      type: 'post:status_changed',
      message: `Post ${postId} status changed from ${previousStatus} to ${nextStatus}`,
      payload: { postId, previousStatus, nextStatus }
    });
  } catch (err) {
    console.warn('[Notifications] Failed to persist status_changed notification:', err.message);
  }
}

async function notifyPostScheduled({ tenantId, postId, scheduledTime }) {
  emitToTenant(tenantId, 'post:scheduled', {
    postId,
    scheduledTime
  });
  try {
    const { Notification } = require('../../models');
    await Notification.create({
      tenant_id: tenantId,
      user_id: null,
      post_id: postId,
      type: 'post:scheduled',
      message: `Post ${postId} scheduled`,
      payload: { postId, scheduledTime }
    });
  } catch (err) {
    console.warn('[Notifications] Failed to persist scheduled notification:', err.message);
  }
}

async function notifyMessage({ tenantId, message, meta }) {
  emitToTenant(tenantId, 'message', { message, meta });
  try {
    const { Notification } = require('../../models');
    await Notification.create({
      tenant_id: tenantId,
      user_id: null,
      type: 'message',
      message,
      payload: { meta }
    });
  } catch (err) {
    console.warn('[Notifications] Failed to persist message notification:', err.message);
  }
}

// Approval workflow: notify when approval is requested
async function notifyApprovalRequested({ tenantId, postId, requestedBy, approverIds = [], adminIds = [] }) {
  const payload = { postId, requestedBy, approverIds, adminIds };
  emitToTenant(tenantId, 'post:approval_requested', payload);
  // Target approvers/admins directly as well for stronger delivery
  const uniqueTargets = Array.from(new Set([...(approverIds || []), ...(adminIds || [])]));
  for (const uid of uniqueTargets) {
    if (uid) emitToUser(uid, 'post:approval_requested', payload);
    try {
      const { Notification } = require('../../models');
      await Notification.create({
        tenant_id: tenantId,
        user_id: uid,
        post_id: postId,
        type: 'post:approval_requested',
        message: `Approval requested for post ${postId}`,
        payload
      });
    } catch (err) {
      console.warn('[Notifications] Failed to persist approval notification:', err.message);
    }
  }
  if (requestedBy) emitToUser(requestedBy, 'post:approval_requested', payload);
  if (requestedBy) {
    try {
      const { Notification } = require('../../models');
      await Notification.create({
        tenant_id: tenantId,
        user_id: requestedBy,
        post_id: postId,
        type: 'post:approval_requested',
        message: `You requested approval for post ${postId}`,
        payload
      });
    } catch (err) {
      console.warn('[Notifications] Failed to persist requester notification:', err.message);
    }
  }
}

module.exports = {
  initWebsocket,
  getIO,
  emitToTenant,
  emitToUser,
  notifyCommentCreated,
  notifyPostStatusChanged,
  notifyPostScheduled,
  notifyMessage,
  notifyApprovalRequested
};