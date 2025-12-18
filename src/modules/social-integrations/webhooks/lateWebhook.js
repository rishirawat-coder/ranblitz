const LatePost = require('../models/LatePost');
const Post = require('../../posts/models/Post');
const { POST_STATUSES } = require('../../posts/constants');

/**
 * Handle Late API webhook events
 * Webhook payload structure based on Late API documentation:
 * {
 *   "event": "post.published" | "post.failed" | "post.scheduled",
 *   "post": {
 *     "id": "abc123",
 *     "content": "...",
 *     "status": "published",
 *     "scheduledFor": "2024-12-15T10:00:00Z",
 *     "publishedAt": "2024-12-15T10:00:12Z",
 *     "platforms": [
 *       {
 *         "platform": "twitter",
 *         "status": "published",
 *         "publishedUrl": "https://twitter.com/..."
 *       }
 *     ]
 *   },
 *   "timestamp": "2024-12-15T10:00:12Z"
 * }
 */
const handleLateWebhook = async (req, res) => {
  try {
    const webhookData = req.body;

    const headers = req.headers;
    console.log("webhookData",webhookData)

    console.log('[Late Webhook] Received webhook:', {
      event: webhookData?.event,
      postId: webhookData?.post?.id || webhookData?.data?.postId,
      timestamp: new Date().toISOString()
    });

    // Validate webhook payload structure
    if (!webhookData || !webhookData.event) {
      console.error('[Late Webhook] Invalid webhook payload: missing event');
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid webhook payload: missing event' 
      });
    }

    // TODO: Verify webhook signature if Late API provides one
    // const isValid = await verifyWebhookSignature(headers, webhookData);
    // if (!isValid) {
    //   return res.status(401).json({ message: 'Invalid webhook signature' });
    // }

    const eventType = webhookData.event;
    // Prefer new shape: webhookData.post; fall back to legacy webhookData.data
    const postPayload = webhookData.post || webhookData.data || {};

    // Handle different event types
    switch (eventType) {
      case 'post.published':
        await handlePostPublished(postPayload, webhookData);
        break;

      case 'post.failed':
        await handlePostFailed(postPayload, webhookData);
        break;

      case 'post.scheduled':
        await handlePostScheduled(postPayload, webhookData);
        break;

      default:
        console.log(`[Late Webhook] Unhandled event type: ${eventType}`);
    }

    return res.status(200).json({ 
      success: true, 
      received: true,
      event: eventType 
    });
  } catch (error) {
    console.error('[Late Webhook] Error processing webhook:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Webhook processing failed', 
      error: error.message 
    });
  }
};

/**
 * Handle post.published event
 * Updates LatePost and Post status to published, and sets published_at
 */
async function handlePostPublished(postPayload, rawEvent) {
  const {
    id,
    status,
    scheduledFor,
    publishedAt,
    platforms
  } = postPayload || {};

  if (!id) {
    console.error('[Late Webhook] Missing post.id in published event');
    throw new Error('Missing post.id in published event data');
  }

  console.log('[Late Webhook] Processing post.published event:', {
    postId: id,
    status,
    scheduledFor,
    publishedAt,
    platforms
  });

  // Find LatePost by late_post_id (which should match postId from webhook)
  console.log(`[Late Webhook] Searching for LatePost with late_post_id: ${id}`);
  
  let latePost = await LatePost.findOne({
    where: {
      late_post_id: id
    },
    include: [{
      model: Post,
      as: 'post',
      required: false
    }]
  });

  // If not found by late_post_id, try searching in metadata for the real ID
  if (!latePost) {
    console.log(`[Late Webhook] Not found by late_post_id, searching in metadata of recent posts...`);
    
    // Check recent posts (last 100) to find one with matching ID in metadata
    const recentLatePosts = await LatePost.findAll({
      order: [['created_at', 'DESC']],
      limit: 100, // Check last 100 posts
      include: [{
        model: Post,
        as: 'post',
        required: false
      }]
    });

    // Check if any LatePost has this ID in metadata
    for (const lp of recentLatePosts) {
      const metadataId = lp.metadata?.post?._id || lp.metadata?.post?.id || lp.metadata?._id || lp.metadata?.id;
      if (metadataId === id) {
        console.log(`[Late Webhook] Found LatePost ${lp.id} by metadata ID match (metadata had: ${metadataId}). Updating late_post_id...`);
        latePost = lp;
        // Update the late_post_id to the real ID from webhook
        await lp.update({ late_post_id: id });
        break;
      }
    }
  }

  if (!latePost) {
    console.warn(`[Late Webhook] LatePost not found for postId (late_post_id): ${id}`);
    console.warn(`[Late Webhook] This might mean the post was not created in our system, or the ID doesn't match.`);
    // Don't throw error - webhook might be for a post we don't have
    return;
  }

  console.log(`[Late Webhook] Found LatePost: id=${latePost.id}, post_id=${latePost.post_id}, current_status=${latePost.status}`);

  // Parse published_at date
  const publishedAtDate = publishedAt
    ? new Date(publishedAt)
    : (rawEvent?.timestamp ? new Date(rawEvent.timestamp) : new Date());

  // Update LatePost
  const updateData = {
    status: 'published',
    published_at: publishedAtDate
  };

  // Update metadata if provided
  if (postPayload) {
    updateData.metadata = {
      ...(latePost.metadata || {}),
      webhook: {
        event: 'post.published',
        receivedAt: new Date().toISOString(),
        timestamp: rawEvent?.timestamp || null,
        postId: id,
        status,
        scheduledFor,
        publishedAt,
        platforms
      }
    };
  }

  try {
    console.log(`[Late Webhook] Attempting to update LatePost ${latePost.id} with data:`, {
      status: updateData.status,
      published_at: updateData.published_at,
      has_metadata: !!updateData.metadata
    });

    await latePost.update(updateData);
    
    // Reload to verify the update
    await latePost.reload();
    
    console.log(`[Late Webhook] ✓ Successfully updated LatePost ${latePost.id}: status=${latePost.status}, published_at=${latePost.published_at}`);
  } catch (updateError) {
    console.error(`[Late Webhook] ✗ Failed to update LatePost ${latePost.id}:`, updateError.message);
    console.error(`[Late Webhook] Update error stack:`, updateError.stack);
    throw updateError;
  }

  // Update related Post if it exists
  if (latePost.post) {
    const post = latePost.post;
    
    try {
      // Update Post status to published
      if (post.status !== POST_STATUSES.PUBLISHED) {
        console.log(`[Late Webhook] Updating Post ${post.post_id} from status '${post.status}' to '${POST_STATUSES.PUBLISHED}'`);
        await post.update({ 
          status: POST_STATUSES.PUBLISHED 
        });
        console.log(`[Late Webhook] ✓ Successfully updated Post ${post.post_id}: status=published`);
      } else {
        console.log(`[Late Webhook] Post ${post.post_id} already has status 'published', skipping update`);
      }
    } catch (postUpdateError) {
      console.error(`[Late Webhook] ✗ Failed to update Post ${post.post_id}:`, postUpdateError.message);
      // Don't throw - LatePost update succeeded, Post update failure is less critical
    }
  } else {
    console.warn(`[Late Webhook] Post not found for LatePost ${latePost.id} (post_id: ${latePost.post_id})`);
    // Try to find the Post directly
    try {
      const post = await Post.findByPk(latePost.post_id);
      if (post) {
        console.log(`[Late Webhook] Found Post ${post.post_id} directly, updating status...`);
        if (post.status !== POST_STATUSES.PUBLISHED) {
          await post.update({ status: POST_STATUSES.PUBLISHED });
          console.log(`[Late Webhook] ✓ Successfully updated Post ${post.post_id}: status=published`);
        }
      } else {
        console.warn(`[Late Webhook] Post ${latePost.post_id} does not exist in database`);
      }
    } catch (findPostError) {
      console.error(`[Late Webhook] Error finding Post ${latePost.post_id}:`, findPostError.message);
    }
  }
}

/**
 * Handle post.failed event
 * Updates LatePost status to failed
 */
async function handlePostFailed(postPayload, rawEvent) {
  const {
    id,
    status,
    scheduledFor,
    publishedAt,
    error,
    platforms
  } = postPayload || {};

  if (!id) {
    console.error('[Late Webhook] Missing post.id in failed event');
    throw new Error('Missing post.id in failed event data');
  }

  console.log('[Late Webhook] Processing post.failed event:', {
    postId: id,
    status,
    scheduledFor,
    publishedAt,
    error,
    platforms
  });

  const latePost = await LatePost.findOne({
    where: {
      late_post_id: id
    }
  });

  if (!latePost) {
    console.warn(`[Late Webhook] LatePost not found for postId (late_post_id): ${id}`);
    return;
  }

  const updateData = {
    status: 'failed'
  };

  // Update metadata with error information
  if (postPayload) {
    updateData.metadata = {
      ...(latePost.metadata || {}),
      webhook: {
        event: 'post.failed',
        receivedAt: new Date().toISOString(),
        timestamp: rawEvent?.timestamp || null,
        postId: id,
        status,
        scheduledFor,
        publishedAt,
        error,
        platforms
      }
    };
  }

  await latePost.update(updateData);
  console.log(`[Late Webhook] Updated LatePost ${latePost.id}: status=failed`);
}

/**
 * Handle post.scheduled event
 * Updates LatePost status to scheduled (if needed)
 */
async function handlePostScheduled(postPayload, rawEvent) {
  const {
    id,
    status,
    scheduledFor,
    platforms
  } = postPayload || {};

  if (!id) {
    console.error('[Late Webhook] Missing post.id in scheduled event');
    throw new Error('Missing post.id in scheduled event data');
  }

  console.log('[Late Webhook] Processing post.scheduled event:', {
    postId: id,
    status,
    scheduledFor,
    platforms
  });

  const latePost = await LatePost.findOne({
    where: {
      late_post_id: id
    }
  });

  if (!latePost) {
    console.warn(`[Late Webhook] LatePost not found for postId (late_post_id): ${id}`);
    return;
  }

  const updateData = {
    status: 'scheduled'
  };

  // Update scheduled_for if provided
  if (scheduledFor) {
    updateData.scheduled_for = new Date(scheduledFor);
  }

  // Update metadata
  if (postPayload) {
    updateData.metadata = {
      ...(latePost.metadata || {}),
      webhook: {
        event: 'post.scheduled',
        receivedAt: new Date().toISOString(),
        timestamp: rawEvent?.timestamp || null,
        postId: id,
        status,
        scheduledFor,
        platforms
      }
    };
  }

  await latePost.update(updateData);
  console.log(`[Late Webhook] Updated LatePost ${latePost.id}: status=scheduled`);
}

module.exports = {
  handleLateWebhook
};



