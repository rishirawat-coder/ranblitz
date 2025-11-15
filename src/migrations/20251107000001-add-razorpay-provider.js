'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      console.log('🔄 Starting migration to add razorpay provider...');

      // Step 1: Create new enum type with razorpay added
      await queryInterface.sequelize.query(
        `CREATE TYPE "enum_subscriptions_provider_new" AS ENUM('stripe', 'paypal', 'cashfree', 'razorpay', 'manual')`,
        { transaction }
      );
      console.log('✅ Created new provider enum type with razorpay');

      // Step 2: Update the column to use the new enum type
      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions ALTER COLUMN provider DROP DEFAULT`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions 
         ALTER COLUMN provider TYPE "enum_subscriptions_provider_new" 
         USING provider::text::"enum_subscriptions_provider_new"`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions ALTER COLUMN provider SET DEFAULT 'manual'`,
        { transaction }
      );
      console.log('✅ Updated provider column to use new enum');

      // Step 3: Drop the old enum and rename the new one
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS "enum_subscriptions_provider"`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TYPE "enum_subscriptions_provider_new" RENAME TO "enum_subscriptions_provider"`,
        { transaction }
      );
      console.log('✅ Replaced old enum with new enum including razorpay');

      await transaction.commit();
      console.log('✅ Migration completed successfully - razorpay provider added');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      console.log('🔄 Rolling back razorpay provider migration...');

      // Create the old enum without razorpay
      await queryInterface.sequelize.query(
        `CREATE TYPE "enum_subscriptions_provider_old" AS ENUM('stripe', 'paypal', 'cashfree', 'manual')`,
        { transaction }
      );

      // Update column to use old enum
      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions ALTER COLUMN provider DROP DEFAULT`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions 
         ALTER COLUMN provider TYPE "enum_subscriptions_provider_old" 
         USING provider::text::"enum_subscriptions_provider_old"`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions ALTER COLUMN provider SET DEFAULT 'manual'`,
        { transaction }
      );

      // Drop new enum and rename old one back
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS "enum_subscriptions_provider"`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TYPE "enum_subscriptions_provider_old" RENAME TO "enum_subscriptions_provider"`,
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Rollback completed successfully');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Rollback failed:', error);
      throw error;
    }
  }
};

