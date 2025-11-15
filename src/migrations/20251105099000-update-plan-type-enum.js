'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check current enum values
      const [currentEnum] = await queryInterface.sequelize.query(
        `SELECT enumlabel FROM pg_enum 
         WHERE enumtypid = (SELECT oid FROM pg_type WHERE typname = 'enum_plans_plan_type')`,
        { transaction }
      );

      const currentValues = currentEnum.map(e => e.enumlabel);
      console.log('Current plan_type enum values:', currentValues);

      // Check if we need to update
      if (!currentValues.includes('Individual') || !currentValues.includes('Business')) {
        // First, we need to add new enum values
        // Note: PostgreSQL requires enum values to be committed before use
        
        // Add 'Individual' if it doesn't exist
        if (!currentValues.includes('Individual')) {
          await queryInterface.sequelize.query(
            `ALTER TYPE enum_plans_plan_type ADD VALUE 'Individual'`,
            { transaction }
          );
          console.log('✅ Added Individual to plan_type enum');
        }

        // Add 'Business' if it doesn't exist
        if (!currentValues.includes('Business')) {
          await queryInterface.sequelize.query(
            `ALTER TYPE enum_plans_plan_type ADD VALUE 'Business'`,
            { transaction }
          );
          console.log('✅ Added Business to plan_type enum');
        }

        // Commit enum changes first (PostgreSQL requires this)
        await transaction.commit();
        console.log('✅ Committed enum changes');

        // Start a new transaction for data updates
        const updateTransaction = await queryInterface.sequelize.transaction();

        try {
          // Update existing 'Paid' records to 'Individual' if needed
          await queryInterface.sequelize.query(
            `UPDATE plans SET plan_type = 'Individual' WHERE plan_type = 'Paid'`,
            { transaction: updateTransaction }
          );

          // Update existing 'Custom' records to 'Business' if needed
          await queryInterface.sequelize.query(
            `UPDATE plans SET plan_type = 'Business' WHERE plan_type = 'Custom'`,
            { transaction: updateTransaction }
          );

          // Update subscriptions table as well
          const [subscriptionEnum] = await queryInterface.sequelize.query(
            `SELECT enumlabel FROM pg_enum 
             WHERE enumtypid = (SELECT oid FROM pg_type WHERE typname = 'enum_subscriptions_plan_type')`,
            { transaction: updateTransaction }
          );

          if (subscriptionEnum.length > 0) {
            const subscriptionValues = subscriptionEnum.map(e => e.enumlabel);
            
            // Add new values to subscriptions enum (need to commit first)
            if (!subscriptionValues.includes('Individual')) {
              await queryInterface.sequelize.query(
                `ALTER TYPE enum_subscriptions_plan_type ADD VALUE 'Individual'`,
                { transaction: updateTransaction }
              );
            }

            if (!subscriptionValues.includes('Business')) {
              await queryInterface.sequelize.query(
                `ALTER TYPE enum_subscriptions_plan_type ADD VALUE 'Business'`,
                { transaction: updateTransaction }
              );
            }

            // Commit enum changes for subscriptions
            await updateTransaction.commit();
            const subUpdateTransaction = await queryInterface.sequelize.transaction();

            try {
              // Update subscriptions
              await queryInterface.sequelize.query(
                `UPDATE subscriptions SET plan_type = 'Individual' WHERE plan_type = 'Paid'`,
                { transaction: subUpdateTransaction }
              );

              await queryInterface.sequelize.query(
                `UPDATE subscriptions SET plan_type = 'Business' WHERE plan_type = 'Custom'`,
                { transaction: subUpdateTransaction }
              );

              await subUpdateTransaction.commit();
            } catch (error) {
              await subUpdateTransaction.rollback();
              throw error;
            }
          } else {
            await updateTransaction.commit();
          }

          console.log('✅ Updated plan and subscription data');
        } catch (error) {
          await updateTransaction.rollback();
          throw error;
        }
      } else {
        console.log('ℹ️  Plan type enum already has Individual and Business values');
        await transaction.commit();
      }
      console.log('✅ Migration completed: Updated plan_type enum');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    // Note: PostgreSQL doesn't easily support removing enum values
    // We'll revert the data changes but keep the enum values
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Revert data changes
      await queryInterface.sequelize.query(
        `UPDATE plans SET plan_type = 'Paid' WHERE plan_type = 'Individual'`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `UPDATE plans SET plan_type = 'Custom' WHERE plan_type = 'Business'`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `UPDATE subscriptions SET plan_type = 'Paid' WHERE plan_type = 'Individual'`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `UPDATE subscriptions SET plan_type = 'Custom' WHERE plan_type = 'Business'`,
        { transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

