const { Op } = require('sequelize');
const sequelize = require('../../../config/database');
const {
  Post,
  PostAttachment,
  PostAssignment,
  Comment,
  PostChangeLog,
  ScheduledPost,
  User,
  Tenant,
  Role,
  UserRole
} = require('../../../models');
const {
  POST_STATUSES,
  POST_ACTIONS,
  STATUS_TRANSITIONS
} = require('../constants');
const {
  buildPostListQuery,
  buildSearchWhere
} = require('../helpers/paginationHelper');
const { buildCommentTree } = require('../helpers/commentTree');
const { deleteFile } = require('../../../utils/fileUpload');
const {
  notifyCommentCreated,
  notifyPostStatusChanged,
  notifyPostScheduled,
  notifyApprovalRequested
} = require('../../notifications/websocket');
const { sendApprovalRequestEmail, getFrontendUrl } = require('../../../utils/emailService');

const TRACKED_FIELDS = [
  'post_name',
  'post_type',
  'content_type',
  'description',
  'platforms',
  'status',
  'scheduled_time'
];

const serializeValue = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (Array.isArray(value) || typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
};

const createHttpError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const logChanges = async (postId, tenantId, changedBy, changes, transaction) => {
  if (!changes || !changes.length) {
    return;
  }

  await PostChangeLog.bulkCreate(
    changes.map(({ field, oldValue, newValue }) => ({
      tenant_id: tenantId,
      post_id: postId,
      changed_by: changedBy,
      field_name: field,
      old_value: serializeValue(oldValue),
      new_value: serializeValue(newValue),
      changed_at: new Date()
    })),
    { transaction }
  );
};

const computeDifferences = (post, payload) => {
  const changes = [];
  TRACKED_FIELDS.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      const previous = post[field];
      const next = payload[field];
      const normalizedPrev =
        previous && typeof previous === 'object' ? JSON.stringify(previous) : previous;
      const normalizedNext =
        next && typeof next === 'object' ? JSON.stringify(next) : next;
      if (normalizedPrev !== normalizedNext) {
        changes.push({
          field,
          oldValue: previous,
          newValue: next
        });
      }
    }
  });
  return changes;
};

const ensurePost = async (postId, tenantId, transaction) => {
  const post = await Post.findOne({
    where: { post_id: postId, tenant_id: tenantId },
    transaction
  });
  if (!post) {
    throw createHttpError('Post not found', 404);
  }
  return post;
};

const listPosts = async (query, tenantId) => {
  const { filters, order, limit, offset, page, searchTerm } = buildPostListQuery(
    query,
    tenantId
  );

  if (searchTerm) {
    const searchCondition = {
      [Op.or]: [
        { post_name: { [Op.iLike]: `%${searchTerm}%` } },
        { description: { [Op.iLike]: `%${searchTerm}%` } }
      ]
    };
    if (filters[Op.and]) {
      filters[Op.and].push(searchCondition);
    } else {
      filters[Op.and] = [searchCondition];
    }
  }

  const { rows, count } = await Post.findAndCountAll({
    where: filters,
    order,
    limit,
    offset,
    distinct: true,
    include: [
      {
        model: PostAttachment,
        as: 'attachments',
        attributes: ['attachment_id', 'file_url', 'file_type', 'file_size']
      },
      {
        model: PostAssignment,
        as: 'assignments',
        attributes: [
          'assignment_id',
          'user_id',
          'role',
          'is_complete',
          'completed_at'
        ]
      }
    ]
  });

  return {
    data: rows,
    meta: {
      page,
      limit,
      total: count,
      totalPages: Math.ceil(count / limit) || 1
    }
  };
};

const sanitizeCreatePayload = (payload = {}) => {
  const { attachments, assignments, ...postData } = payload;
  return {
    postData,
    attachments: Array.isArray(attachments) ? attachments : [],
    assignments: Array.isArray(assignments) ? assignments : []
  };
};

const createPost = async (payload, context) => {
  return sequelize.transaction(async (transaction) => {
    const { postData, attachments, assignments } = sanitizeCreatePayload(payload);

    const post = await Post.create(
      {
        ...postData,
        tenant_id: context.tenantId,
        created_by: context.userId
      },
      { transaction }
    );

    if (attachments.length) {
      await PostAttachment.bulkCreate(
        attachments.map((attachment) => ({
          tenant_id: context.tenantId,
          post_id: post.post_id,
          file_url: attachment.file_url,
          file_type: attachment.file_type,
          file_size: attachment.file_size
        })),
        { transaction }
      );
    }

    if (assignments.length) {
      const distinctUserIds = new Set();
      for (const assignment of assignments) {
        const userId = Number(assignment.user_id);
        if (distinctUserIds.has(userId)) {
          throw createHttpError('Duplicate user assignment detected');
        }
        distinctUserIds.add(userId);
        const user = await User.findOne({
          where: { id: userId, tenant_id: context.tenantId },
          transaction
        });
        if (!user) {
          throw createHttpError(`Assignee ${userId} not found in tenant`, 404);
        }
      }

      await PostAssignment.bulkCreate(
        assignments.map((assignment) => ({
          tenant_id: context.tenantId,
          post_id: post.post_id,
          user_id: assignment.user_id,
          role: assignment.role,
          is_complete: false
        })),
        { transaction }
      );
    }

    await logChanges(
      post.post_id,
      context.tenantId,
      context.userId,
      TRACKED_FIELDS.filter((field) =>
        Object.prototype.hasOwnProperty.call(postData, field)
      ).map((field) => ({
        field,
        oldValue: null,
        newValue: postData[field]
      })),
      transaction
    );

    if (attachments.length) {
      await logChanges(
        post.post_id,
        context.tenantId,
        context.userId,
        [
          {
            field: 'attachments',
            oldValue: null,
            newValue: `${attachments.length} attachment(s)`
          }
        ],
        transaction
      );
    }

    if (assignments.length) {
      await logChanges(
        post.post_id,
        context.tenantId,
        context.userId,
        [
          {
            field: 'assignments',
            oldValue: null,
            newValue: `${assignments.length} assignment(s)`
          }
        ],
        transaction
      );
    }

    return getPostById(post.post_id, context.tenantId, { transaction });
  });
};

const updatePost = async (postId, payload, context) => {
  return sequelize.transaction(async (transaction) => {
    const post = await ensurePost(postId, context.tenantId, transaction);
    const { attachments, ...postPayload } = payload;
    const changes = computeDifferences(post, postPayload);

    await post.update(postPayload, { transaction });

    // If attachments were provided, replace existing attachments with the new set
    if (attachments !== undefined) {
      // Fetch existing attachments for logging
      const existingAttachments = await PostAttachment.findAll({
        where: { post_id: post.post_id, tenant_id: context.tenantId },
        transaction
      });

      // Remove existing attachments
      await PostAttachment.destroy({
        where: { post_id: post.post_id, tenant_id: context.tenantId },
        transaction
      });

      // Add new attachments if provided
      if (attachments.length > 0) {
        const records = attachments.map((attachment) => ({
          tenant_id: context.tenantId,
          post_id: post.post_id,
          file_url: attachment.file_url,
          file_type: attachment.file_type,
          file_size: attachment.file_size
        }));
        await PostAttachment.bulkCreate(records, { transaction });
      }

      // Log attachment change
      changes.push({
        field: 'attachments',
        oldValue: `${existingAttachments.length} attachment(s)`,
        newValue: `${attachments.length} attachment(s)`
      });
    }

    await logChanges(
      post.post_id,
      context.tenantId,
      context.userId,
      changes,
      transaction
    );

    return getPostById(post.post_id, context.tenantId, { transaction });
  });
};

const deletePost = async (postId, context) => {
  return sequelize.transaction(async (transaction) => {
    const post = await ensurePost(postId, context.tenantId, transaction);

    const attachments = await PostAttachment.findAll({
      where: { post_id: post.post_id, tenant_id: context.tenantId },
      transaction
    });

    for (const attachment of attachments) {
      await deleteFile(attachment.file_url);
    }

    await ScheduledPost.destroy({
      where: { post_id: post.post_id, tenant_id: context.tenantId },
      transaction
    });

    await Post.destroy({
      where: { post_id: post.post_id, tenant_id: context.tenantId },
      transaction
    });

    return { success: true };
  });
};

const addAttachment = async (postId, attachmentData, context) => {
  const post = await ensurePost(postId, context.tenantId);

  const attachment = await PostAttachment.create({
    tenant_id: context.tenantId,
    post_id: post.post_id,
    file_url: attachmentData.file_url,
    file_type: attachmentData.file_type,
    file_size: attachmentData.file_size
  });

  await logChanges(
    post.post_id,
    context.tenantId,
    context.userId,
    [
      {
        field: 'attachment',
        oldValue: null,
        newValue: attachmentData.file_url
      }
    ],
    null
  );

  return attachment;
};

const removeAttachment = async (postId, attachmentId, context) => {
  const attachmentKey = Number(attachmentId);
  if (Number.isNaN(attachmentKey)) {
    throw createHttpError('Attachment id must be numeric');
  }

  const attachment = await PostAttachment.findOne({
    where: {
      attachment_id: attachmentKey,
      post_id: postId,
      tenant_id: context.tenantId
    }
  });

  if (!attachment) {
    throw createHttpError('Attachment not found', 404);
  }

  await deleteFile(attachment.file_url);
  await attachment.destroy();

  await logChanges(
    postId,
    context.tenantId,
    context.userId,
    [
      {
        field: 'attachment',
        oldValue: attachment.file_url,
        newValue: null
      }
    ],
    null
  );

  return true;
};

const getPostById = async (postId, tenantId, options = {}) => {
  const post = await Post.findOne({
    where: { post_id: postId, tenant_id: tenantId },
    include: [
      {
        model: PostAttachment,
        as: 'attachments',
        attributes: ['attachment_id', 'file_url', 'file_type', 'file_size', 'created_at']
      },
      {
        model: PostAssignment,
        as: 'assignments',
        include: [
          {
            model: User,
            as: 'assignee',
            attributes: ['id', 'name', 'email']
          }
        ]
      },
      {
        model: ScheduledPost,
        as: 'schedule',
        attributes: ['schedule_id', 'scheduled_time']
      }
    ],
    transaction: options.transaction
  });

  if (!post) {
    throw createHttpError('Post not found', 404);
  }

  return post;
};

const createComment = async (postId, payload, context) => {
  await ensurePost(postId, context.tenantId);

  if (payload.parent_comment_id) {
    const parent = await Comment.findOne({
      where: {
        comment_id: payload.parent_comment_id,
        tenant_id: context.tenantId,
        post_id: postId
      }
    });
    if (!parent) {
      throw createHttpError('Parent comment not found', 400);
    }
    if (parent.is_deleted) {
      throw createHttpError('Cannot reply to a deleted comment', 400);
    }
  }

  const comment = await Comment.create({
    tenant_id: context.tenantId,
    post_id: Number(postId),
    user_id: context.userId,
    message: payload.message,
    parent_comment_id: payload.parent_comment_id || null,
    mentions: payload.mentions || [],
    is_deleted: false
  });

  // Emit websocket notification for new comment
  try {
    notifyCommentCreated({
      tenantId: context.tenantId,
      postId: Number(postId),
      comment,
      mentions: payload.mentions || []
    });
  } catch (_) {}

  return comment;
};

const getCommentsTree = async (postId, tenantId) => {
  const rawComments = await Comment.findAll({
    where: { tenant_id: tenantId, post_id: postId },
    order: [['created_at', 'ASC']],
    include: [
      {
        model: User,
        as: 'author',
        attributes: ['id', 'name', 'email']
      }
    ]
  });

  const sanitized = rawComments.map((comment) => {
    const plain = comment.get({ plain: true });
    const isDeleted = Boolean(plain.is_deleted);
    return {
      comment_id: plain.comment_id,
      parent_comment_id: plain.parent_comment_id,
      user: isDeleted ? null : plain.author,
      message: isDeleted ? '[deleted]' : plain.message,
      mentions: isDeleted ? [] : plain.mentions || [],
      created_at: plain.created_at,
      is_deleted: isDeleted
    };
  });

  // Find all parent_comment_ids that are referenced but don't exist
  const existingCommentIds = new Set(sanitized.map((c) => c.comment_id));
  const missingParentIds = new Set();
  
  sanitized.forEach((comment) => {
    if (comment.parent_comment_id && !existingCommentIds.has(comment.parent_comment_id)) {
      missingParentIds.add(comment.parent_comment_id);
    }
  });

  // Create placeholder objects for deleted parents
  const deletedParents = Array.from(missingParentIds).map((parentId) => ({
    comment_id: parentId,
    parent_comment_id: null,
    user: null,
    message: '[deleted]',
    mentions: [],
    created_at: null,
    is_deleted: true
  }));

  // Combine existing comments with deleted parent placeholders
  const allComments = [...sanitized, ...deletedParents];

  return buildCommentTree(allComments);
};

const deleteComment = async (commentId, tenantId, cascade = false) => {
  return sequelize.transaction(async (transaction) => {
    const comment = await Comment.findOne({
      where: { comment_id: commentId, tenant_id: tenantId },
      transaction
    });

    if (!comment) {
      throw createHttpError('Comment not found', 404);
    }

    // Default behavior: soft-delete only the requested comment
    if (!cascade) {
      if (comment.is_deleted) {
        return { deletedCount: 0, cascade: false };
      }

      await comment.update(
        {
          is_deleted: true,
          message: '[deleted]',
          mentions: []
        },
        { transaction }
      );

      return { deletedCount: 1, cascade: false };
    }

    // Cascade delete: remove the comment and all descendants in one shot
    let deletedCount = 0;
    let idsToDelete = [];

      const [descendantIds] = await sequelize.query(
        `
        WITH RECURSIVE comment_tree AS (
          SELECT comment_id, parent_comment_id
          FROM comments
          WHERE comment_id = :commentId AND tenant_id = :tenantId
          
          UNION ALL
          
          SELECT c.comment_id, c.parent_comment_id
          FROM comments c
          INNER JOIN comment_tree ct ON c.parent_comment_id = ct.comment_id
          WHERE c.tenant_id = :tenantId
        )
        SELECT comment_id FROM comment_tree
        `,
        {
          replacements: { commentId: Number(commentId), tenantId: Number(tenantId) },
          type: sequelize.QueryTypes.SELECT,
          transaction
        }
      );

      idsToDelete = descendantIds.map((row) => row.comment_id);
      deletedCount = idsToDelete.length;

    if (idsToDelete.length === 0) {
      return { deletedCount: 0, cascade: true };
    }

    await Comment.destroy({
      where: {
        comment_id: { [Op.in]: idsToDelete },
        tenant_id: tenantId
      },
      transaction
    });

    return { deletedCount, cascade: true };
  });
};

const getPostLogs = async (postId, tenantId) => {
  return PostChangeLog.findAll({
    where: { post_id: postId, tenant_id: tenantId },
    order: [['changed_at', 'DESC']],
    include: [
      {
        model: User,
        as: 'changer',
        attributes: ['id', 'name', 'email']
      }
    ]
  });
};

const searchPosts = async (term, tenantId) => {
  const where = buildSearchWhere(term, tenantId);
  if (!where) {
    return [];
  }

  return Post.findAll({
    where,
    limit: 10,
    order: [['updated_at', 'DESC']]
  });
};

const getDashboardStats = async (tenantId) => {
  const [statusRows, pendingAssignments, upcomingSchedules] = await Promise.all([
    Post.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('post_id')), 'total']],
      where: { tenant_id: tenantId },
      group: ['status']
    }),
    PostAssignment.count({
      where: { tenant_id: tenantId, is_complete: false }
    }),
    ScheduledPost.count({
      where: {
        tenant_id: tenantId,
        scheduled_time: { [Op.gte]: new Date() }
      }
    })
  ]);

  const status = statusRows.reduce((acc, row) => {
    const plain = row.get({ plain: true });
    acc[plain.status] = Number(plain.total);
    return acc;
  }, {});

  const totalPosts = Object.values(status).reduce((sum, value) => sum + value, 0);

  return {
    total_posts: totalPosts,
    status_breakdown: status,
    pending_assignments: pendingAssignments,
    upcoming_scheduled: upcomingSchedules
  };
};

const validateStatusTransition = (currentStatus, nextStatus) => {
  if (currentStatus === nextStatus) {
    return true;
  }
  const allowed = STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw createHttpError(
      `Status transition from ${currentStatus} to ${nextStatus} is not allowed`
    );
  }
  return true;
};

const upsertSchedule = async (post, scheduledTime, transaction) => {
  await ScheduledPost.upsert(
    {
      tenant_id: post.tenant_id,
      post_id: post.post_id,
      scheduled_time: scheduledTime
    },
    { transaction }
  );
};

const clearSchedule = async (post, transaction) => {
  await ScheduledPost.destroy({
    where: { tenant_id: post.tenant_id, post_id: post.post_id },
    transaction
  });
};

const executePostAction = async (postId, action, payload = {}, context) => {
  return sequelize.transaction(async (transaction) => {
    const post = await ensurePost(postId, context.tenantId, transaction);

    switch (action) {
      case POST_ACTIONS.UPDATE_STATUS: {
        const nextStatus = payload.status;
        if (!nextStatus) {
          throw createHttpError('Next status is required');
        }
        const previousStatus = post.status;
        validateStatusTransition(previousStatus, nextStatus);
        await post.update({ status: nextStatus }, { transaction });
        await logChanges(
          post.post_id,
          context.tenantId,
          context.userId,
          [{ field: 'status', oldValue: previousStatus, newValue: nextStatus }],
          transaction
        );
        // Emit status change
        try {
          notifyPostStatusChanged({
            tenantId: context.tenantId,
            postId: post.post_id,
            previousStatus,
            nextStatus
          });
        } catch (_) {}
        // When moving to REVIEW, trigger approval notifications and emails
        if (nextStatus === POST_STATUSES.REVIEW) {
          try {
            const approverAssignments = await PostAssignment.findAll({
              where: {
                tenant_id: context.tenantId,
                post_id: post.post_id,
                role: { [Op.iLike]: 'approver' }
              },
              transaction
            });
            const reviewerAssignments = await PostAssignment.findAll({
              where: {
                tenant_id: context.tenantId,
                post_id: post.post_id,
                role: { [Op.iLike]: 'reviewer' }
              },
              transaction
            });
            const approverIds = Array.from(new Set([
              ...approverAssignments.map(a => Number(a.user_id)),
              ...reviewerAssignments.map(a => Number(a.user_id))
            ])).filter(Boolean);

            // Fallback to tenant users with role 'approver'
            let fallbackApproverIds = [];
            if (approverIds.length === 0) {
              const approverRole = await Role.findOne({
                where: { name: { [Op.iLike]: 'approver' } },
                transaction
              });
              if (approverRole) {
                const userRoles = await UserRole.findAll({ where: { role_id: approverRole.id }, transaction });
                const candidateIds = userRoles.map(ur => Number(ur.user_id));
                const tenantApprovers = await User.findAll({
                  where: { id: { [Op.in]: candidateIds }, tenant_id: context.tenantId },
                  attributes: ['id'],
                  transaction
                });
                fallbackApproverIds = tenantApprovers.map(u => Number(u.id));
              }
            }
            const finalApproverIds = approverIds.length ? approverIds : fallbackApproverIds;

            // Admin users in tenant (role name 'admin')
            let adminIds = [];
            const adminRole = await Role.findOne({ where: { name: { [Op.iLike]: 'admin' } }, transaction });
            if (adminRole) {
              const adminUserRoles = await UserRole.findAll({ where: { role_id: adminRole.id }, transaction });
              const adminCandidateIds = adminUserRoles.map(ur => Number(ur.user_id));
              const tenantAdmins = await User.findAll({
                where: { id: { [Op.in]: adminCandidateIds }, tenant_id: context.tenantId },
                attributes: ['id'],
                transaction
              });
              adminIds = tenantAdmins.map(u => Number(u.id));
            }

            const requesterId = Number(context.userId);
            const requester = await User.findOne({ where: { id: requesterId }, attributes: ['id','name','email'], transaction });

            // Websocket notification
            try {
              notifyApprovalRequested({
                tenantId: context.tenantId,
                postId: post.post_id,
                requestedBy: requesterId,
                approverIds: finalApproverIds,
                adminIds
              });
            } catch (__) {}

            // Approval emails to approvers/reviewers
            if (finalApproverIds.length) {
              const approvers = await User.findAll({
                where: { id: { [Op.in]: finalApproverIds } },
                attributes: ['id','name','email'],
                transaction
              });
              // Try to fetch tenant name for nicer emails
              let tenantName = String(context.tenantId);
              try {
                const tenant = await Tenant.findOne({
                  where: { id: context.tenantId },
                  attributes: ['name'],
                  transaction
                });
                if (tenant?.name) tenantName = tenant.name;
              } catch (_) {}
              const linkOverride = `${getFrontendUrl()}/content?tab=review&postId=${post.post_id}`;
              for (const person of approvers) {
                if (!person?.email) continue;
                sendApprovalRequestEmail(person.email, {
                  requesterName: requester?.name || 'A teammate',
                  tenantName,
                  postId: post.post_id,
                  postName: post.post_name,
                  description: post.description || null,
                  platforms: Array.isArray(post.platforms) ? post.platforms : [],
                  linkOverride
                }).catch(() => {});
              }
            }
          } catch (err) {
            console.error('[Posts] approval request side-effects error:', err?.message || err);
          }
        }
        break;
      }

      case POST_ACTIONS.SCHEDULE: {
        const scheduledTime = payload.scheduled_time
          ? new Date(payload.scheduled_time)
          : null;
        if (!scheduledTime || Number.isNaN(scheduledTime.getTime())) {
          throw createHttpError('Valid scheduled_time is required');
        }
        if (scheduledTime < new Date()) {
          throw createHttpError('Scheduled time must be in the future');
        }
        const previousStatus = post.status;
        const previousScheduledTime = post.scheduled_time;
        validateStatusTransition(previousStatus, POST_STATUSES.SCHEDULED);
        await post.update(
          { scheduled_time: scheduledTime, status: POST_STATUSES.SCHEDULED },
          { transaction }
        );
        await upsertSchedule(post, scheduledTime, transaction);
        await logChanges(
          post.post_id,
          context.tenantId,
          context.userId,
          [
            {
              field: 'scheduled_time',
              oldValue: previousScheduledTime,
              newValue: scheduledTime
            },
            {
              field: 'status',
              oldValue: previousStatus,
              newValue: POST_STATUSES.SCHEDULED
            }
          ],
          transaction
        );
        // Emit schedule + status change
        try {
          notifyPostScheduled({
            tenantId: context.tenantId,
            postId: post.post_id,
            scheduledTime
          });
          notifyPostStatusChanged({
            tenantId: context.tenantId,
            postId: post.post_id,
            previousStatus,
            nextStatus: POST_STATUSES.SCHEDULED
          });
        } catch (_) {}
        break;
      }

      case POST_ACTIONS.UNSCHEDULE: {
        const previousScheduledTime = post.scheduled_time;
        const previousStatus = post.status;
        await clearSchedule(post, transaction);
        await logChanges(
          post.post_id,
          context.tenantId,
          context.userId,
          [
            {
              field: 'scheduled_time',
              oldValue: previousScheduledTime,
              newValue: null
            }
          ],
          transaction
        );
        await post.update(
          { scheduled_time: null, status: POST_STATUSES.APPROVED },
          { transaction }
        );
        // Emit status change to APPROVED
        try {
          notifyPostStatusChanged({
            tenantId: context.tenantId,
            postId: post.post_id,
            previousStatus,
            nextStatus: POST_STATUSES.APPROVED
          });
        } catch (_) {}
        break;
      }

      case POST_ACTIONS.PUBLISH_NOW: {
        const previousStatus = post.status;
        await clearSchedule(post, transaction);
        await post.update(
          { scheduled_time: null, status: POST_STATUSES.PUBLISHED },
          { transaction }
        );
        await logChanges(
          post.post_id,
          context.tenantId,
          context.userId,
          [
            {
              field: 'status',
              oldValue: previousStatus,
              newValue: POST_STATUSES.PUBLISHED
            }
          ],
          transaction
        );
        // Emit publish event via status change
        try {
          notifyPostStatusChanged({
            tenantId: context.tenantId,
            postId: post.post_id,
            previousStatus,
            nextStatus: POST_STATUSES.PUBLISHED
          });
        } catch (_) {}
        break;
      }

      case POST_ACTIONS.ASSIGN_USER: {
        if (!payload.user_id || !payload.role) {
          throw createHttpError('user_id and role are required to assign user');
        }
        const userId = Number(payload.user_id);
        if (Number.isNaN(userId)) {
          throw createHttpError('user_id must be numeric');
        }
        const assignee = await User.findOne({
          where: { id: userId, tenant_id: context.tenantId },
          transaction
        });
        if (!assignee) {
          throw createHttpError('Assignee not found in tenant', 404);
        }
        const existingAssignment = await PostAssignment.findOne({
          where: {
            tenant_id: context.tenantId,
            post_id: post.post_id,
            user_id: userId
          },
          transaction
        });
        if (existingAssignment) {
          throw createHttpError('User is already assigned to this post', 409);
        }
        await PostAssignment.create(
          {
            tenant_id: context.tenantId,
            post_id: post.post_id,
            user_id: userId,
            role: payload.role,
            is_complete: false
          },
          { transaction }
        );
        break;
      }

      case POST_ACTIONS.COMPLETE_ASSIGNMENT: {
        if (!payload.assignment_id) {
          throw createHttpError('assignment_id is required');
        }
        const assignmentId = Number(payload.assignment_id);
        if (Number.isNaN(assignmentId)) {
          throw createHttpError('assignment_id must be numeric');
        }
        const assignment = await PostAssignment.findOne({
          where: {
            assignment_id: assignmentId,
            tenant_id: context.tenantId,
            post_id: post.post_id
          },
          transaction
        });
        if (!assignment) {
          throw createHttpError('Assignment not found', 404);
        }
        await assignment.update(
          { is_complete: true, completed_at: new Date() },
          { transaction }
        );
        break;
      }

      case POST_ACTIONS.UNASSIGN_USER: {
        if (!payload.assignment_id) {
          throw createHttpError('assignment_id is required');
        }
        const assignmentId = Number(payload.assignment_id);
        if (Number.isNaN(assignmentId)) {
          throw createHttpError('assignment_id must be numeric');
        }
        await PostAssignment.destroy({
          where: {
            assignment_id: assignmentId,
            tenant_id: context.tenantId,
            post_id: post.post_id
          },
          transaction
        });
        break;
      }

      case POST_ACTIONS.LOG_CHANGE: {
        if (!payload.field_name) {
          throw createHttpError('field_name is required for log_change');
        }
        await logChanges(
          post.post_id,
          context.tenantId,
          context.userId,
          [
            {
              field: payload.field_name,
              oldValue: payload.old_value || null,
              newValue: payload.new_value || null
            }
          ],
          transaction
        );
        break;
      }

      default:
        throw createHttpError(`Unsupported post action: ${action}`);
    }

    return ensurePost(post.post_id, context.tenantId, transaction);
  });
};

module.exports = {
  listPosts,
  createPost,
  getPostById,
  updatePost,
  deletePost,
  addAttachment,
  removeAttachment,
  createComment,
  getCommentsTree,
  deleteComment,
  getPostLogs,
  searchPosts,
  getDashboardStats,
  executePostAction
};

