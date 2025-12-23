const { z } = require('zod');
const { POST_STATUSES, POST_ACTIONS } = require('../constants');

const statusEnum = z.enum(Object.values(POST_STATUSES));
const actionEnum = z.enum(Object.values(POST_ACTIONS));

const attachmentSchema = z.object({
  file_url: z.string().url(),
  file_type: z.string().trim().min(2).max(50),
  file_size: z.number().int().nonnegative()
});

const assignmentSchema = z.object({
  user_id: z.number().int().positive(),
  role: z.string().trim().min(2).max(100)
});

const basePostSchema = z.object({
  post_name: z.string().trim().min(3).max(255),
  post_type: z.string().trim().min(2).max(50),
  content_type: z
    .enum(['reels', 'post', 'story'])
    .default('post')
    .optional(),
  description: z.string().trim().max(5000).optional().nullable(),
  platforms: z
    .array(z.string().trim().min(1).max(100))
    .min(1),
  scheduled_time: z
    .string()
    .refine((val) => {
      if (!val) return true; // Allow null/undefined
      // Only accept UTC dates: must end with 'Z' or have '+00:00' offset
      return val.endsWith('Z') || val.endsWith('+00:00') || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(val);
    }, {
      message: 'Date must be in UTC format (ending with Z or +00:00)'
    })
    .optional()
    .nullable()
});

const createPostSchema = basePostSchema.extend({
  status: statusEnum.default(POST_STATUSES.DRAFT),
  attachments: z.array(attachmentSchema).optional(),
  assignments: z.array(assignmentSchema).optional()
});

const updatePostSchema = basePostSchema
  .extend({
    status: statusEnum.optional(),
    attachments: z.array(attachmentSchema).optional()
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update'
  });

const paginationSchema = z.object({
  page: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .optional(),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .optional(),
  status: z.union([z.string(), z.array(z.string())]).optional(),
  post_type: z.union([z.string(), z.array(z.string())]).optional(),
  content_type: z.union([z.string(), z.array(z.string())]).optional(),
  platforms: z.union([z.string(), z.array(z.string())]).optional(),
  search: z.string().optional(),
  created_from: z.string().optional(),
  created_to: z.string().optional(),
  scheduled_from: z.string().optional(),
  scheduled_to: z.string().optional(),
  sort_by: z.string().optional(),
  sort_order: z.string().optional()
});

const actionSchema = z.object({
  action: actionEnum,
  payload: z.record(z.any()).optional()
});

const postIdParamSchema = z.object({
  id: z
    .string()
    .regex(/^\d+$/, 'Post id must be a number')
});

const attachmentParamsSchema = z.object({
  id: z
    .string()
    .regex(/^\d+$/),
  attachmentId: z
    .string()
    .regex(/^\d+$/)
});

const commentPayloadSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  parent_comment_id: z
    .number()
    .int()
    .positive()
    .optional(),
  mentions: z.array(z.number().int().positive()).optional()
});

const commentIdParamSchema = z.object({
  commentId: z
    .string()
    .regex(/^\d+$/)
});

const searchQuerySchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Search query must be at least 2 characters')
});

const validate = (schema, property = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[property]);
  if (!result.success) {
    return res.status(422).json({
      message: 'Validation failed',
      errors: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });
  }

  req[property] = result.data;
  next();
};

module.exports = {
  validateCreatePost: validate(createPostSchema),
  validateUpdatePost: validate(updatePostSchema),
  validateListPosts: validate(paginationSchema, 'query'),
  validatePostAction: validate(actionSchema),
  validatePostIdParam: validate(postIdParamSchema, 'params'),
  validateAttachmentBody: validate(attachmentSchema),
  validateAttachmentParams: validate(attachmentParamsSchema, 'params'),
  validateCommentPayload: validate(commentPayloadSchema),
  validateCommentIdParam: validate(commentIdParamSchema, 'params'),
  validateSearchQuery: validate(searchQuerySchema, 'query')
};

