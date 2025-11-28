# Late API Integration Flow

This document explains how we integrate with Late API for social media management, including profile creation, channel connections, post scheduling, and analytics.

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Database Models](#database-models)
4. [Integration Flows](#integration-flows)
5. [API Endpoints](#api-endpoints)
6. [Error Handling](#error-handling)

---

## Overview

Late API is a third-party service that handles OAuth connections and post publishing to various social media platforms (Instagram, LinkedIn, Twitter, Facebook, Reddit, Bluesky, etc.). Our backend acts as a bridge between our application and Late API, storing all relevant data locally for faster access and better control.

### Key Principles

- **Posts are created in our system first** - We don't use Late to create posts, only to schedule/publish them
- **All data is stored locally** - Profiles, accounts, posts, and analytics are stored in our database
- **Late API is used for scheduling only** - We leverage Late's OAuth and publishing capabilities
- **Tenant-scoped** - All data is isolated by tenant

---

## Architecture

```
┌─────────────┐         ┌──────────────┐         ┌─────────────┐
│   Frontend  │────────▶│  Our Backend │────────▶│  Late API   │
└─────────────┘         └──────────────┘         └─────────────┘
                              │
                              ▼
                        ┌──────────────┐
                        │  PostgreSQL   │
                        │   Database    │
                        └──────────────┘
```

### Data Flow

1. **Profile Creation**: User creates profile → Stored in our DB + Late API
2. **Channel Connection**: User connects social account → OAuth via Late → Stored in our DB
3. **Post Creation**: User creates post → Stored in our DB only
4. **Post Scheduling**: User schedules post → Sent to Late API → Reference stored in our DB
5. **Status Updates**: Late publishes post → We sync status back to our DB

---

## Database Models

### 1. LateProfile (`late_profiles`)

Stores Late API profiles (workspaces) that can hold multiple channel connections.

**Fields:**
- `id` - Local primary key
- `tenant_id` - Tenant ownership
- `late_profile_id` - Late API profile identifier (unique)
- `name` - Profile display name
- `timezone` - IANA timezone
- `metadata` - Full Late API response (JSONB)
- `is_active` - Soft delete flag

**Relationships:**
- Belongs to `Tenant`
- Has many `LateAccount`
- Has many `LatePost`

### 2. LateAccount (`late_accounts`)

Stores connected social media accounts from Late API.

**Fields:**
- `id` - Local primary key
- `tenant_id` - Tenant ownership
- `late_profile_id` - Links to LateProfile
- `late_account_id` - Late API account identifier (unique)
- `platform` - Social platform (instagram, linkedin, etc.)
- `username` - Account username/handle
- `display_name` - Account display name
- `account_type` - personal, organization, page
- `metadata` - Full account data from Late (JSONB)
- `is_active` - Soft delete flag
- `connected_at` - Connection timestamp

**Relationships:**
- Belongs to `Tenant`
- Belongs to `LateProfile`

### 3. LatePost (`late_posts`)

Stores references to posts scheduled via Late API. Links to our local `Post` model.

**Fields:**
- `id` - Local primary key
- `tenant_id` - Tenant ownership
- `post_id` - **Links to our `Post` model** (foreign key)
- `late_post_id` - Late API post identifier (unique)
- `late_profile_id` - Links to LateProfile
- `content` - Post content/caption
- `platforms` - Array of platforms (JSONB)
- `scheduled_for` - Scheduled publish time
- `published_at` - Actual publish time
- `status` - scheduled, publishing, published, failed
- `media_items` - Media attachments (JSONB)
- `metadata` - Full Late API response (JSONB)
- `created_by` - User who scheduled it

**Relationships:**
- Belongs to `Tenant`
- Belongs to `Post` (our model)
- Belongs to `LateProfile`
- Belongs to `User` (creator)

### 4. LateAnalytics (`late_analytics`)

Stores analytics data fetched from Late API.

**Fields:**
- `id` - Local primary key
- `tenant_id` - Tenant ownership
- `late_profile_id` - Optional profile reference
- `late_account_id` - Optional account reference
- `late_post_id` - Optional post reference
- `analytics_type` - profile, account, post
- `metrics` - Analytics metrics (JSONB)
- `period_start` - Analytics period start
- `period_end` - Analytics period end
- `metadata` - Full analytics data (JSONB)

**Relationships:**
- Belongs to `Tenant`

---

## Integration Flows

### Flow 1: Create Profile

**Purpose**: Create a workspace/profile in Late API that can hold channel connections.

**Steps:**
1. User calls `POST /social/profiles` with `name` and `timezone`
2. Backend calls Late API `POST /v1/profiles`
3. Late returns profile with `_id`
4. Backend stores profile in `late_profiles` table
5. Returns profile with both local and Late IDs

**Example Request:**
```bash
POST /api/v1/social/profiles
{
  "name": "My Brand",
  "timezone": "America/New_York"
}
```

**Example Response:**
```json
{
  "success": true,
  "message": "Late profile created successfully",
  "data": {
    "_id": "69283c05ebdd26d962f37783",
    "name": "My Brand",
    "localProfileId": 1,
    "lateProfileId": "69283c05ebdd26d962f37783"
  }
}
```

---

### Flow 2: Connect Social Media Channel (OAuth Redirect)

**Purpose**: Connect a social media account to a profile via OAuth.

**Steps:**
1. User calls `GET /social/connect/:platform?profileId=xxx&redirect_url=xxx`
2. Backend calls Late API `GET /v1/connect/:platform`
3. Late returns redirect URL or `authUrl` (headless mode)
4. User is redirected to OAuth provider (Instagram, LinkedIn, etc.)
5. User authorizes the connection
6. OAuth provider redirects back to Late
7. Late redirects to our `redirect_url` with connection details:
   - `connected=platform`
   - `profileId=xxx`
   - `username=xxx`
   - `accountId=xxx`
8. Frontend redirects to `GET /social/connect/:platform/callback` with these params
9. Backend stores account in `late_accounts` table
10. Returns success response

**Example Request (Initiate):**
```bash
GET /api/v1/social/connect/instagram?profileId=69283c05ebdd26d962f37783&redirect_url=https://myapp.com/social/callback
```

**Example Callback (After OAuth):**
```bash
GET /api/v1/social/connect/instagram/callback?connected=instagram&profileId=69283c05ebdd26d962f37783&username=mybrand&accountId=acc_123
```

**Example Response:**
```json
{
  "success": true,
  "message": "Channel connected successfully",
  "data": {
    "platform": "instagram",
    "profileId": "69283c05ebdd26d962f37783",
    "username": "mybrand",
    "accountId": "acc_123"
  }
}
```

**Alternative: Server-side OAuth Flow**

If you need to handle OAuth code/state manually:

1. Call `GET /social/connect/:platform` (without redirect_url)
2. Handle OAuth code/state yourself
3. Call `POST /social/connect/:platform` with `code`, `state`, and `profileId`
4. Backend completes connection and stores in DB

---

### Flow 3: Connect Bluesky (Credentials)

**Purpose**: Connect Bluesky account using identifier and app password (no OAuth).

**Steps:**
1. User calls `POST /social/connect/bluesky/credentials`
2. Backend calls Late API `POST /v1/connect/bluesky/credentials`
3. Late validates credentials and creates connection
4. Backend stores account in `late_accounts` table
5. Returns success response

**Example Request:**
```bash
POST /api/v1/social/connect/bluesky/credentials
{
  "identifier": "user@example.com",
  "appPassword": "xxxx-xxxx-xxxx-xxxx",
  "profileId": "69283c05ebdd26d962f37783"
}
```

---

### Flow 4: Create Post (Our System)

**Purpose**: Create a post in our system. **This does NOT use Late API.**

**Steps:**
1. User calls `POST /posts` (our posts endpoint)
2. Post is stored in `posts` table
3. Post status is `draft` by default
4. Returns post with `post_id`

**Note**: This is our standard post creation flow, not part of Late integration.

---

### Flow 5: Schedule Post via Late

**Purpose**: Schedule an existing post (from our system) to be published via Late API.

**Steps:**
1. User calls `POST /social/posts` with `postId` (from our system)
2. Backend finds post in `posts` table
3. Backend extracts post content, platforms, scheduled_time
4. Backend calls Late API `POST /v1/posts` with:
   - `content` - from post.description
   - `platforms` - array with accountIds from Late
   - `scheduledFor` - from post.scheduled_time
   - `mediaItems` - optional media attachments
5. Late returns post with `_id`
6. Backend creates `LatePost` record linking:
   - `post_id` → our Post
   - `late_post_id` → Late's post ID
7. Backend updates our Post status to `scheduled`
8. Returns success with both IDs

**Example Request:**
```bash
POST /api/v1/social/posts
{
  "postId": 123,
  "scheduledFor": "2024-01-15T19:00:00Z",
  "accountIds": {
    "instagram": "acc_123",
    "linkedin": "acc_456"
  },
  "mediaItems": [
    {
      "type": "image",
      "url": "https://example.com/image.jpg"
    }
  ]
}
```

**Example Response:**
```json
{
  "success": true,
  "message": "Post scheduled successfully via Late",
  "data": {
    "postId": 123,
    "latePostId": "post_789",
    "localLatePostId": 1
  }
}
```

---

### Flow 6: Get Post Status

**Purpose**: Check the status of a scheduled post.

**Steps:**
1. User calls `GET /social/posts/:postId` (can use our post_id or LatePost id)
2. Backend finds post in our `posts` table
3. Backend finds `LatePost` record
4. Backend calls Late API `GET /v1/posts/:latePostId`
5. Backend updates `LatePost` status and `published_at`
6. Backend updates our `Post` status if published
7. Returns both post statuses

**Example Request:**
```bash
GET /api/v1/social/posts/123
```

**Example Response:**
```json
{
  "success": true,
  "data": {
    "status": "published",
    "publishedAt": "2024-01-15T19:00:00Z",
    "post": {
      "post_id": 123,
      "post_name": "My Post",
      "status": "published"
    },
    "latePost": {
      "id": 1,
      "late_post_id": "post_789",
      "status": "published"
    }
  }
}
```

---

### Flow 7: Reschedule Post

**Purpose**: Change the scheduled time of a post.

**Steps:**
1. User calls `PUT /social/posts/:postId/reschedule`
2. Backend finds post and LatePost
3. Backend calls Late API `PUT /v1/posts/:latePostId` with new `scheduledFor`
4. Backend updates `LatePost.scheduled_for`
5. Backend updates `Post.scheduled_time`
6. Returns success

**Example Request:**
```bash
PUT /api/v1/social/posts/123/reschedule
{
  "scheduledFor": "2024-01-16T20:00:00Z"
}
```

---

### Flow 8: Get Analytics

**Purpose**: Fetch analytics data from Late API.

**Steps:**
1. User calls `GET /social/analytics?profileId=xxx&startDate=xxx&endDate=xxx`
2. Backend calls Late API `GET /v1/analytics` with query params
3. Late returns analytics data
4. Backend stores analytics in `late_analytics` table
5. Returns analytics data

**Example Request:**
```bash
GET /api/v1/social/analytics?profileId=69283c05ebdd26d962f37783&startDate=2024-01-01&endDate=2024-01-31
```

---

## API Endpoints

### Profile Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/social/profiles` | Create a Late profile |
| GET | `/social/profiles` | List all profiles for tenant |
| GET | `/social/profiles/:id` | Get specific profile |
| DELETE | `/social/profiles/:id` | Delete profile (soft delete) |
| GET | `/social/profiles/:profileId/accounts` | Get accounts for a profile |

### Channel Connection

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/social/connect/:platform` | Initiate OAuth connection |
| GET | `/social/connect/:platform/callback` | Handle OAuth callback |
| POST | `/social/connect/:platform` | Complete OAuth (server-side only) |
| POST | `/social/connect/bluesky/credentials` | Connect Bluesky with credentials |
| POST | `/social/connect/linkedin/select-organization` | Select LinkedIn organization |

### Account Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/social/accounts` | List all accounts (with filters) |
| GET | `/social/accounts/:accountId` | Get specific account |
| PUT | `/social/accounts/:accountId` | Update account metadata |
| DELETE | `/social/accounts/:accountId` | Disconnect account (soft delete) |
| POST | `/social/profiles/:profileId/clone-connection` | Clone connection to another profile |

### Post Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/social/posts` | Schedule post via Late (requires postId) |
| GET | `/social/posts` | List all scheduled posts |
| GET | `/social/posts/:postId` | Get post status |
| PUT | `/social/posts/:postId/reschedule` | Reschedule post |

### Analytics

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/social/analytics` | Get analytics data |

---

## Error Handling

### Late API Errors

All Late API errors are wrapped in `LateApiError` class with:
- `message` - Error message
- `statusCode` - HTTP status code
- `details` - Full error response from Late

**Example Error Response:**
```json
{
  "success": false,
  "message": "Invalid profile ID",
  "details": {
    "error": "profile_not_found",
    "code": 404
  }
}
```

### Common Error Scenarios

1. **Missing Profile ID**: When creating profile, if Late doesn't return `_id`, profile is not stored locally
2. **OAuth Failure**: If OAuth callback is missing required params, connection fails
3. **Post Not Found**: When scheduling, if post doesn't exist in our system, returns 404
4. **Account Already Connected**: Using `findOrCreate` prevents duplicates

---

## Environment Variables

Required environment variables:

```env
LATE_API_KEY=your_late_api_key
LATE_API_BASE_URL=https://getlate.dev/api/v1
```

---

## Best Practices

1. **Always create posts in our system first** - Don't create posts directly in Late
2. **Use redirect_url for OAuth** - Simplifies the flow, no need to handle code/state
3. **Store everything locally** - Faster queries, better control
4. **Sync status regularly** - Call get status endpoint to keep data fresh
5. **Handle errors gracefully** - Late API failures shouldn't break our app
6. **Use soft deletes** - Set `is_active=false` instead of deleting records

---

## Testing

### Test Profile Creation
```bash
curl -X POST http://localhost:3000/api/v1/social/profiles \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "Test Profile", "timezone": "UTC"}'
```

### Test Channel Connection
```bash
# Step 1: Initiate
curl -X GET "http://localhost:3000/api/v1/social/connect/instagram?profileId=PROFILE_ID&redirect_url=https://yourapp.com/callback" \
  -H "Authorization: Bearer YOUR_TOKEN"

# Step 2: After OAuth, handle callback
curl -X GET "http://localhost:3000/api/v1/social/connect/instagram/callback?connected=instagram&profileId=PROFILE_ID&username=test&accountId=ACC_ID" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### Test Post Scheduling
```bash
# First create post in our system
curl -X POST http://localhost:3000/api/v1/posts \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"post_name": "Test", "description": "Content", "platforms": ["instagram"]}'

# Then schedule via Late
curl -X POST http://localhost:3000/api/v1/social/posts \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"postId": 123, "scheduledFor": "2024-01-15T19:00:00Z"}'
```

---

## Troubleshooting

### Profile not stored locally
- Check if Late API returned `_id` in response
- Check server logs for extraction warnings
- Verify tenant_id is present in request

### Account not stored after OAuth
- Verify callback endpoint receives all required params
- Check if `accountId` is present in redirect params
- Verify tenant_id is available

### Post scheduling fails
- Ensure post exists in our system first
- Verify post has `platforms` array
- Check if Late account IDs are valid
- Verify `scheduledFor` is in the future

---

## Support

For Late API documentation, visit: https://getlate.dev/docs

For issues with our integration, check:
- Server logs for detailed error messages
- Database for stored records
- Late API dashboard for connection status

