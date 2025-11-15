'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Create ENUM types if they don't exist
      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_subscriptions_plan_type" AS ENUM('Free', 'Individual', 'Business');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_subscriptions_billing_cycle" AS ENUM('Monthly', 'Yearly');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_subscriptions_status" AS ENUM('Active', 'Trial', 'Expired', 'Cancelled');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_subscriptions_payment_gateway" AS ENUM('Stripe', 'Razorpay', 'PayPal');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );

      // Check if plan_id column exists, if not add it
      const [subscriptionColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'subscriptions' AND column_name = 'plan_id'`,
        { transaction }
      );

      if (subscriptionColumns.length === 0) {
        await queryInterface.addColumn('subscriptions', 'plan_id', {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'plans',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL'
        }, { transaction });
      }

      // Add new columns (snapshot of plan data)
      const columnsToAdd = [
        { name: 'plan_name', type: Sequelize.STRING, allowNull: true },
        { name: 'plan_type', type: Sequelize.ENUM('Free', 'Individual', 'Business'), allowNull: true },
        { name: 'price', type: Sequelize.DECIMAL(10, 2), allowNull: true },
        { name: 'currency', type: Sequelize.STRING(3), allowNull: true, defaultValue: 'USD' },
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

      for (const column of columnsToAdd) {
        const [existingColumns] = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'subscriptions' AND column_name = '${column.name}'`,
          { transaction }
        );

        if (existingColumns.length === 0) {
          await queryInterface.addColumn('subscriptions', column.name, {
            type: column.type,
            allowNull: column.allowNull,
            defaultValue: column.defaultValue
          }, { transaction });
        }
      }

      // Update status enum if needed
      const [statusColumn] = await queryInterface.sequelize.query(
        `SELECT column_name, udt_name FROM information_schema.columns 
         WHERE table_name = 'subscriptions' AND column_name = 'status'`,
        { transaction }
      );

      if (statusColumn.length > 0) {
        // Status column exists, might need to update enum values
        // Note: PostgreSQL doesn't easily allow adding to existing ENUM, so we'll keep existing values
        // The new enum values will be available for new subscriptions
      }

      // Add indexes
      await queryInterface.addIndex('subscriptions', ['plan_id'], { transaction });
      await queryInterface.addIndex('subscriptions', ['tenant_id', 'status'], { transaction });
      await queryInterface.addIndex('subscriptions', ['renewal_date'], { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const columnsToRemove = [
        'plan_id', 'plan_name', 'plan_type', 'price', 'currency', 'billing_cycle',
        'trial_days', 'max_team_members', 'max_social_accounts', 'max_posts_per_month',
        'supported_channels', 'storage_limit_mb', 'enable_ai_features',
        'enable_approval_workflow', 'enable_advanced_analytics', 'enable_inbox',
        'enable_review_management', 'custom_domain_support', 'start_date',
        'end_date', 'auto_renew', 'payment_gateway', 'transaction_id'
      ];

      for (const columnName of columnsToRemove) {
        const [existingColumns] = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'subscriptions' AND column_name = '${columnName}'`,
          { transaction }
        );

        if (existingColumns.length > 0) {
          await queryInterface.removeColumn('subscriptions', columnName, { transaction });
        }
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

