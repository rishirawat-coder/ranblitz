'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Allow list of valid enum values
      const allowedValues = ['Active', 'Trial', 'Expired', 'Cancelled', 'Upcoming'];
      
      // Mapping for invalid/old values to allowed values
      const valueMapping = {
        'active': 'Active',
        'inactive': 'Cancelled',
        'trial': 'Trial',
        'expired': 'Expired',
        'Active': 'Active',
        'Trial': 'Trial',
        'Expired': 'Expired',
        'Cancelled': 'Cancelled',
        'Upcoming': 'Upcoming'
      };

      // Step 1: Get all current enum values
      const [currentEnumValues] = await queryInterface.sequelize.query(
        `SELECT e.enumlabel 
         FROM pg_type t 
         JOIN pg_enum e ON t.oid = e.enumtypid 
         WHERE t.typname = 'enum_subscriptions_status'
         ORDER BY e.enumsortorder`
      );

      const existingValues = currentEnumValues.map(row => row.enumlabel);
      console.log('Current enum values:', existingValues);

      // Step 2: Update any invalid values to allowed values
      for (const [oldValue, newValue] of Object.entries(valueMapping)) {
        if (oldValue !== newValue && existingValues.includes(oldValue)) {
          const [results] = await queryInterface.sequelize.query(
            `SELECT COUNT(*) as count FROM subscriptions WHERE status = '${oldValue}'`,
            { transaction }
          );

          if (results[0].count > 0) {
            await queryInterface.sequelize.query(
              `UPDATE subscriptions SET status = '${newValue}' WHERE status = '${oldValue}'`,
              { transaction }
            );
            console.log(`✅ Updated ${results[0].count} record(s) from '${oldValue}' to '${newValue}'`);
          }
        }
      }

      // Step 3: Create a new clean enum type with only allowed values
      const allowedValuesList = allowedValues.map(v => `'${v}'`).join(', ');
      await queryInterface.sequelize.query(
        `DO $$ BEGIN
          CREATE TYPE "enum_subscriptions_status_new" AS ENUM(${allowedValuesList});
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;`,
        { transaction }
      );
      console.log(`✅ Created new clean enum type with allowed values: ${allowedValues.join(', ')}`);

      // Step 3: Drop the default, change the column type, then restore default
      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions ALTER COLUMN status DROP DEFAULT`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions 
         ALTER COLUMN status TYPE "enum_subscriptions_status_new" 
         USING status::text::"enum_subscriptions_status_new"`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE subscriptions ALTER COLUMN status SET DEFAULT 'Trial'`,
        { transaction }
      );
      console.log('✅ Updated column to use new enum');

      // Step 4: Drop the old enum and rename the new one
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS "enum_subscriptions_status"`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `ALTER TYPE "enum_subscriptions_status_new" RENAME TO "enum_subscriptions_status"`,
        { transaction }
      );
      console.log('✅ Replaced old enum with new clean enum');

      await transaction.commit();
      console.log('✅ Migration completed successfully - enum cleaned');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  async down(queryInterface, Sequelize) {
    // Note: We can't easily restore the old enum with duplicates
    // This would require recreating all the old values
    console.log('⚠️  Down migration not implemented - enum cleanup is irreversible');
  }
};
