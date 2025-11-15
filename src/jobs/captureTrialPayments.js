/**
 * Cron Job: Capture Authorized Payments for Trial Subscriptions
 * 
 * This job runs periodically to automatically capture authorized PayPal payments
 * for trial subscriptions that have ended.
 * 
 * Schedule: Run every hour (or every 15 minutes for more timely captures)

 */

const { Subscription, PlanUsage } = require('../models');
const paypalService = require('../utils/paypalService');
const cashfreeService = require('../utils/cashfreeService');
const razorpayService = require('../utils/razorpayService');
const { getCurrentUTC } = require('../utils/dateUtils');
const cron = require('node-cron');
const { Op } = require('sequelize');

/**
 * Capture payments for trials that have ended
 * NOTE: This cron job is DISABLED - trials are now created without payment.
 * Payment is only required after trial ends (handled separately).
 */
// DISABLED: No longer needed since trials don't require payment authorization
// cron.schedule("*/15 * * * *", async () => {
//   console.log("🔁 Running trial payment capture cron...");
//   await captureTrialPayments();
// });
async function captureTrialPayments() {
  const startTime = new Date();
  console.log(`[${startTime.toISOString()}] Starting trial payment capture job...`);

  try {
    // Find all subscriptions that need payment capture (PayPal & Cashfree authorized)
    const subscriptionsToCapture = await Subscription.findAll({
      where: {
        status: 'Trial',
        payment_status: 'Authorized',
        trial_end_date: {
          [Op.lte]: getCurrentUTC()
        },
        next_payment_action: 'capture_after_trial',
        authorization_id: {
          [Op.ne]: null
        },
        provider: {
          [Op.in]: ['paypal', 'cashfree', 'razorpay']
        }
      },
      order: [['trial_end_date', 'ASC']] // Process oldest first
    });

    console.log(`Found ${subscriptionsToCapture.length} trial subscriptions ready for payment capture`);

    let successCount = 0;
    let failureCount = 0;
    const results = [];

    for (const subscription of subscriptionsToCapture) {
      try {
        console.log(`Processing subscription ${subscription.id} (Tenant: ${subscription.tenant_id}, Provider: ${subscription.provider})`);

        const provider = subscription.provider || 'paypal';
        let captureResult;

        if (provider === 'paypal') {
          captureResult = await paypalService.captureAuthorization(subscription.authorization_id);
        } else if (provider === 'cashfree') {
          captureResult = await cashfreeService.captureAuthorizedPayment(
            subscription.authorization_id,
            subscription.price
          );
        } else if (provider === 'razorpay') {
          captureResult = await razorpayService.capturePayment(
            subscription.authorization_id,
            subscription.price
          );
        } else {
          throw new Error(`Unsupported provider: ${provider}`);
        }

        // Check if authorization was already captured
        if (!captureResult.success && (captureResult.error === 'AUTHORIZATION_ALREADY_CAPTURED' || captureResult.error === 'PAYMENT_ALREADY_CAPTURED')) {
          console.log(`ℹ️  Authorization already captured for subscription ${subscription.id}. Updating subscription status.`);
          
          // Authorization was already captured (possibly manually or by another process)
          // Update subscription to Active status
          const actualStartDate = subscription.trial_end_date;
          const newEndDate = subscription.billing_cycle === 'Yearly'
            ? new Date(actualStartDate.getTime() + 365 * 24 * 60 * 60 * 1000)
            : new Date(actualStartDate.getTime() + 30 * 24 * 60 * 60 * 1000);
          const newRenewalDate = new Date(newEndDate);

          await subscription.update({
            status: 'Active',
            payment_status: 'Captured',
            start_date: actualStartDate,
            end_date: newEndDate,
            renewal_date: newRenewalDate,
            next_payment_action: null,
            payment_retry_count: 0
          });

          // Update PlanUsage - usage is tenant-based
          const existingUsage = await PlanUsage.findOne({
            where: { tenant_id: subscription.tenant_id }
          });

          if (existingUsage) {
            await existingUsage.update({
              reset_date: actualStartDate
            });
          } else {
            await PlanUsage.create({
              tenant_id: subscription.tenant_id,
              posts_used: '',
              social_accounts_used: 0,
              storage_used_mb: 0,
            no_of_tenant: 0,
              reset_date: actualStartDate
            });
          }

          successCount++;
          results.push({
            subscription_id: subscription.id,
            tenant_id: subscription.tenant_id,
            status: 'success',
            note: 'Authorization was already captured, subscription updated'
          });

          console.log(`✅ Updated subscription ${subscription.id} to Active (authorization was already captured)`);
          continue; // Skip to next subscription
        }

        if (captureResult.success && (captureResult.status === 'COMPLETED' || captureResult.status === 'captured' || captureResult.capture_status === 'COMPLETED')) {
          // Calculate new dates based on trial end date
          const actualStartDate = subscription.trial_end_date;
          const newEndDate = subscription.billing_cycle === 'Yearly'
            ? new Date(actualStartDate.getTime() + 365 * 24 * 60 * 60 * 1000)
            : new Date(actualStartDate.getTime() + 30 * 24 * 60 * 60 * 1000);
          const newRenewalDate = new Date(newEndDate);

          // Update subscription to Active
          await subscription.update({
            status: 'Active',
            payment_status: 'Captured',
            start_date: actualStartDate,
            end_date: newEndDate,
            renewal_date: newRenewalDate,
            transaction_id: captureResult.transaction_id,
            next_payment_action: null,
            payment_retry_count: 0
          });

          // Create or update PlanUsage record for activated subscription - usage is tenant-based
          const existingUsage = await PlanUsage.findOne({
            where: { tenant_id: subscription.tenant_id }
          });

          if (existingUsage) {
            // Update reset_date to actual start date
            await existingUsage.update({
              reset_date: actualStartDate
            });
          } else {
            // Create new usage record - usage is tenant-based
            await PlanUsage.create({
              tenant_id: subscription.tenant_id,
              posts_used: 0,
              social_accounts_used: 0,
              storage_used_mb: 0,
            no_of_tenant: 0,
              reset_date: actualStartDate
            });
          }

          successCount++;
          results.push({
            subscription_id: subscription.id,
            tenant_id: subscription.tenant_id,
            status: 'success',
            transaction_id: captureResult.transaction_id
          });

          console.log(`✅ Successfully captured payment for subscription ${subscription.id}`);
        } else {
          // Capture failed
          const retryCount = (subscription.payment_retry_count || 0) + 1;
          const maxRetries = 3;

          if (retryCount >= maxRetries) {
            // Max retries reached - mark as failed
            
            // For Cashfree, void the authorization if capture failed
            if (provider === 'cashfree') {
              console.log(`Attempting to void Cashfree authorization for subscription ${subscription.id}`);
              const voidResult = await cashfreeService.voidAuthorization(subscription.authorization_id);
              if (voidResult.success) {
                console.log(`✅ Successfully voided Cashfree authorization for subscription ${subscription.id}`);
              } else {
                console.warn(`⚠️ Failed to void Cashfree authorization: ${voidResult.message}`);
              }
            }
            // Note: Razorpay doesn't have a void API - authorization expires automatically after 5 days
            
            await subscription.update({
              status: 'Expired',
              payment_status: 'Failed',
              payment_retry_count: retryCount
            });

            failureCount++;
            results.push({
              subscription_id: subscription.id,
              tenant_id: subscription.tenant_id,
              status: 'failed',
              reason: captureResult.error || 'Max retries reached',
              retry_count: retryCount,
              voided: provider === 'cashfree'
            });

            console.error(`❌ Failed to capture payment for subscription ${subscription.id} after ${retryCount} retries`);
            
            // TODO: Send notification to user about payment failure
          } else {
            // Increment retry count and try again later
            await subscription.update({
              payment_retry_count: retryCount
            });

            console.warn(`⚠️ Payment capture failed for subscription ${subscription.id}, retry ${retryCount}/${maxRetries}`);
          }
        }
      } catch (error) {
        console.error(`Error processing subscription ${subscription.id}:`, error);
        
        const retryCount = (subscription.payment_retry_count || 0) + 1;
        const maxRetries = 3;

        if (retryCount >= maxRetries) {
          await subscription.update({
            status: 'Expired',
            payment_status: 'Failed',
            payment_retry_count: retryCount
          });

          failureCount++;
          results.push({
            subscription_id: subscription.id,
            tenant_id: subscription.tenant_id,
            status: 'error',
            error: error.message,
            retry_count: retryCount
          });
        } else {
          await subscription.update({
            payment_retry_count: retryCount
          });
        }
      }
    }

    const endTime = new Date();
    const duration = endTime - startTime;

    console.log(`[${endTime.toISOString()}] Trial payment capture job completed:`);
    console.log(`  - Total Processed: ${subscriptionsToCapture.length}`);
    console.log(`  - Success: ${successCount}`);
    console.log(`  - Failed: ${failureCount}`);
    console.log(`  - Duration: ${duration}ms`);

    return {
      success: true,
      processed: subscriptionsToCapture.length,
      success_count: successCount,
      failure_count: failureCount,
      results
    };
  } catch (error) {
    console.error('Error in captureTrialPayments job:', error);
    throw error;
  }
}

// If running as standalone script
if (require.main === module) {
  captureTrialPayments()
    .then((result) => {
      console.log('Job completed:', result);
      process.exit(0);
    })
    .catch((error) => {
      console.error('Job failed:', error);
      process.exit(1);
    });
}

module.exports = {
  captureTrialPayments
};

