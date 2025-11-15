'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Step 1: Add tenant_id column (nullable first)
      await queryInterface.addColumn(
        'plan_usage',
        'tenant_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'tenants',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        { transaction }
      );

      // Step 2: Populate tenant_id from subscriptions
      // Update all existing plan_usage records to have tenant_id from their subscription
      // PostgreSQL uses FROM clause instead of INNER JOIN in UPDATE statements
      await queryInterface.sequelize.query(`
        UPDATE plan_usage pu
        SET tenant_id = s.tenant_id
        FROM subscriptions s
        WHERE pu.subscription_id = s.id
        AND pu.tenant_id IS NULL
      `, { transaction });

      // Step 3: Make tenant_id NOT NULL
      await queryInterface.changeColumn(
        'plan_usage',
        'tenant_id',
        {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'tenants',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        { transaction }
      );

      // Step 4: Remove old subscription_id foreign key constraint
      // PostgreSQL uses different syntax - find constraint name first
      try {
        const [constraintResults] = await queryInterface.sequelize.query(`
          SELECT tc.constraint_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage kcu 
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          WHERE tc.table_name = 'plan_usage'
            AND tc.constraint_type = 'FOREIGN KEY'
            AND kcu.column_name = 'subscription_id'
            AND tc.table_schema = 'public'
        `, { transaction });

        if (constraintResults && constraintResults.length > 0) {
          const constraintName = constraintResults[0].constraint_name;
          await queryInterface.sequelize.query(`
            ALTER TABLE plan_usage 
            DROP CONSTRAINT ${constraintName}
          `, { transaction });
        }
      } catch (error) {
        // Constraint might not exist or already dropped, continue
        console.log('Note: Could not find or drop subscription_id foreign key constraint:', error.message);
      }

      // Step 5: Remove subscription_id column
      await queryInterface.removeColumn('plan_usage', 'subscription_id', { transaction });

      // Step 6: Remove old index on subscription_id and add new index on tenant_id
      await queryInterface.removeIndex('plan_usage', 'plan_usage_subscription_id', { transaction }).catch(() => {
        // Index might not exist or have different name, ignore
      });

      await queryInterface.addIndex('plan_usage', ['tenant_id'], {
        name: 'plan_usage_tenant_id',
        transaction
      });

      await transaction.commit();
      console.log('✅ Successfully migrated plan_usage from subscription_id to tenant_id');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error migrating plan_usage:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Step 1: Add subscription_id column back (nullable first)
      await queryInterface.addColumn(
        'plan_usage',
        'subscription_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'subscriptions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        { transaction }
      );

      // Step 2: Populate subscription_id from tenant's active subscription
      // This is a best-effort approach - we'll use the first active subscription for each tenant
      // PostgreSQL uses FROM clause instead of INNER JOIN in UPDATE statements
      await queryInterface.sequelize.query(`
        UPDATE plan_usage pu
        SET subscription_id = s.id
        FROM subscriptions s
        WHERE pu.tenant_id = s.tenant_id
        AND s.status IN ('Active', 'Trial')
        AND pu.subscription_id IS NULL
      `, { transaction });

      // Step 3: Make subscription_id NOT NULL (if all records were updated)
      await queryInterface.changeColumn(
        'plan_usage',
        'subscription_id',
        {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'subscriptions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        { transaction }
      );

      // Step 4: Remove tenant_id index
      await queryInterface.removeIndex('plan_usage', 'plan_usage_tenant_id', { transaction }).catch(() => {
        // Index might not exist, ignore
      });

      // Step 5: Remove tenant_id column
      await queryInterface.removeColumn('plan_usage', 'tenant_id', { transaction });

      // Step 6: Add index back on subscription_id
      await queryInterface.addIndex('plan_usage', ['subscription_id'], {
        name: 'plan_usage_subscription_id',
        transaction
      });

      await transaction.commit();
      console.log('✅ Successfully reverted plan_usage from tenant_id to subscription_id');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error reverting plan_usage:', error);
      throw error;
    }
  }
};

