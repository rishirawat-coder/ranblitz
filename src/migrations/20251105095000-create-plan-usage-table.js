'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.createTable('plan_usage', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false
        },
        subscription_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'subscriptions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        posts_used: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        team_members_used: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        social_accounts_used: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        storage_used_mb: {
          type: Sequelize.INTEGER,
          allowNull: false,
          defaultValue: 0
        },
        reset_date: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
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
      await queryInterface.addIndex('plan_usage', ['subscription_id'], { transaction });
      await queryInterface.addIndex('plan_usage', ['reset_date'], { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.dropTable('plan_usage', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};


