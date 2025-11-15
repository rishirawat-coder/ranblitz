'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Create ENUM types
      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_plans_plan_type" AS ENUM('Free', 'Individual', 'Business');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_plans_billing_cycle" AS ENUM('Monthly', 'Yearly');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );

      // Create plans table
      await queryInterface.createTable('plans', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false
        },
        plan_name: {
          type: Sequelize.STRING,
          allowNull: false
        },
        plan_type: {
          type: Sequelize.ENUM('Free', 'Individual', 'Business'),
          allowNull: false
        },
        description: {
          type: Sequelize.TEXT,
          allowNull: true
        },
        price: {
          type: Sequelize.DECIMAL(10, 2),
          allowNull: false,
          defaultValue: 0.00
        },
        billing_cycle: {
          type: Sequelize.ENUM('Monthly', 'Yearly'),
          allowNull: false,
          defaultValue: 'Monthly'
        },
        trial_days: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        max_team_members: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        max_social_accounts: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        max_posts_per_month: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        supported_channels: {
          type: Sequelize.JSONB,
          allowNull: true,
          defaultValue: []
        },
        storage_limit_mb: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        enable_ai_features: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        enable_approval_workflow: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        enable_advanced_analytics: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        enable_inbox: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        enable_review_management: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        custom_domain_support: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        is_active: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
        }
      }, { transaction });

      // Add indexes
      await queryInterface.addIndex('plans', ['plan_type'], { transaction });
      await queryInterface.addIndex('plans', ['is_active'], { transaction });
      await queryInterface.addIndex('plans', ['billing_cycle'], { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.dropTable('plans', { transaction });
      await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plans_plan_type"', { transaction });
      await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plans_billing_cycle"', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

