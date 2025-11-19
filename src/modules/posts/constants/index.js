const POST_STATUSES = {
  DRAFT: 'draft',
  REVIEW: 'review',
  APPROVED: 'approved',
  SCHEDULED: 'scheduled',
  PUBLISHED: 'published'
};

const POST_ACTIONS = {
  UPDATE_STATUS: 'update_status',
  SCHEDULE: 'schedule',
  UNSCHEDULE: 'unschedule',
  PUBLISH_NOW: 'publish_now',
  ASSIGN_USER: 'assign_user',
  COMPLETE_ASSIGNMENT: 'complete_assignment',
  UNASSIGN_USER: 'unassign_user',
  LOG_CHANGE: 'log_change'
};

const STATUS_TRANSITIONS = {
  [POST_STATUSES.DRAFT]: [
    POST_STATUSES.REVIEW,
    POST_STATUSES.APPROVED,
    POST_STATUSES.SCHEDULED,
    POST_STATUSES.PUBLISHED
  ],
  [POST_STATUSES.REVIEW]: [
    POST_STATUSES.DRAFT,
    POST_STATUSES.APPROVED
  ],
  [POST_STATUSES.APPROVED]: [
    POST_STATUSES.SCHEDULED,
    POST_STATUSES.PUBLISHED
  ],
  [POST_STATUSES.SCHEDULED]: [
    POST_STATUSES.DRAFT,
    POST_STATUSES.PUBLISHED
  ],
  [POST_STATUSES.PUBLISHED]: []
};

const POST_SORT_FIELDS = [
  'created_at',
  'updated_at',
  'scheduled_time',
  'post_name',
  'status'
];

const SEARCHABLE_FIELDS = ['post_name', 'description'];

module.exports = {
  POST_STATUSES,
  POST_ACTIONS,
  STATUS_TRANSITIONS,
  POST_SORT_FIELDS,
  SEARCHABLE_FIELDS
};

