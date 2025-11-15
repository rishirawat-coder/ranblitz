# Current Subscription Flow

## Table of Contents
1. [Overview](#overview)
2. [Registration Flow](#registration-flow)
3. [Free Plan Flow](#free-plan-flow)
4. [Paid Plan Flow (First Time Purchase)](#paid-plan-flow-first-time-purchase)
5. [Paid Plan Flow (Subsequent Purchase)](#paid-plan-flow-subsequent-purchase)
6. [Trial Plans & Pay Later Flow](#trial-plans--pay-later-flow)
7. [Upcoming Plans](#upcoming-plans)
8. [Force Activation](#force-activation)
9. [Key Business Rules](#key-business-rules)

---

## Overview

The subscription system manages free and paid plans with the following capabilities:
- **Free Plans**: Auto-assigned on registration, never expire
- **Paid Plans**: Require PayPal payment, support trials for first-time buyers
- **Trial Plans**: Only for paid plans, only for users who never bought paid plans before
- **Pay Later**: Authorize payment upfront, capture after trial ends
- **Upcoming Plans**: Queue plans to activate when current plan expires
- **Force Activation**: Immediately activate any upcoming plan

**Latest Fix**: Free plans are now automatically cancelled when users purchase paid plans ✅

---

## Registration Flow

```
User Registers (Manual or Google OAuth)
    ↓
Tenant Created
    ↓
assignDefaultFreePlan(tenantId) Called Automatically
    ↓
Find First Active Free Plan
    ↓
Create Subscription:
  - start_date: tenant.created_at
  - end_date: null (never expires)
  - status: 'Active'
  - trial_days: 0
  - auto_renew: false
    ↓
Create PlanUsage Record (all counters at 0)
    ↓
✅ User Has Free Plan
```

**Key Points**:
- Happens automatically during registration
- Uses tenant creation date as start date
- Free plans NEVER expire (end_date = null)
- No trial period for free plans

---

## Free Plan Flow

### Manual Free Plan Purchase

**Endpoint**: `POST /api/v1/subscriptions/create-subscription`

**Request**:
```json
{
  "plan_id": 1,
  "tenant_id": 123
}
```

**Process**:
```
1. Validate plan exists and is active
2. Check if plan is free (plan_type === 'Free' OR price === 0)
3. If user has active subscription → Cancel it
4. Get tenant creation date
5. Create subscription:
   - start_date: tenant.created_at
   - end_date: null
   - status: 'Active'
   - trial_days: 0
6. Create PlanUsage record
7. Return success response
```

**Response**:
```json
{
  "success": true,
  "message": "Free subscription created successfully",
  "subscription": {
    "id": 1,
    "plan_name": "Free Plan",
    "status": "Active",
    "price": "0.00"
  },
  "previous_subscription": {
    "id": 2,
    "plan_name": "Old Plan",
    "status": "Cancelled"
  }
}
```

---

## Paid Plan Flow (First Time Purchase)

### Step 1: Create PayPal Order

**Endpoint**: `POST /api/v1/subscriptions/create-subscription`

**Request**:
```json
{
  "plan_id": 2,
  "tenant_id": 123
}
```

**Process**:
```
1. Validate plan exists and is active
2. Check if plan is paid (plan_type !== 'Free' AND price > 0)
3. Check if user ever purchased a paid plan
4. Determine trial eligibility:
   ✅ Trial IF: Paid plan + Never bought paid plan + trial_days > 0
   ❌ No Trial IF: User bought paid plan before OR trial_days = 0
5. Check if user has active paid plan:
   - YES → New plan will be "Upcoming"
   - NO → New plan will be "Active" or "Trial"
6. Determine payment intent:
   - AUTHORIZE: If trial eligible and no active paid plan (Pay Later)
   - CAPTURE: If not trial eligible or has active paid plan (Immediate)
7. Create PayPal order
8. Return order details with approval URL
```

**Response**:
```json
{
  "success": true,
  "message": "PayPal order created successfully",
  "order_id": "5O190127TN364715T",
  "plan_id": 2,
  "plan_name": "Pro Plan",
  "amount": 29.99,
  "currency": "USD",
  "approval_url": "https://www.sandbox.paypal.com/checkoutnow?token=...",
  "will_be_upcoming": false
}
```

### Step 2: User Approves Payment on PayPal

User is redirected to PayPal and completes payment approval.

### Step 3: Capture/Authorize Payment and Create Subscription

**Endpoint**: `POST /api/v1/subscriptions/capture-payment`

**Request**:
```json
{
  "order_id": "5O190127TN364715T",
  "plan_id": 2,
  "tenant_id": 123
}
```

**Process**:
```
1. Get PayPal order details
2. Determine if this is AUTHORIZE or CAPTURE flow
3. Check trial eligibility

IF Pay Later Flow (AUTHORIZE):
   → Authorize payment (don't capture yet)
   → Verify authorization status

IF Immediate Capture:
   → Capture payment immediately
   → Verify capture status = COMPLETED

4. Check if user has active paid subscription:
   - YES → willBeUpcoming = true
   - NO → willBeUpcoming = false

5. ✅ NEW: If NOT upcoming (will be active/trial):
   → Find any active free plan
   → Cancel free plan (status = 'Cancelled')
   → Store cancelled plan details for response

6. Calculate dates:
   
   IF Upcoming:
     - start_date: End of current/last upcoming plan
     - end_date: start_date + billing cycle
     - status: 'Upcoming'
   
   IF Active/Trial:
     - start_date: Current time (or trial end date)
     - trial_end_date: start_date + trial_days (if trial)
     - end_date: start_date + billing cycle
     - status: 'Trial' or 'Active'

7. Create subscription with plan snapshot
8. Create PlanUsage record
9. Return subscription details
```

**Response (No Trial)**:
```json
{
  "success": true,
  "message": "Free plan cancelled and paid subscription activated successfully",
  "subscription": {
    "id": 456,
    "plan_name": "Pro Plan",
    "status": "Active",
    "price": "29.99",
    "payment_status": "Captured"
  },
  "is_upcoming": false,
  "has_trial": false,
  "payment_mode": "Immediate",
  "cancelled_free_plan": {
    "id": 123,
    "plan_name": "Free Plan",
    "plan_type": "Free"
  },
  "payment_details": {
    "order_id": "5O190127TN364715T",
    "transaction_id": "4BZ12345678901234",
    "amount": "29.99",
    "currency": "USD",
    "status": "Captured"
  }
}
```

**Response (With Trial - Pay Later)**:
```json
{
  "success": true,
  "message": "Free plan cancelled. Payment authorized and trial subscription created successfully. You won't be charged until your trial ends.",
  "subscription": {
    "id": 456,
    "plan_name": "Pro Plan",
    "status": "Trial",
    "payment_status": "Authorized",
    "trial_end_date": "2024-01-15T00:00:00Z",
    "price": "29.99"
  },
  "is_upcoming": false,
  "has_trial": true,
  "payment_mode": "Pay Later",
  "payment_will_be_captured": "2024-01-15T00:00:00Z",
  "cancelled_free_plan": {
    "id": 123,
    "plan_name": "Free Plan",
    "plan_type": "Free"
  },
  "payment_details": {
    "order_id": "5O190127TN364715T",
    "authorization_id": "AUTH-1234567890",
    "amount": "29.99",
    "currency": "USD",
    "status": "Authorized"
  }
}
```

---

## Paid Plan Flow (Subsequent Purchase)

When a user who previously purchased a paid plan buys another paid plan:

### Differences from First Time:
1. ❌ **No Trial** - User already purchased before
2. ✅ **Immediate Capture** - Payment intent is always CAPTURE
3. ✅ **Status is Active** - Never Trial status
4. ✅ **Free Plan Cancelled** - If user somehow has a free plan, it's cancelled

### Flow:
```
User Previously Purchased Paid Plan
    ↓
User Buys Another Paid Plan
    ↓
Create PayPal Order (intent: CAPTURE)
    ↓
User Approves
    ↓
Capture Payment Immediately
    ↓
Check for Active Paid Plan:
  - YES → Create as Upcoming
  - NO → Cancel Free Plan + Create as Active
    ↓
Create Subscription
    ↓
✅ Done
```

---

## Trial Plans & Pay Later Flow

### What is Pay Later?

Pay Later allows the system to **authorize** payment when subscription is created but only **capture** the payment after the trial period ends.

### When is it Used?

Pay Later is used when:
- ✅ Plan is paid (not free)
- ✅ User never purchased a paid plan before
- ✅ Plan has trial_days > 0
- ✅ User doesn't have an active paid plan

### Flow:

```
User Buys Trial-Eligible Paid Plan
    ↓
Create PayPal Order (intent: AUTHORIZE)
    ↓
User Approves Authorization
    ↓
Authorize Payment (NOT captured yet)
    ↓
Cancel Free Plan (if exists) ✅
    ↓
Create Subscription:
  - status: 'Trial'
  - payment_status: 'Authorized'
  - authorization_id: stored
  - trial_end_date: calculated
    ↓
✅ User Has Trial Access (No charge yet)
    ↓
[User uses service during trial]
    ↓
Cron Job Runs on trial_end_date
    ↓
Capture Authorized Payment
    ↓
IF Capture Success:
  - status: 'Active'
  - payment_status: 'Captured'
  - User charged
    ↓
IF Capture Fails:
  - status: 'Expired'
  - payment_status: 'Failed'
  - Notify user
    ↓
✅ Trial Complete
```

### Trial Eligibility Matrix:

| Plan Type | User History | Trial Days | Result |
|-----------|-------------|------------|--------|
| Free | Any | Any | ❌ No Trial |
| Paid | Never bought paid | > 0 | ✅ Trial (Pay Later) |
| Paid | Never bought paid | 0 | ❌ No Trial |
| Paid | Bought paid before | > 0 | ❌ No Trial |
| Paid | Bought paid before | 0 | ❌ No Trial |

---

## Upcoming Plans

### When are Upcoming Plans Created?

Upcoming plans are created when:
- User has an **active paid plan** (status: 'Active' or 'Trial')
- User purchases another paid plan
- Payment is successfully captured

### Flow:

```
User Has Active Paid Plan
    ↓
User Buys Another Paid Plan
    ↓
Create PayPal Order
    ↓
User Approves
    ↓
Capture Payment
    ↓
Detect Active Paid Plan Exists
    ↓
Get end_date of current plan (or last upcoming plan)
    ↓
Create Subscription:
  - start_date: end_date of current/last plan
  - end_date: start_date + billing cycle
  - status: 'Upcoming'
  - NO trial
    ↓
✅ Plan Added to Queue
```

### Chaining:

Multiple upcoming plans are chained sequentially:
```
Current Plan: 2024-01-01 to 2024-02-01
    ↓
Upcoming Plan 1: 2024-02-01 to 2024-03-01
    ↓
Upcoming Plan 2: 2024-03-01 to 2024-04-01
    ↓
Upcoming Plan 3: 2024-04-01 to 2024-05-01
```

### Important:
- ❌ Upcoming plans do NOT cancel free plans
- ❌ Upcoming plans NEVER have trials
- ✅ Payment is captured immediately
- ✅ Plans activate automatically on their start date

---

## Force Activation

### What is Force Activation?

Force activation allows users to immediately activate any upcoming plan, bypassing the scheduled start date.

**Endpoint**: `POST /api/v1/subscriptions/force-activate`

**Request**:
```json
{
  "subscription_id": 123,
  "tenant_id": 456
}
```

### Flow:

```
User Has Upcoming Plan(s)
    ↓
User Selects Plan to Activate Immediately
    ↓
POST /force-activate
    ↓
Find Upcoming Subscription by ID
    ↓
Get Current Active Subscription (if any)
    ↓
Cancel Current Active Subscription
    ↓
Activate Upcoming Plan:
  - start_date: Current UTC
  - end_date: start_date + billing cycle
  - status: 'Active'
    ↓
Adjust Remaining Upcoming Plans:
  - Recalculate start/end dates
  - Chain them sequentially from new active plan
    ↓
Create PlanUsage Record
    ↓
✅ Plan Activated Immediately
```

**Response**:
```json
{
  "success": true,
  "message": "Plan force activated successfully",
  "subscription": {
    "id": 123,
    "plan_name": "Pro Plan",
    "status": "Active",
    "start_date": "2024-01-10T00:00:00Z",
    "end_date": "2024-02-10T00:00:00Z"
  },
  "previous_subscription": {
    "id": 122,
    "plan_name": "Basic Plan",
    "status": "Cancelled"
  },
  "adjusted_upcoming_count": 2
}
```

---

## Key Business Rules

### Free Plans
- ✅ Automatically assigned on registration
- ✅ Start date = tenant creation date
- ✅ Never expire (end_date = null)
- ✅ Never have trials (trial_days = 0)
- ✅ Status always 'Active' (never 'Trial')
- ✅ Don't auto-renew
- ✅ Cancelled when user purchases paid plan ✅ **NEW**

### Paid Plans (First Purchase)
- ✅ Require PayPal payment
- ✅ May have trial if user never purchased before
- ✅ Trial uses Pay Later flow (authorize now, capture later)
- ✅ Status: 'Trial' → 'Active' (if trial) OR 'Active' (if no trial)
- ✅ Payment Status: 'Authorized' → 'Captured' (if trial) OR 'Captured' (if no trial)
- ✅ Auto-cancels any active free plan ✅ **NEW**

### Paid Plans (Subsequent Purchase)
- ✅ Never have trials
- ✅ Immediate payment capture
- ✅ Status: 'Active' immediately
- ✅ Auto-cancels any active free plan ✅ **NEW**

### Upcoming Plans
- ✅ Created when user has active paid plan
- ✅ Start when current plan ends
- ✅ Chained sequentially
- ✅ Never have trials
- ✅ Payment captured immediately
- ✅ Can be force-activated
- ❌ Don't cancel free plans (will cancel when activated)

### Trial Eligibility
- ✅ Only for paid plans
- ✅ Only for first-time paid plan purchasers
- ✅ Only if plan has trial_days > 0
- ❌ Never for free plans
- ❌ Never for returning paid customers
- ❌ Never for upcoming plans

### Subscription Status
- **Active**: Currently active subscription
- **Trial**: Trial period (payment authorized, not captured)
- **Upcoming**: Scheduled to start in the future
- **Cancelled**: Manually cancelled or replaced by new plan
- **Expired**: Ended naturally or trial payment capture failed

---

## Important Implementation Details

### 1. Free Plan Cancellation (NEW ✅)

When a paid plan is purchased and will be active/trial (not upcoming):
```javascript
if (!willBeUpcoming) {
  // Find active free plan
  const activeFreeSubscription = await Subscription.findOne({
    where: {
      tenant_id: effectiveTenantId,
      status: { [Op.in]: ['Active', 'Trial'] },
      [Op.or]: [
        { plan_type: 'Free' },
        { price: 0 }
      ]
    }
  });

  // Cancel it
  if (activeFreeSubscription) {
    await activeFreeSubscription.update({
      status: 'Cancelled',
      auto_renew: false
    });
  }
}
```

### 2. Trial Payment Capture (Cron Job)

A scheduled job runs periodically to capture authorized payments:
```javascript
// Find trials that ended
const endedTrials = await Subscription.findAll({
  where: {
    status: 'Trial',
    payment_status: 'Authorized',
    trial_end_date: { [Op.lte]: new Date() }
  }
});

// Capture each one
for (const trial of endedTrials) {
  const result = await paypalService.captureAuthorization(trial.authorization_id);
  
  if (result.success) {
    // Update to Active
    await trial.update({
      status: 'Active',
      payment_status: 'Captured',
      transaction_id: result.transaction_id
    });
  } else {
    // Mark as failed
    await trial.update({
      status: 'Expired',
      payment_status: 'Failed'
    });
  }
}
```

### 3. Upcoming Plan Activation (Cron Job - To Be Implemented)

Note: Automatic activation of upcoming plans when their start date arrives would require a cron job. Currently, they can only be activated manually via force-activate.

### 4. Plan Snapshot

All plan details are copied (snapshotted) to the subscription at creation time:
- plan_name, plan_type, price, currency, billing_cycle
- max_team_members, max_social_accounts, max_posts_per_month
- storage_limit_mb, supported_channels
- enable_ai_features, enable_approval_workflow, etc.

This ensures subscription details remain unchanged even if the plan is modified or deleted later.

---

## Database Fields

### Subscription Table Key Fields:
- `status`: 'Active', 'Trial', 'Upcoming', 'Cancelled', 'Expired'
- `payment_status`: 'Authorized', 'Captured', 'Failed' (for Pay Later flow)
- `authorization_id`: PayPal authorization ID (for Pay Later flow)
- `transaction_id`: PayPal transaction ID (when payment captured)
- `trial_end_date`: When trial ends (null if no trial)
- `start_date`: When subscription starts
- `end_date`: When subscription ends (null for free plans)
- `auto_renew`: Boolean (false for free plans)

---

## Summary

The current subscription system:
1. ✅ Automatically assigns free plans on registration
2. ✅ Supports paid plans with PayPal integration
3. ✅ Offers trials to first-time paid customers
4. ✅ Uses Pay Later flow (authorize now, capture after trial)
5. ✅ **Automatically cancels free plans when paid plans purchased** (FIXED)
6. ✅ Queues upcoming plans when user has active paid plan
7. ✅ Allows force-activation of upcoming plans
8. ✅ Maintains plan snapshots for data integrity
9. ✅ Provides comprehensive API responses with all details

**Latest Enhancement**: Free plans are now properly cancelled when users upgrade to paid plans, ensuring users only have one active subscription at a time.

