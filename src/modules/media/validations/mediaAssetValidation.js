const { z } = require('zod');

const normalizeTagsInput = (value) => {
  if (!value) return [];

  if (Array.isArray(value)) {
    return value
      .map((tag) => (typeof tag === 'string' ? tag.trim() : ''))
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.map((tag) => String(tag).trim()).filter(Boolean);
      }
    } catch (_err) {
      // treat as comma separated fallback
    }

    return value
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  return [];
};

const normalizeMetadata = (input = {}) => ({
  title: input.title !== undefined ? String(input.title).trim() || undefined : undefined,
  description:
    input.description !== undefined ? String(input.description).trim() || undefined : undefined,
  tags: normalizeTagsInput(input.tags),
  rights_expiry: input.rights_expiry || undefined,
  file_url:
    input.file_url !== undefined ? String(input.file_url).trim() || undefined : undefined,
  file_type:
    input.file_type !== undefined ? String(input.file_type).trim() || undefined : undefined,
  file_size:
    input.file_size !== undefined && !Number.isNaN(Number(input.file_size))
      ? Number(input.file_size)
      : undefined,
  storage_provider:
    input.storage_provider !== undefined
      ? String(input.storage_provider).trim() || undefined
      : undefined,
  original_name:
    input.original_name !== undefined
      ? String(input.original_name).trim() || undefined
      : undefined
});

const baseMetadataSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Title must be at least 1 character')
    .max(255, 'Title must be at most 255 characters')
    .optional(),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be at most 2000 characters')
    .optional(),
  tags: z
    .array(z.string().trim().min(1).max(50))
    .max(20, 'Maximum of 20 tags allowed')
    .optional(),
  rights_expiry: z
    .string()
    .trim()
    .refine(
      (val) => !val || !Number.isNaN(Date.parse(val)),
      'rights_expiry must be a valid ISO date string'
    )
    .optional(),
  file_type: z
    .string()
    .trim()
    .max(100)
    .optional(),
  file_size: z
    .number()
    .int()
    .nonnegative()
    .optional(),
  storage_provider: z.string().trim().max(50).optional(),
  original_name: z.string().trim().max(255).optional()
});

const createMetadataSchema = baseMetadataSchema.extend({
  file_url: z
    .string()
    .trim()
    .url('file_url must be a valid URL')
});

const updateMetadataSchema = baseMetadataSchema
  .extend({
    file_url: z
      .string()
      .trim()
      .url('file_url must be a valid URL')
      .optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided'
  });

const listQuerySchema = z.object({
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
  search: z.string().optional(),
  tags: z.array(z.string()).optional(),
  expiring_before: z
    .string()
    .optional()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), {
      message: 'expiring_before must be a valid date'
    }),
  expiring_after: z
    .string()
    .optional()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), {
      message: 'expiring_after must be a valid date'
    }),
  sort_by: z.string().optional(),
  sort_order: z.string().optional()
});

const assetIdParamSchema = z.object({
  assetId: z
    .string()
    .regex(/^\d+$/, 'Asset id must be a number')
});

const cascadeQuerySchema = z.object({
  cascade: z
    .string()
    .optional()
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
  return next();
};

const preprocessMetadata = (property = 'body') => (req, _res, next) => {
  req[property] = normalizeMetadata(req[property]);
  next();
};

const preprocessListQuery = (req, _res, next) => {
  const normalized = { ...req.query };
  if (normalized.tags) {
    normalized.tags = normalizeTagsInput(normalized.tags);
  }
  req.query = normalized;
  next();
};

module.exports = {
  preprocessCreateMetadata: preprocessMetadata('body'),
  preprocessUpdateMetadata: preprocessMetadata('body'),
  preprocessListQuery,
  validateCreateMetadata: validate(createMetadataSchema),
  validateUpdateMetadata: validate(updateMetadataSchema),
  validateListQuery: validate(listQuerySchema, 'query'),
  validateAssetIdParam: validate(assetIdParamSchema, 'params'),
  validateCascadeQuery: validate(cascadeQuerySchema, 'query')
};

