const sequelize = require('../config/database');

// Import all models to ensure relationships are defined
// This must be done before syncing
const models = require('../models');

const connectDB = async () => {
  try {
    await sequelize.authenticate();
    console.log('Database connection established successfully.');
    
    // Auto-sync models to database (only if enabled via environment variable)
    const autoSync = process.env.AUTO_SYNC_DB === 'true' || process.env.NODE_ENV === 'development';
    
    if (autoSync) {
      const syncOptions = {
        alter: process.env.SYNC_ALTER === 'true', // Alter existing tables to match models
        force: process.env.SYNC_FORCE === 'true', // Drop and recreate tables (DANGEROUS - use with caution)
      };
      
      if (syncOptions.force) {
        console.warn('⚠️  WARNING: SYNC_FORCE is enabled. This will DROP all tables and recreate them!');
        console.warn('⚠️  All data will be lost!');
        await sequelize.sync(syncOptions);
      } else {
        // Sync models in dependency order to avoid foreign key constraint errors
        // Order: Independent tables first, then dependent tables
        const syncOrder = [
          // Independent tables (no foreign keys to other app tables)
          models.PermissionGroup,
          models.RoleGroup,
          models.Plan,
          models.Tenant, // Tenant can reference itself (parent_tenant_id), but we'll handle that
          
          // Tables that depend on the above
          models.Permission, // depends on PermissionGroup
          models.Role, // depends on Tenant and RoleGroup
          models.User, // depends on Tenant and Role
          models.Subscription, // depends on Tenant and Plan
          models.PlanUsage, // depends on Tenant
          
          // Junction/through tables
          models.RolePermission, // depends on Role and Permission
          models.UserRole, // depends on User and Role
          models.UserDirectPermission, // depends on User and Permission
          models.UserRevokedPermission, // depends on User and Permission
          
          // Tables that depend on multiple tables
          models.Invitation, // depends on Tenant, Role, and User
          models.PaymentTransaction, // depends on Tenant and Subscription
          models.AuditLog, // depends on User and Tenant
        ];
        
        if (syncOptions.alter) {
          console.log('🔄 Syncing database schema (alter mode - updating existing tables)...');
        } else {
          console.log('🔄 Syncing database schema (creating missing tables in dependency order)...');
        }
        
        // Sync each model in order
        for (const model of syncOrder) {
          try {
            await model.sync(syncOptions);
            console.log(`  ✓ Synced ${model.name}`);
          } catch (error) {
            // If table already exists and we're not forcing, that's okay
            if (error.name === 'SequelizeDatabaseError' && error.original) {
              const errorCode = error.original.code;
              if (errorCode === '42P01') {
                // Table does not exist (shouldn't happen during sync, but handle it)
                console.log(`  ⚠  Table for ${model.name} does not exist, but sync reported error`);
                throw error;
              } else if (errorCode === '42P16' || errorCode === '23503') {
                // Foreign key constraint error - referenced table might not exist yet
                // This shouldn't happen with our ordered sync, but log it
                console.log(`  ⚠  Foreign key constraint issue for ${model.name}, retrying...`);
                // Wait a bit and retry once
                await new Promise(resolve => setTimeout(resolve, 100));
                try {
                  await model.sync(syncOptions);
                  console.log(`  ✓ Synced ${model.name} (after retry)`);
                } catch (retryError) {
                  console.error(`  ✗ Failed to sync ${model.name}:`, retryError.message);
                  throw retryError;
                }
              } else {
                // Other database errors
                console.error(`  ✗ Error syncing ${model.name}:`, error.message);
                throw error;
              }
            } else {
              throw error;
            }
          }
        }
      }
      
      console.log('✅ Database schema synced successfully.');
    } else {
      console.log('ℹ️  Auto-sync is disabled. Use migrations or set AUTO_SYNC_DB=true to enable.');
    }
    
    return sequelize;
  } catch (error) {
    console.error('Unable to connect to the database:', error);
    throw error;
  }
};

module.exports = { connectDB, sequelize };