'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if the unique constraint exists
      const [constraints] = await queryInterface.sequelize.query(`
        SELECT constraint_name
        FROM information_schema.table_constraints
        WHERE table_schema = 'public'
        AND table_name = 'subscriptions'
        AND constraint_type = 'UNIQUE'
        AND constraint_name LIKE '%tenant_id%'
      `, { transaction });

      if (constraints.length > 0) {
        // Remove the unique constraint
        for (const constraint of constraints) {
          await queryInterface.sequelize.query(
            `ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS "${constraint.constraint_name}"`,
            { transaction }
          );
          console.log(`✅ Removed unique constraint: ${constraint.constraint_name}`);
        }
      } else {
        console.log('ℹ️  No unique constraint on tenant_id found');
      }

      await transaction.commit();
      console.log('✅ Successfully removed unique constraint from tenant_id');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error removing unique constraint:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if unique constraint already exists
      const [constraints] = await queryInterface.sequelize.query(`
        SELECT constraint_name
        FROM information_schema.table_constraints
        WHERE table_schema = 'public'
        AND table_name = 'subscriptions'
        AND constraint_type = 'UNIQUE'
        AND constraint_name LIKE '%tenant_id%'
      `, { transaction });

      if (constraints.length === 0) {
        // Add unique constraint back
        await queryInterface.sequelize.query(
          `ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_tenant_id_key UNIQUE (tenant_id)`,
          { transaction }
        );
        console.log('✅ Re-added unique constraint on tenant_id');
      } else {
        console.log('ℹ️  Unique constraint on tenant_id already exists');
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error re-adding unique constraint:', error);
      throw error;
    }
  }
};

