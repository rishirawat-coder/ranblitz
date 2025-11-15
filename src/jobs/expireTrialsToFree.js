/**
 * Cron Job: Move Expired Trial Subscriptions to Free Plan
 * 
 * This job runs periodically to automatically move users with expired trial subscriptions
 * to the free plan. When a trial subscription expires, the user is downgraded to the free plan.
 * 
 * Schedule: Run every hour (or every 15 minutes for more timely processing)
 */

const { Subscription, Plan, PlanUsage, Tenant } = require('../models');
const { getCurrentUTC } = require('../utils/dateUtils');
const cron = require('node-cron');
const { Op } = require('sequelize');

/**
 * Move expired trial subscriptions to free plan
 */
async function expireTrialsToFree() {
  const startTime = new Date();
  console.log(`[${startTime.toISOString()}] Starting expired trial to free plan conversion job...`);

  try {
    // Find all expired trial subscriptions
    const expiredTrials = await Subscription.findAll({
      where: {
        status: 'Trial',
        trial_end_date: {
          [Op.lte]: getCurrentUTC() // Trial has ended
        }
      },
      order: [['trial_end_date', 'ASC']] // Process oldest first
    });

    console.log(`Found ${expiredTrials.length} expired trial subscriptions to convert to free plan`);

    if (expiredTrials.length === 0) {
      console.log('No expired trials found. Job completed.');
      return;
    }

    // Find the default free plan
    const freePlan = await Plan.findOne({
      where: {
        plan_type: 'Free',
        is_active: true
      },
      order: [['created_at', 'ASC']] // Get the first free plan if multiple exist
    });

    if (!freePlan) {
      console.error('❌ No active free plan found. Cannot convert expired trials to free plan.');
      return;
    }

    let successCount = 0;
    let errorCount = 0;

    for (const trialSubscription of expiredTrials) {
      try {
        console.log(`Processing expired trial subscription ${trialSubscription.id} for tenant ${trialSubscription.tenant_id}`);

        // Check if tenant already has an active free plan (shouldn't happen, but safety check)
        const existingActiveSubscription = await Subscription.findOne({
          where: {
            tenant_id: trialSubscription.tenant_id,
            status: { [Op.in]: ['Active', 'Trial'] },
            id: { [Op.ne]: trialSubscription.id } // Exclude current trial subscription
          }
        });

        if (existingActiveSubscription) {
          console.log(`⚠️  Tenant ${trialSubscription.tenant_id} already has an active subscription ${existingActiveSubscription.id}. Cancelling expired trial only.`);
          
          // Just cancel the expired trial
          await trialSubscription.update({
            status: 'Expired',
            auto_renew: false
          });
          
          successCount++;
          continue;
        }

        // Get tenant to use its creation date as start date for free plan
        const tenant = await Tenant.findByPk(trialSubscription.tenant_id);
        if (!tenant) {
          console.warn(`⚠️  Tenant ${trialSubscription.tenant_id} not found. Skipping subscription ${trialSubscription.id}.`);
          errorCount++;
          continue;
        }

        // For free plans: use tenant creation date or current date, no expiration
        const startDate = tenant.created_at ? new Date(tenant.created_at) : getCurrentUTC();
        const endDate = null; // Free plans don't expire
        const renewalDate = null; // Free plans don't expire
        const trialEndDate = null; // Free plans don't have trials

        // Cancel the expired trial subscription
        await trialSubscription.update({
          status: 'Expired',
          auto_renew: false
        });

        console.log(`✅ Cancelled expired trial subscription ${trialSubscription.id}`);

        // Create new free plan subscription
        const freeSubscription = await Subscription.create({
          tenant_id: trialSubscription.tenant_id,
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
          provider: 'manual'
        });

        // Usage is tenant-based, not subscription-based
        // Usage is created during signup - do not create or transfer usage records here
        // Existing tenant usage persists across subscription changes

        console.log(`✅ Successfully converted expired trial subscription ${trialSubscription.id} to free plan subscription ${freeSubscription.id} for tenant ${trialSubscription.tenant_id}`);
        successCount++;

      } catch (error) {
        console.error(`❌ Error processing expired trial subscription ${trialSubscription.id} for tenant ${trialSubscription.tenant_id}:`, error);
        errorCount++;
      }
    }

    const endTime = new Date();
    const duration = (endTime - startTime) / 1000;
    
    console.log(`\n✅ Expired trial to free plan conversion job completed:`);
    console.log(`   - Total expired trials processed: ${expiredTrials.length}`);
    console.log(`   - Successfully converted: ${successCount}`);
    console.log(`   - Errors: ${errorCount}`);
    console.log(`   - Duration: ${duration.toFixed(2)}s`);
    console.log(`[${endTime.toISOString()}] Job finished\n`);

  } catch (error) {
    console.error('❌ Fatal error in expired trial to free plan conversion job:', error);
    throw error;
  }
}

// Schedule the cron job to run every hour
// Format: minute hour day month day-of-week
// "0 * * * *" = every hour at minute 0
// "*/15 * * * *" = every 15 minutes (for more timely processing)
cron.schedule("0 * * * *", async () => {
  console.log("🔄 Running expired trial to free plan conversion cron...");
  await expireTrialsToFree();
});

// Export the function for manual execution if needed
module.exports = { expireTrialsToFree };

