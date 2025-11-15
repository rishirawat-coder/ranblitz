/**
 * Cron Job: Handle Expired Subscriptions
 * 
 * This job runs periodically to automatically handle expired subscriptions:
 * 1. If user has an upcoming plan → activate the next upcoming plan
 * 2. If user has no upcoming plan → move user to free plan
 * 
 * Schedule: Run every hour (or every 15 minutes for more timely processing)
 */

const { Subscription, Plan, Tenant } = require('../models');
const { getCurrentUTC } = require('../utils/dateUtils');
const cron = require('node-cron');
const { Op } = require('sequelize');

/**
 * Handle expired subscriptions
 */
async function handleExpiredSubscriptions() {
  const startTime = new Date();
  console.log(`[${startTime.toISOString()}] Starting expired subscriptions handling job...`);

  try {
    // Find all expired active subscriptions (not trials, not already expired/cancelled)
    const expiredSubscriptions = await Subscription.findAll({
      where: {
        status: 'Active',
        end_date: {
          [Op.lte]: getCurrentUTC(), // Subscription has ended
          [Op.ne]: null // end_date is not null (free plans have null end_date)
        }
      },
      order: [['end_date', 'ASC']] // Process oldest first
    });

    console.log(`Found ${expiredSubscriptions.length} expired subscriptions to handle`);

    if (expiredSubscriptions.length === 0) {
      console.log('No expired subscriptions found. Job completed.');
      return;
    }

    // Find the default free plan (for users without upcoming plans)
    const freePlan = await Plan.findOne({
      where: {
        plan_type: 'Free',
        is_active: true
      },
      order: [['created_at', 'ASC']] // Get the first free plan if multiple exist
    });

    if (!freePlan) {
      console.error('❌ No active free plan found. Cannot move users to free plan.');
    }

    let activatedUpcomingCount = 0;
    let movedToFreeCount = 0;
    let errorCount = 0;

    for (const expiredSubscription of expiredSubscriptions) {
      try {
        console.log(`Processing expired subscription ${expiredSubscription.id} for tenant ${expiredSubscription.tenant_id}`);

        // Check if tenant has any upcoming subscriptions
        const upcomingSubscriptions = await Subscription.findAll({
          where: {
            tenant_id: expiredSubscription.tenant_id,
            status: 'Upcoming'
          },
          order: [['start_date', 'ASC']] // Get the first upcoming subscription
        });

        if (upcomingSubscriptions.length > 0) {
          // User has upcoming plan(s) - activate the first one
          const nextUpcoming = upcomingSubscriptions[0];
          
          console.log(`Tenant ${expiredSubscription.tenant_id} has upcoming subscription ${nextUpcoming.id}. Activating it...`);

          const activationDate = getCurrentUTC();
          
          // Calculate new dates based on activation date
          const newStartDate = activationDate;
          const newEndDate = nextUpcoming.billing_cycle === 'Yearly'
            ? new Date(activationDate.getTime() + 365 * 24 * 60 * 60 * 1000)
            : new Date(activationDate.getTime() + 30 * 24 * 60 * 60 * 1000);
          const newRenewalDate = null; // No automatic renewal

          // Cancel the expired subscription
          await expiredSubscription.update({
            status: 'Expired',
            auto_renew: false
          });

          console.log(`✅ Cancelled expired subscription ${expiredSubscription.id}`);

          // Activate the upcoming subscription
          await nextUpcoming.update({
            status: 'Active',
            start_date: newStartDate,
            end_date: newEndDate,
            renewal_date: newRenewalDate,
            auto_renew: false,
            remark: `Auto-activated on ${activationDate.toISOString()} after previous subscription expired. Original start date was ${nextUpcoming.start_date ? new Date(nextUpcoming.start_date).toISOString() : 'N/A'}.`
          });

          // Adjust dates for remaining upcoming subscriptions
          const remainingUpcoming = upcomingSubscriptions.slice(1); // Skip the first one (already activated)
          let referenceEndDate = newEndDate;
          
          for (const upcoming of remainingUpcoming) {
            const newStart = new Date(referenceEndDate);
            const newEnd = upcoming.billing_cycle === 'Yearly'
              ? new Date(newStart.getTime() + 365 * 24 * 60 * 60 * 1000)
              : new Date(newStart.getTime() + 30 * 24 * 60 * 60 * 1000);
            
            await upcoming.update({
              start_date: newStart,
              end_date: newEnd,
              renewal_date: null
            });
            
            referenceEndDate = newEnd;
            console.log(`Adjusted upcoming subscription ${upcoming.id} dates`);
          }

          console.log(`✅ Successfully activated upcoming subscription ${nextUpcoming.id} for tenant ${expiredSubscription.tenant_id}`);
          activatedUpcomingCount++;

        } else {
          // No upcoming plan - move user to free plan
          if (!freePlan) {
            console.warn(`⚠️  No free plan available. Cannot move tenant ${expiredSubscription.tenant_id} to free plan.`);
            errorCount++;
            continue;
          }

          console.log(`Tenant ${expiredSubscription.tenant_id} has no upcoming plan. Moving to free plan...`);

          // Check if tenant already has an active free plan (shouldn't happen, but safety check)
          const existingActiveSubscription = await Subscription.findOne({
            where: {
              tenant_id: expiredSubscription.tenant_id,
              status: { [Op.in]: ['Active', 'Trial'] },
              id: { [Op.ne]: expiredSubscription.id } // Exclude current expired subscription
            }
          });

          if (existingActiveSubscription) {
            console.log(`⚠️  Tenant ${expiredSubscription.tenant_id} already has an active subscription ${existingActiveSubscription.id}. Cancelling expired subscription only.`);
            
            // Just cancel the expired subscription
            await expiredSubscription.update({
              status: 'Expired',
              auto_renew: false
            });
            
            activatedUpcomingCount++; // Count as processed
            continue;
          }

          // Get tenant to use its creation date as start date for free plan
          const tenant = await Tenant.findByPk(expiredSubscription.tenant_id);
          if (!tenant) {
            console.warn(`⚠️  Tenant ${expiredSubscription.tenant_id} not found. Skipping subscription ${expiredSubscription.id}.`);
            errorCount++;
            continue;
          }

          // For free plans: use tenant creation date or current date, no expiration
          const startDate = tenant.created_at ? new Date(tenant.created_at) : getCurrentUTC();
          const endDate = null; // Free plans don't expire
          const renewalDate = null; // Free plans don't expire
          const trialEndDate = null; // Free plans don't have trials

          // Cancel the expired subscription
          await expiredSubscription.update({
            status: 'Expired',
            auto_renew: false
          });

          console.log(`✅ Cancelled expired subscription ${expiredSubscription.id}`);

          // Create new free plan subscription
          const freeSubscription = await Subscription.create({
            tenant_id: expiredSubscription.tenant_id,
            plan_id: freePlan.id,
            plan_name: freePlan.plan_name,
            plan_type: freePlan.plan_type,
            price: freePlan.price,
            currency: freePlan.currency || 'USD',
            billing_cycle: freePlan.billing_cycle,
            trial_days: 0, // Free plans always have 0 trial days
            max_social_accounts: freePlan.max_social_accounts,
            max_posts_per_month: freePlan.max_posts_per_month,
          no_of_tenant: freePlan.no_of_tenant,
            supported_channels: freePlan.supported_channels,
            storage_limit_mb: freePlan.storage_limit_mb,
            enable_ai_features: freePlan.enable_ai_features,
            enable_approval_workflow: freePlan.enable_approval_workflow,
            enable_advanced_analytics: freePlan.enable_advanced_analytics,
            enable_inbox: freePlan.enable_inbox,
            enable_review_management: freePlan.enable_review_management,
            custom_domain_support: freePlan.custom_domain_support,
            start_date: startDate,
            end_date: endDate, // null - free plans don't expire
            renewal_date: renewalDate, // null - free plans don't expire
            status: 'Active', // Free plans are always Active
            auto_renew: false, // Free plans don't auto-renew
            payment_gateway: null,
            transaction_id: null,
            authorization_id: null,
            payment_status: null,
            next_payment_action: null,
            payment_retry_count: 0,
            trial_end_date: trialEndDate, // null - free plans don't have trials
            provider: 'manual',
            remark: `Auto-moved to free plan on ${getCurrentUTC().toISOString()} after subscription ${expiredSubscription.id} expired.`
          });

          // Usage is tenant-based, not subscription-based
          // Usage is created during signup - do not create or transfer usage records here
          // Existing tenant usage persists across subscription changes

          console.log(`✅ Successfully moved tenant ${expiredSubscription.tenant_id} to free plan subscription ${freeSubscription.id}`);
          movedToFreeCount++;

        }

      } catch (error) {
        console.error(`❌ Error processing expired subscription ${expiredSubscription.id} for tenant ${expiredSubscription.tenant_id}:`, error);
        errorCount++;
      }
    }

    const endTime = new Date();
    const duration = (endTime - startTime) / 1000;
    
    console.log(`\n✅ Expired subscriptions handling job completed:`);
    console.log(`   - Total expired subscriptions processed: ${expiredSubscriptions.length}`);
    console.log(`   - Upcoming plans activated: ${activatedUpcomingCount}`);
    console.log(`   - Moved to free plan: ${movedToFreeCount}`);
    console.log(`   - Errors: ${errorCount}`);
    console.log(`   - Duration: ${duration.toFixed(2)}s`);
    console.log(`[${endTime.toISOString()}] Job finished\n`);

  } catch (error) {
    console.error('❌ Fatal error in expired subscriptions handling job:', error);
    throw error;
  }
}

// Schedule the cron job to run every hour
// Format: minute hour day month day-of-week
// "0 * * * *" = every hour at minute 0
// "*/15 * * * *" = every 15 minutes (for more timely processing)
cron.schedule("0 * * * *", async () => {
  console.log("🔄 Running expired subscriptions handling cron...");
  await handleExpiredSubscriptions();
});

// Export the function for manual execution if needed
module.exports = { handleExpiredSubscriptions };

