'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Step 1: Add "Upcoming" to status enum (must be done outside transaction)
    try {
      // Check if "Upcoming" already exists in the enum
      const [enumValues] = await queryInterface.sequelize.query(
        `SELECT e.enumlabel 
         FROM pg_type t 
         JOIN pg_enum e ON t.oid = e.enumtypid 
         WHERE t.typname = 'enum_subscriptions_status'
         ORDER BY e.enumsortorder`
      );

      const existingValues = enumValues.map(row => row.enumlabel);
      
      if (!existingValues.includes('Upcoming')) {
        await queryInterface.sequelize.query(
          `ALTER TYPE "enum_subscriptions_status" ADD VALUE IF NOT EXISTS 'Upcoming'`
        );
        console.log('✅ Added "Upcoming" to status enum');
      } else {
        console.log('ℹ️ "Upcoming" already exists in status enum');
      }
    } catch (error) {
      console.log('⚠️ Could not add "Upcoming" to enum:', error.message);
    }

    // Step 2: Remove plan field and its index in a transaction
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if plan column exists
      const [planColumn] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'subscriptions' AND column_name = 'plan'`,
        { transaction }
      );

      if (planColumn.length > 0) {
        // Remove index on plan column if it exists
        try {
          const [indexes] = await queryInterface.sequelize.query(
            `SELECT indexname FROM pg_indexes 
             WHERE tablename = 'subscriptions' AND indexname LIKE '%plan%'`,
            { transaction }
          );

          for (const index of indexes) {
            await queryInterface.sequelize.query(
              `DROP INDEX IF EXISTS "${index.indexname}"`,
              { transaction }
            );
            console.log(`✅ Removed index: ${index.indexname}`);
          }
        } catch (error) {
          console.log('⚠️ Could not remove index:', error.message);
        }

        // Remove the plan column
        await queryInterface.removeColumn('subscriptions', 'plan', { transaction });
        console.log('✅ Removed "plan" column from subscriptions table');
      } else {
        console.log('ℹ️ "plan" column does not exist');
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
      // Re-add the plan column
      const [planColumn] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'subscriptions' AND column_name = 'plan'`,
        { transaction }
      );

      if (planColumn.length === 0) {
        await queryInterface.addColumn('subscriptions', 'plan', {
          type: Sequelize.STRING,
          defaultValue: 'free',
          allowNull: false
        }, { transaction });

        // Re-add index on plan column
        await queryInterface.addIndex('subscriptions', ['plan'], { transaction });
        console.log('✅ Re-added "plan" column and index');
      }

      // Note: We don't remove "Upcoming" from enum in down migration
      // as PostgreSQL doesn't easily support removing enum values
      
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};
