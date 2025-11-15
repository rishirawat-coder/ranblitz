'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Step 1: Add enum values (must be committed separately)
    // Check current enum values
    const [enumValues] = await queryInterface.sequelize.query(
      `SELECT e.enumlabel 
       FROM pg_type t 
       JOIN pg_enum e ON t.oid = e.enumtypid 
       WHERE t.typname = 'enum_subscriptions_status'
       ORDER BY e.enumsortorder`
    );

    const existingValues = enumValues.map(row => row.enumlabel);
    console.log('Current enum values:', existingValues);

    // Add missing enum values (must be done outside transaction)
    const requiredValues = ['Active', 'Trial', 'Expired', 'Cancelled'];
    const missingValues = requiredValues.filter(val => !existingValues.includes(val));

    for (const value of missingValues) {
      try {
        await queryInterface.sequelize.query(
          `ALTER TYPE "enum_subscriptions_status" ADD VALUE IF NOT EXISTS '${value}'`
        );
        console.log(`✅ Added enum value: ${value}`);
      } catch (error) {
        console.log(`⚠️ Could not add enum value ${value}:`, error.message);
      }
    }

    // Step 2: Now update data and add columns in a transaction
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // 1. Add currency column if it doesn't exist
      const [currencyColumn] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'subscriptions' AND column_name = 'currency'`,
        { transaction }
      );

      if (currencyColumn.length === 0) {
        await queryInterface.addColumn('subscriptions', 'currency', {
          type: Sequelize.STRING(3),
          allowNull: true,
          defaultValue: 'USD',
          comment: 'Currency code (ISO 4217 format, e.g., USD, EUR, GBP, INR)'
        }, { transaction });
        console.log('✅ Added currency column to subscriptions table');
      }

      // 2. Update existing data to use capitalized values
      const lowercaseMapping = {
        'active': 'Active',
        'inactive': 'Cancelled', // Map inactive to Cancelled
        'trial': 'Trial',
        'expired': 'Expired'
      };

      for (const [oldValue, newValue] of Object.entries(lowercaseMapping)) {
        if (existingValues.includes(oldValue)) {
          await queryInterface.sequelize.query(
            `UPDATE subscriptions SET status = '${newValue}' WHERE status = '${oldValue}'`,
            { transaction }
          );
          console.log(`✅ Updated ${oldValue} → ${newValue}`);
        }
      }

      // 5. Ensure all required columns exist (double-check)
      const requiredColumns = [
        { name: 'plan_id', type: Sequelize.INTEGER, allowNull: true },
        { name: 'plan_name', type: Sequelize.STRING, allowNull: true },
        { name: 'plan_type', type: Sequelize.ENUM('Free', 'Individual', 'Business'), allowNull: true },
        { name: 'price', type: Sequelize.DECIMAL(10, 2), allowNull: true },
        { name: 'billing_cycle', type: Sequelize.ENUM('Monthly', 'Yearly'), allowNull: true },
        { name: 'trial_days', type: Sequelize.INTEGER, allowNull: true },
        { name: 'max_team_members', type: Sequelize.INTEGER, allowNull: true },
        { name: 'max_social_accounts', type: Sequelize.INTEGER, allowNull: true },
        { name: 'max_posts_per_month', type: Sequelize.INTEGER, allowNull: true },
        { name: 'supported_channels', type: Sequelize.JSONB, allowNull: true },
        { name: 'storage_limit_mb', type: Sequelize.INTEGER, allowNull: true },
        { name: 'enable_ai_features', type: Sequelize.BOOLEAN, allowNull: true },
        { name: 'enable_approval_workflow', type: Sequelize.BOOLEAN, allowNull: true },
        { name: 'enable_advanced_analytics', type: Sequelize.BOOLEAN, allowNull: true },
        { name: 'enable_inbox', type: Sequelize.BOOLEAN, allowNull: true },
        { name: 'enable_review_management', type: Sequelize.BOOLEAN, allowNull: true },
        { name: 'custom_domain_support', type: Sequelize.BOOLEAN, allowNull: true },
        { name: 'start_date', type: Sequelize.DATE, allowNull: true },
        { name: 'end_date', type: Sequelize.DATE, allowNull: true },
        { name: 'auto_renew', type: Sequelize.BOOLEAN, allowNull: true, defaultValue: true },
        { name: 'payment_gateway', type: Sequelize.ENUM('Stripe', 'Razorpay', 'PayPal'), allowNull: true },
        { name: 'transaction_id', type: Sequelize.STRING, allowNull: true }
      ];

      for (const column of requiredColumns) {
        const [existing] = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'subscriptions' AND column_name = '${column.name}'`,
          { transaction }
        );

        if (existing.length === 0) {
          try {
            await queryInterface.addColumn('subscriptions', column.name, {
              type: column.type,
              allowNull: column.allowNull,
              defaultValue: column.defaultValue
            }, { transaction });
            console.log(`✅ Added column: ${column.name}`);
          } catch (error) {
            console.log(`⚠️ Could not add column ${column.name}:`, error.message);
          }
        }
      }

      await transaction.commit();
      console.log('✅ Migration completed successfully');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Revert data changes (lowercase back)
      const uppercaseMapping = {
        'Active': 'active',
        'Trial': 'trial',
        'Expired': 'expired',
        'Cancelled': 'inactive'
      };

      for (const [newValue, oldValue] of Object.entries(uppercaseMapping)) {
        await queryInterface.sequelize.query(
          `UPDATE subscriptions SET status = '${oldValue}' WHERE status = '${newValue}'`,
          { transaction }
        );
      }

      // Note: We don't remove enum values or columns in down migration
      // to avoid breaking existing data
      
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};
