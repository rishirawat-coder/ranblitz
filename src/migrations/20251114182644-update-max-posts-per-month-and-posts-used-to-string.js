'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Update plans table: max_posts_per_month from INTEGER to STRING
      // First, convert existing integer values to strings (0 -> 'unlimited', others -> string)
      await queryInterface.sequelize.query(`
        UPDATE plans 
        SET max_posts_per_month = CASE 
          WHEN max_posts_per_month ~ '^[0-9]+$' THEN 
            CASE 
              WHEN CAST(max_posts_per_month AS INTEGER) = 0 THEN 'unlimited'
              ELSE max_posts_per_month
            END
          ELSE max_posts_per_month
        END
      `, { transaction });

      // Change column type to STRING
      await queryInterface.changeColumn(
        'plans',
        'max_posts_per_month',
        {
          type: Sequelize.STRING,
          allowNull: false,
          defaultValue: 'unlimited'
        },
        { transaction }
      );

      // Update subscriptions table: max_posts_per_month from INTEGER to STRING
      // First, convert existing integer values to strings (0 -> 'unlimited', others -> string)
      await queryInterface.sequelize.query(`
        UPDATE subscriptions 
        SET max_posts_per_month = CASE 
          WHEN max_posts_per_month IS NULL THEN 'unlimited'
          WHEN max_posts_per_month ~ '^[0-9]+$' THEN 
            CASE 
              WHEN CAST(max_posts_per_month AS INTEGER) = 0 THEN 'unlimited'
              ELSE max_posts_per_month
            END
          ELSE max_posts_per_month
        END
      `, { transaction });

      // Change column type to STRING
      await queryInterface.changeColumn(
        'subscriptions',
        'max_posts_per_month',
        {
          type: Sequelize.STRING,
          allowNull: true,
          defaultValue: 'unlimited'
        },
        { transaction }
      );

      // Update plan_usage table: posts_used from INTEGER to STRING
      // First, convert existing integer values to strings (0 -> '', others -> string)
      await queryInterface.sequelize.query(`
        UPDATE plan_usage 
        SET posts_used = CASE 
          WHEN posts_used ~ '^[0-9]+$' THEN 
            CASE 
              WHEN CAST(posts_used AS INTEGER) = 0 THEN ''
              ELSE posts_used
            END
          ELSE posts_used
        END
      `, { transaction });

      // Change column type to STRING
      await queryInterface.changeColumn(
        'plan_usage',
        'posts_used',
        {
          type: Sequelize.STRING,
          allowNull: false,
          defaultValue: ''
        },
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Successfully updated max_posts_per_month and posts_used columns to STRING');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Revert plan_usage table: posts_used from STRING to INTEGER
      // Convert string values back to integers ('' -> 0, numeric strings -> integer)
      await queryInterface.sequelize.query(`
        UPDATE plan_usage 
        SET posts_used = CASE 
          WHEN posts_used = '' OR posts_used IS NULL THEN 0
          ELSE CAST(posts_used AS INTEGER)
        END
      `, { transaction });

      await queryInterface.changeColumn(
        'plan_usage',
        'posts_used',
        {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        { transaction }
      );

      // Revert subscriptions table: max_posts_per_month from STRING to INTEGER
      // Convert string values back to integers ('unlimited' -> 0, numeric strings -> integer)
      await queryInterface.sequelize.query(`
        UPDATE subscriptions 
        SET max_posts_per_month = CASE 
          WHEN max_posts_per_month = 'unlimited' OR max_posts_per_month IS NULL THEN 0
          ELSE CAST(max_posts_per_month AS INTEGER)
        END
      `, { transaction });

      await queryInterface.changeColumn(
        'subscriptions',
        'max_posts_per_month',
        {
          type: Sequelize.INTEGER,
          allowNull: true
        },
        { transaction }
      );

      // Revert plans table: max_posts_per_month from STRING to INTEGER
      // Convert string values back to integers ('unlimited' -> 0, numeric strings -> integer)
      await queryInterface.sequelize.query(`
        UPDATE plans 
        SET max_posts_per_month = CASE 
          WHEN max_posts_per_month = 'unlimited' THEN 0
          ELSE CAST(max_posts_per_month AS INTEGER)
        END
      `, { transaction });

      await queryInterface.changeColumn(
        'plans',
        'max_posts_per_month',
        {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Successfully reverted max_posts_per_month and posts_used columns to INTEGER');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Rollback failed:', error);
      throw error;
    }
  }
};

