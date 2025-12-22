const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { User, Tenant, Role } = require('../models');
const { assignDefaultFreePlan } = require('../utils/subscriptionUtils');
const { ensureTenantLateProfile } = require('../modules/social-integrations/utils/autoProfile');
const dotenv = require('dotenv');

dotenv.config();

const setupPassport = () => {
  // Google OAuth Strategy
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${process.env.APP_URL}/api/v1/auth/google/callback`,
        scope: ['profile', 'email']
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const email = profile.emails[0].value;
          
          // First, check if user exists with google_id
          let user = await User.findOne({ where: { google_id: profile.id } });

          if (user) {
            // User already linked with Google - update tokens
            await user.update({
              access_token: accessToken,
              refresh_token: refreshToken
            });
            return done(null, user);
          }

          // Check if user exists with this email (registered via email/password)
          user = await User.findOne({ where: { email: email } });

          if (user) {
            // User exists but hasn't linked Google account yet
            // Link the Google account by updating google_id and tokens
            await user.update({
              google_id: profile.id,
              access_token: accessToken,
              refresh_token: refreshToken
            });
            // Ensure Late profile exists for this tenant (non-blocking)
            await ensureTenantLateProfile(user.tenant_id, {
              name: (await Tenant.findByPk(user.tenant_id))?.name || `${profile.displayName}'s Workspace`,
              timezone: process.env.DEFAULT_TIMEZONE || 'UTC'
            });
            return done(null, user);
          }

          // User doesn't exist at all - create a new user
          const defaultRole = await Role.findOne({ where: { name: 'admin' } });
          
          console.log("defaultRole", defaultRole);
          if (!defaultRole) {
            return done(new Error('Default role not found'), null);
          }

          // Create a personal tenant for the user with a temporary ID
          // We'll update this after creating the user
          const tenant = await Tenant.create({
            name: `${profile.displayName}'s Workspace`,
            created_by: 0, // Temporary ID, will be updated after user creation
            plan: 'free'
          });

          user = await User.create({
            email: email,
            name: profile.displayName,
            google_id: profile.id,
            tenant_id: tenant.id,
            password: null, // No password for Google users
            access_token: accessToken,
            refresh_token: refreshToken
          });

          // Assign role via user_roles table
          const { assignRoleToUser } = require('../utils/accessControl');
          await assignRoleToUser(user.id, defaultRole.id, { makeDefault: true });

          // Update tenant with correct user ID
          await Tenant.update(
            { created_by: user.id },
            { where: { id: tenant.id } }
          );

          // Assign default free plan to the tenant
          await assignDefaultFreePlan(tenant.id);

          // Auto-create Late profile for this tenant (non-blocking)
          await ensureTenantLateProfile(tenant.id, {
            name: tenant.name,
            timezone: process.env.DEFAULT_TIMEZONE || 'UTC'
          });

          return done(null, user);
        } catch (error) {
          return done(error, null);
        }
      }
    )
  );

  return passport;
};

module.exports = { setupPassport };