'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if plans table exists and has max_team_members column
      const plansTableResult = await queryInterface.sequelize.query(
        `SELECT table_name FROM information_schema.tables 
         WHERE table_schema = 'public' AND table_name = 'plans'`,
        { transaction }
      );
      const plansTable = plansTableResult && Array.isArray(plansTableResult[0]) ? plansTableResult[0] : [];

      if (plansTable.length > 0) {
        const plansColumnResult = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'plans' AND column_name = 'max_team_members'`,
          { transaction }
        );
        const plansColumn = plansColumnResult && Array.isArray(plansColumnResult[0]) ? plansColumnResult[0] : [];

        if (plansColumn.length > 0) {
          await queryInterface.removeColumn('plans', 'max_team_members', { transaction });
          console.log('✅ Removed max_team_members column from plans table');
        } else {
          console.log('ℹ️  max_team_members column does not exist in plans table');
        }
      } else {
        console.log('ℹ️  plans table does not exist');
      }

      // Check if subscriptions table exists and has max_team_members column
      const subscriptionsTableResult = await queryInterface.sequelize.query(
        `SELECT table_name FROM information_schema.tables 
         WHERE table_schema = 'public' AND table_name = 'subscriptions'`,
        { transaction }
      );
      const subscriptionsTable = subscriptionsTableResult && Array.isArray(subscriptionsTableResult[0]) ? subscriptionsTableResult[0] : [];

      if (subscriptionsTable.length > 0) {
        const subscriptionsColumnResult = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'subscriptions' AND column_name = 'max_team_members'`,
          { transaction }
        );
        const subscriptionsColumn = subscriptionsColumnResult && Array.isArray(subscriptionsColumnResult[0]) ? subscriptionsColumnResult[0] : [];

        if (subscriptionsColumn.length > 0) {
          await queryInterface.removeColumn('subscriptions', 'max_team_members', { transaction });
          console.log('✅ Removed max_team_members column from subscriptions table');
        } else {
          console.log('ℹ️  max_team_members column does not exist in subscriptions table');
        }
      } else {
        console.log('ℹ️  subscriptions table does not exist');
      }

      // Check if plan_usage table exists and has team_members_used column
      const planUsageTableResult = await queryInterface.sequelize.query(
        `SELECT table_name FROM information_schema.tables 
         WHERE table_schema = 'public' AND table_name = 'plan_usage'`,
        { transaction }
      );
      const planUsageTable = planUsageTableResult && Array.isArray(planUsageTableResult[0]) ? planUsageTableResult[0] : [];

      if (planUsageTable.length > 0) {
        const planUsageColumnResult = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'plan_usage' AND column_name = 'team_members_used'`,
          { transaction }
        );
        const planUsageColumn = planUsageColumnResult && Array.isArray(planUsageColumnResult[0]) ? planUsageColumnResult[0] : [];

        if (planUsageColumn.length > 0) {
          await queryInterface.removeColumn('plan_usage', 'team_members_used', { transaction });
          console.log('✅ Removed team_members_used column from plan_usage table');
        } else {
          console.log('ℹ️  team_members_used column does not exist in plan_usage table');
        }
      } else {
        console.log('ℹ️  plan_usage table does not exist');
      }

      await transaction.commit();
      console.log('✅ Migration completed successfully');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if plans table exists before adding column
      const plansTableResult = await queryInterface.sequelize.query(
        `SELECT table_name FROM information_schema.tables 
         WHERE table_schema = 'public' AND table_name = 'plans'`,
        { transaction }
      );
      const plansTable = plansTableResult && Array.isArray(plansTableResult[0]) ? plansTableResult[0] : [];

      if (plansTable.length > 0) {
        const plansColumnResult = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'plans' AND column_name = 'max_team_members'`,
          { transaction }
        );
        const plansColumn = plansColumnResult && Array.isArray(plansColumnResult[0]) ? plansColumnResult[0] : [];

        if (plansColumn.length === 0) {
          await queryInterface.addColumn('plans', 'max_team_members', {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0
          }, { transaction });
          console.log('✅ Added max_team_members column back to plans table');
        } else {
          console.log('ℹ️  max_team_members column already exists in plans table');
        }
      } else {
        console.log('ℹ️  plans table does not exist, skipping');
      }

      // Check if subscriptions table exists before adding column
      const subscriptionsTableResult = await queryInterface.sequelize.query(
        `SELECT table_name FROM information_schema.tables 
         WHERE table_schema = 'public' AND table_name = 'subscriptions'`,
        { transaction }
      );
      const subscriptionsTable = subscriptionsTableResult && Array.isArray(subscriptionsTableResult[0]) ? subscriptionsTableResult[0] : [];

      if (subscriptionsTable.length > 0) {
        const subscriptionsColumnResult = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'subscriptions' AND column_name = 'max_team_members'`,
          { transaction }
        );
        const subscriptionsColumn = subscriptionsColumnResult && Array.isArray(subscriptionsColumnResult[0]) ? subscriptionsColumnResult[0] : [];

        if (subscriptionsColumn.length === 0) {
          await queryInterface.addColumn('subscriptions', 'max_team_members', {
            type: Sequelize.INTEGER,
            allowNull: true
          }, { transaction });
          console.log('✅ Added max_team_members column back to subscriptions table');
        } else {
          console.log('ℹ️  max_team_members column already exists in subscriptions table');
        }
      } else {
        console.log('ℹ️  subscriptions table does not exist, skipping');
      }

      // Check if plan_usage table exists before adding column
      const planUsageTableResult = await queryInterface.sequelize.query(
        `SELECT table_name FROM information_schema.tables 
         WHERE table_schema = 'public' AND table_name = 'plan_usage'`,
        { transaction }
      );
      const planUsageTable = planUsageTableResult && Array.isArray(planUsageTableResult[0]) ? planUsageTableResult[0] : [];

      if (planUsageTable.length > 0) {
        const planUsageColumnResult = await queryInterface.sequelize.query(
          `SELECT column_name FROM information_schema.columns 
           WHERE table_name = 'plan_usage' AND column_name = 'team_members_used'`,
          { transaction }
        );
        const planUsageColumn = planUsageColumnResult && Array.isArray(planUsageColumnResult[0]) ? planUsageColumnResult[0] : [];

        if (planUsageColumn.length === 0) {
          await queryInterface.addColumn('plan_usage', 'team_members_used', {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0
          }, { transaction });
          console.log('✅ Added team_members_used column back to plan_usage table');
        } else {
          console.log('ℹ️  team_members_used column already exists in plan_usage table');
        }
      } else {
        console.log('ℹ️  plan_usage table does not exist, skipping');
      }

      await transaction.commit();
      console.log('✅ Rollback migration completed successfully');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Rollback migration failed:', error);
      throw error;
    }
  }
};

