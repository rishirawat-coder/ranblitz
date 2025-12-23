const { DataTypes } = require('sequelize');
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

          // Posts module tables
          models.Post, // depends on Tenant and User
          models.PostAttachment, // depends on Post
          models.PostAssignment, // depends on Post and User
          models.Comment, // depends on Post and User
          models.PostChangeLog, // depends on Post and User
          models.ScheduledPost, // depends on Post

          // Notifications module (depends on Tenant, User, and optionally Post)
          models.Notification,

          // Media assets
          models.MediaAsset, // depends on Tenant and User

          // Social integrations module
          models.LateProfile, // depends on Tenant
          models.LateAccount, // depends on Tenant
          models.LatePost, // depends on Tenant, User, LateProfile
          models.LateAnalytics // depends on Tenant
        ];
        
        if (syncOptions.alter) {
          console.log('🔄 Syncing database schema (alter mode - updating existing tables)...');
        } else {
          console.log('🔄 Syncing database schema (creating missing tables in dependency order)...');
        }
        
        // Sync each model in order
        for (const model of syncOrder) {
          try {
            // Special handling for Subscription model to ensure enum is created correctly
            if (model.name === 'Subscription') {
              // Ensure enum exists with correct values before syncing
              try {
                // Check if enum exists
                const [enumExists] = await sequelize.query(`
                  SELECT EXISTS (
                    SELECT 1 FROM pg_type WHERE typname = 'enum_subscriptions_status'
                  ) as exists;
                `);
                
                if (enumExists && enumExists[0] && enumExists[0].exists) {
                  // Enum exists, check values
                  const [enumCheck] = await sequelize.query(`
                    SELECT enumlabel 
                    FROM pg_enum 
                    WHERE enumtypid = (SELECT oid FROM pg_type WHERE typname = 'enum_subscriptions_status')
                    ORDER BY enumsortorder;
                  `);
                  
                  const existingValues = enumCheck && Array.isArray(enumCheck) ? enumCheck.map(e => e.enumlabel) : [];
                  const requiredValues = ['Active', 'Trial', 'Expired', 'Cancelled', 'Upcoming'];
                  const valuesMatch = requiredValues.every(v => existingValues.includes(v)) && 
                                     existingValues.length === requiredValues.length;
                  
                  if (!valuesMatch) {
                    console.log(`  ⚠️  enum_subscriptions_status has incorrect values.`);
                    console.log(`      Existing: [${existingValues.join(', ')}]`);
                    console.log(`      Required: [${requiredValues.join(', ')}]`);
                    
                    // Try to add missing values
                    const missingValues = requiredValues.filter(v => !existingValues.includes(v));
                    if (missingValues.length > 0) {
                      console.log(`      Attempting to add missing values: [${missingValues.join(', ')}]`);
                      for (const value of missingValues) {
                        try {
                          await sequelize.query(`
                            ALTER TYPE "enum_subscriptions_status" ADD VALUE IF NOT EXISTS '${value}';
                          `);
                          console.log(`      ✓ Added '${value}' to enum`);
                        } catch (addError) {
                          console.log(`      ✗ Could not add '${value}': ${addError.message}`);
                        }
                      }
                    }
                    
                    // If still doesn't match, warn user
                    const [recheck] = await sequelize.query(`
                      SELECT enumlabel 
                      FROM pg_enum 
                      WHERE enumtypid = (SELECT oid FROM pg_type WHERE typname = 'enum_subscriptions_status')
                      ORDER BY enumsortorder;
                    `);
                    const recheckValues = recheck && Array.isArray(recheck) ? recheck.map(e => e.enumlabel) : [];
                    const stillMismatch = !requiredValues.every(v => recheckValues.includes(v)) || 
                                         recheckValues.length !== requiredValues.length;
                    
                    if (stillMismatch) {
                      console.log(`      ⚠️  Enum still doesn't match. You may need to drop it manually:`);
                      console.log(`         DROP TYPE IF EXISTS enum_subscriptions_status CASCADE;`);
                    } else {
                      console.log(`      ✓ Enum now has correct values`);
                    }
                  } else {
                    console.log(`  ✓ enum_subscriptions_status has correct values`);
                  }
                } else {
                  // Enum doesn't exist, create it
                  await sequelize.query(`
                    DO $$ 
                    BEGIN
                      CREATE TYPE "public"."enum_subscriptions_status" AS ENUM('Active', 'Trial', 'Expired', 'Cancelled', 'Upcoming');
                    EXCEPTION
                      WHEN duplicate_object THEN null;
                    END $$;
                  `);
                  console.log(`  ✓ Created enum_subscriptions_status`);
                }
              } catch (enumError) {
                // Enum handling failed, log and continue
                console.log(`  ℹ️  Could not verify/create enum_subscriptions_status: ${enumError.message}`);
              }
            }
            
            // Ensure Tenant has country column without requiring a migration
            if (model === models.Tenant) {
              await ensureTenantCountryColumn();
            }

            if (model === models.LatePost) {
              await ensureLatePostPostIdColumn();
            }

            // Special handling for LateAccount - ensure new columns exist
            if (model === models.LateAccount) {
              await ensureLateAccountColumns();
            }

            // Ensure Post has content_type column without requiring a migration
            if (model === models.Post) {
              await ensurePostContentTypeColumn();
            }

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
              } else if (errorCode === '22P02' && error.original.message && error.original.message.includes('enum')) {
                // Invalid enum value error
                console.error(`  ✗ Enum value error for ${model.name}:`, error.original.message);
                console.error(`  💡 Solution: The enum type may have incorrect values.`);
                console.error(`     You may need to drop and recreate the enum type manually, or run migrations.`);
                console.error(`     Example: DROP TYPE IF EXISTS enum_subscriptions_status CASCADE;`);
                throw error;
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

// Ensure 'country' column exists on tenants table (migration-free)
const ensureTenantCountryColumn = async () => {
  try {
    const [tableExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'tenants'
      LIMIT 1;
    `);

    if (!Array.isArray(tableExists) || tableExists.length === 0) {
      return; // Table doesn't exist yet, will be created by sync
    }

    const [columnExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'tenants'
        AND column_name = 'country'
      LIMIT 1;
    `);

    if (Array.isArray(columnExists) && columnExists.length > 0) {
      return; // Column already exists
    }

    console.log("  ℹ️  Adding missing 'country' column to tenants...");
    const queryInterface = sequelize.getQueryInterface();
    await queryInterface.addColumn('tenants', 'country', {
      type: DataTypes.STRING,
      allowNull: true,
      comment: 'Country for the tenant (e.g., IN, United States)'
    });
    console.log("      ✓ Added 'country' column to tenants");
  } catch (error) {
    console.error("      ✗ Failed to add 'country' column to tenants:", error.message);
    // Do not throw to avoid blocking app startup; sync will proceed
  }
};

const ensureLatePostPostIdColumn = async () => {
  try {
    const [tableExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'late_posts'
      LIMIT 1;
    `);

    if (!Array.isArray(tableExists) || tableExists.length === 0) {
      return;
    }

    const [columnExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'late_posts'
        AND column_name = 'post_id'
      LIMIT 1;
    `);

    if (Array.isArray(columnExists) && columnExists.length > 0) {
      return;
    }

    console.log('  ℹ️  Adding missing post_id column to late_posts (legacy table detected)...');
    const queryInterface = sequelize.getQueryInterface();
    await queryInterface.addColumn('late_posts', 'post_id', {
      type: DataTypes.BIGINT,
      allowNull: true,
      references: {
        model: 'posts',
        key: 'post_id'
      },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });
    console.log('      ✓ Added post_id column to late_posts');
  } catch (error) {
    console.error('      ✗ Failed to add post_id column to late_posts:', error.message);
    throw error;
  }
};

// Ensure 'content_type' column exists on posts table (migration-free)
const ensurePostContentTypeColumn = async () => {
  try {
    const [tableExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'posts'
      LIMIT 1;
    `);

    if (!Array.isArray(tableExists) || tableExists.length === 0) {
      return; // Table doesn't exist yet, will be created by sync
    }

    const [columnExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'posts'
        AND column_name = 'content_type'
      LIMIT 1;
    `);

    if (Array.isArray(columnExists) && columnExists.length > 0) {
      return; // Column already exists
    }

    console.log("  ℹ️  Adding missing 'content_type' column to posts...");
    const queryInterface = sequelize.getQueryInterface();
    await queryInterface.addColumn('posts', 'content_type', {
      type: DataTypes.STRING(20),
      allowNull: true,
      defaultValue: 'post',
      comment: 'Content type: reels | post | story'
    });
    console.log("      ✓ Added 'content_type' column to posts");
  } catch (error) {
    console.error("      ✗ Failed to add 'content_type' column to posts:", error.message);
    // Do not throw to avoid blocking app startup; sync will proceed
  }
};

const ensureLateAccountColumns = async () => {
  try {
    const [tableExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'late_accounts'
      LIMIT 1;
    `);

    if (!Array.isArray(tableExists) || tableExists.length === 0) {
      return; // Table doesn't exist yet, will be created by sync
    }

    const queryInterface = sequelize.getQueryInterface();
    const columnsToAdd = [];

    // Check for access_token
    const [accessTokenExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'late_accounts'
        AND column_name = 'access_token'
      LIMIT 1;
    `);
    if (!Array.isArray(accessTokenExists) || accessTokenExists.length === 0) {
      columnsToAdd.push({
        name: 'access_token',
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
          comment: 'OAuth access token for the account (encrypted in production)'
        }
      });
    }

    // Check for refresh_token
    const [refreshTokenExists] = await sequelize.query(`
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'late_accounts'
        AND column_name = 'refresh_token'
      LIMIT 1;
    `);
    if (!Array.isArray(refreshTokenExists) || refreshTokenExists.length === 0) {
      columnsToAdd.push({
        name: 'refresh_token',
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
          comment: 'OAuth refresh token for the account (encrypted in production)'
        }
      });
    }

    // Check for profile_picture
    const [profilePictureExists] = await sequelize.query(`
      SELECT data_type, character_maximum_length
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'late_accounts'
        AND column_name = 'profile_picture'
      LIMIT 1;
    `);
    
    if (!Array.isArray(profilePictureExists) || profilePictureExists.length === 0) {
      // Column doesn't exist, add it
      columnsToAdd.push({
        name: 'profile_picture',
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
          comment: 'URL to the account profile picture/avatar'
        }
      });
    } else {
      // Column exists, check if it needs to be altered from VARCHAR to TEXT
      const columnInfo = profilePictureExists[0];
      if (columnInfo.data_type === 'character varying' && columnInfo.character_maximum_length !== null) {
        // Column is VARCHAR with a length limit, need to alter to TEXT
        console.log(`  ℹ️  Altering profile_picture column from VARCHAR(${columnInfo.character_maximum_length}) to TEXT...`);
        try {
          await queryInterface.changeColumn('late_accounts', 'profile_picture', {
            type: DataTypes.TEXT,
            allowNull: true,
            comment: 'URL to the account profile picture/avatar'
          });
          console.log(`      ✓ Altered profile_picture column to TEXT`);
        } catch (error) {
          console.error(`      ✗ Error altering profile_picture column:`, error.message);
        }
      }
    }

    if (columnsToAdd.length > 0) {
      console.log(`  ℹ️  Adding ${columnsToAdd.length} missing column(s) to late_accounts...`);
      for (const column of columnsToAdd) {
        try {
          await queryInterface.addColumn('late_accounts', column.name, column.definition);
          console.log(`      ✓ Added ${column.name} column to late_accounts`);
        } catch (error) {
          console.error(`      ✗ Error adding ${column.name} column:`, error.message);
        }
      }
    }
  } catch (error) {
    console.error('      ✗ Error checking/adding LateAccount columns:', error.message);
    // Don't throw - allow sync to continue even if column addition fails
  }
};

module.exports = { connectDB, ensureLatePostPostIdColumn, ensureLateAccountColumns, sequelize };