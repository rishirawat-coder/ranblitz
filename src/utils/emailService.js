const nodemailer = require('nodemailer');

// Create a transporter object using SMTP transport
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: process.env.EMAIL_PORT,
  secure: process.env.EMAIL_SECURE === 'true',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD
  }
});

/**
 * Get the frontend URL for email links
 * Prioritizes FRONTEND_URL and avoids S3/storage URLs in development
 */
const getFrontendUrl = () => {
  // In development, prioritize FRONTEND_URL and avoid production URLs
  if (process.env.NODE_ENV === 'development' || !process.env.NODE_ENV) {
    const frontendUrl = process.env.FRONTEND_URL;
    
    // If FRONTEND_URL is explicitly set, use it
    if (frontendUrl && !frontendUrl.includes('s3.amazonaws.com') && !frontendUrl.includes('amazonaws')) {
      return frontendUrl;
    }
    
    // Default to localhost:8080 in development
    return 'http://localhost:8080';
  }
  
  // In production, use FRONTEND_URL or APP_URL
  return process.env.FRONTEND_URL || process.env.APP_URL || 'http://localhost:8080';
};

/**
 * Send invitation email to a new team member
 * @param {string} email - Recipient email
 * @param {Object} data - Invitation data
 * @param {string} data.inviterName - Name of the person who sent the invitation
 * @param {string} data.tenantName - Name of the tenant
 * @param {string} data.roleName - Name of the role assigned
 * @param {string} data.invitationLink - Link to accept the invitation
 */
const sendInvitationEmail = async (email, data) => {
  try {
    const { inviterName, tenantName, roleName, invitationLink } = data;
    
    const mailOptions = {
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_FROM_ADDRESS}>`,
      to: email,
      subject: `You've been invited to join ${tenantName}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2>You've been invited to join ${tenantName}</h2>
          <p>${inviterName} has invited you to join ${tenantName} as a ${roleName}.</p>
          <p>Click the button below to accept the invitation and create your account:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${invitationLink}" style="background-color: #4CAF50; color: white; padding: 12px 20px; text-decoration: none; border-radius: 4px; font-weight: bold;">
              Accept Invitation
            </a>
          </div>
          <p>Or copy and paste this link into your browser:</p>
          <p>${invitationLink}</p>
          <p>This invitation will expire in 7 days.</p>
          <hr style="border: 1px solid #eee; margin: 30px 0;" />
          <p style="color: #777; font-size: 12px;">If you didn't expect this invitation, you can ignore this email.</p>
        </div>
      `
    };
    
    await transporter.sendMail(mailOptions);
    console.log(`Invitation email sent to ${email}`);
    return true;
  } catch (error) {
    console.error('Error sending invitation email:', error);
    // Don't throw error to prevent API failure if email sending fails
    return false;
  }
};

/**
 * Send OTP email for 2FA login
 * @param {string} email - Recipient email
 * @param {string} otp - One-time password
 * @param {string} userName - User's name
 */
const sendOTPEmail = async (email, otp, userName) => {
  try {
    const mailOptions = {
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_FROM_ADDRESS}>`,
      to: email,
      subject: 'Your Login Verification Code',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2>Login Verification Code</h2>
          <p>Hello ${userName},</p>
          <p>You are attempting to log in to your account. Please use the following verification code:</p>
          <div style="text-align: center; margin: 30px 0;">
            <div style="background-color: #f0f0f0; padding: 20px; border-radius: 8px; font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #333;">
              ${otp}
            </div>
          </div>
          <p>This code will expire in <strong>5 minutes</strong>.</p>
          <p>If you didn't attempt to log in, please ignore this email and ensure your account is secure.</p>
          <hr style="border: 1px solid #eee; margin: 30px 0;" />
          <p style="color: #777; font-size: 12px;">For security reasons, never share this code with anyone.</p>
        </div>
      `
    };
    
    await transporter.sendMail(mailOptions);
    console.log(`OTP email sent to ${email}`);
    return true;
  } catch (error) {
    console.error('Error sending OTP email:', error);
    return false;
  }
};

/**
 * Send password reset email
 * @param {string} email - Recipient email
 * @param {string} resetToken - Password reset token
 * @param {string} userName - User's name
 */
const sendPasswordResetEmail = async (email, resetToken, userName) => {
  try {
    // Use helper function to get correct frontend URL
    const frontendUrl = getFrontendUrl();
    const resetLink = `${frontendUrl}/forgot-password?token=${resetToken}`;
    
    const mailOptions = {
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_FROM_ADDRESS}>`,
      to: email,
      subject: 'Password Reset Request',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
          <div style="background-color: white; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            <h2 style="color: #333; margin-top: 0;">Password Reset Request</h2>
            <p style="color: #555; font-size: 16px; line-height: 1.6;">Hello ${userName},</p>
            <p style="color: #555; font-size: 16px; line-height: 1.6;">We received a request to reset your password. Click the button below to create a new password:</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetLink}" style="background-color: #4CAF50; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px; display: inline-block;">
                Reset Password
              </a>
            </div>
            <p style="color: #777; font-size: 14px; line-height: 1.6;">Or copy and paste this link into your browser:</p>
            <p style="color: #4CAF50; font-size: 14px; word-break: break-all; background-color: #f5f5f5; padding: 10px; border-radius: 4px; margin: 10px 0;">
              ${resetLink}
            </p>
            <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 30px 0; border-radius: 4px;">
              <p style="color: #856404; font-size: 14px; margin: 0;">
                <strong>⏰ Important:</strong> This link will expire in <strong>1 hour</strong>. Please reset your password as soon as possible.
              </p>
            </div>
            <p style="color: #555; font-size: 14px; line-height: 1.6;">If you didn't request a password reset, please ignore this email and your password will remain unchanged.</p>
            <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;" />
            <p style="color: #777; font-size: 12px; line-height: 1.6; margin: 0;">For security reasons, this link can only be used once.</p>
          </div>
        </div>
      `
    };
    
    await transporter.sendMail(mailOptions);
    console.log(`Password reset email sent to ${email}`);
    return true;
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return false;
  }
};

/**
 * Send invitation email with password reset link to a new team member
 * @param {string} email - Recipient email
 * @param {Object} data - Invitation data
 * @param {string} data.inviterName - Name of the person who sent the invitation
 * @param {string} data.tenantName - Name of the tenant
 * @param {string} data.roleName - Name of the role assigned
 * @param {string} data.resetLink - Password reset link
 */
const sendInvitationWithPasswordResetEmail = async (email, data) => {
  try {
    const { inviterName, tenantName, roleName, resetLink } = data;
    
    const mailOptions = {
      from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_FROM_ADDRESS}>`,
      to: email,
      subject: `You've been invited to join ${tenantName}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
          <div style="background-color: white; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            <div style="text-align: center; margin-bottom: 30px;">
              <h1 style="color: #333; margin: 0; font-size: 28px;">Welcome to ${tenantName}!</h1>
            </div>
            
            <p style="color: #555; font-size: 16px; line-height: 1.6;">
              Hello,
            </p>
            
            <p style="color: #555; font-size: 16px; line-height: 1.6;">
              <strong>${inviterName}</strong> has invited you to join <strong>${tenantName}</strong> as a <strong>${roleName}</strong>.
            </p>
            
            <p style="color: #555; font-size: 16px; line-height: 1.6;">
              To get started, please set up your account password by clicking the button below:
            </p>
            
            <div style="text-align: center; margin: 40px 0;">
              <a href="${resetLink}" style="background-color: #4CAF50; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px; display: inline-block;">
                Set Your Password
              </a>
            </div>
            
            <p style="color: #777; font-size: 14px; line-height: 1.6;">
              Or copy and paste this link into your browser:
            </p>
            <p style="color: #4CAF50; font-size: 14px; word-break: break-all; background-color: #f5f5f5; padding: 10px; border-radius: 4px;">
              ${resetLink}
            </p>
            
            <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 30px 0; border-radius: 4px;">
              <p style="color: #856404; font-size: 14px; margin: 0;">
                <strong>⏰ Important:</strong> This link will expire in <strong>1 hour</strong>. Please set your password as soon as possible.
              </p>
            </div>
            
            <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;" />
            
            <p style="color: #999; font-size: 12px; line-height: 1.6; margin: 0;">
              If you didn't expect this invitation, you can safely ignore this email. If you have any questions, please contact ${inviterName} or your team administrator.
            </p>
            
            <p style="color: #999; font-size: 12px; line-height: 1.6; margin-top: 10px;">
              For security reasons, this link can only be used once. After setting your password, you'll be able to log in to your account.
            </p>
          </div>
          
          <div style="text-align: center; margin-top: 20px;">
            <p style="color: #999; font-size: 12px;">
              This is an automated message. Please do not reply to this email.
            </p>
          </div>
        </div>
      `
    };
    
    await transporter.sendMail(mailOptions);
    console.log(`Invitation email with password reset sent to ${email}`);
    return true;
  } catch (error) {
    console.error('Error sending invitation email with password reset:', error);
    // Don't throw error to prevent API failure if email sending fails
    return false;
  }
};

module.exports = {
  sendInvitationEmail,
  sendOTPEmail,
  sendPasswordResetEmail,
  sendInvitationWithPasswordResetEmail,
  getFrontendUrl,
  /**
   * Send approval request email to approvers/reviewers
   * @param {string} email - Recipient email
   * @param {Object} data - Context for the email
   * @param {string} data.requesterName - Name of the user requesting approval
   * @param {string} data.tenantName - Name of the tenant/workspace
   * @param {number|string} data.postId - Post ID
   * @param {string} data.postName - Post title/name
   * @param {string|null} data.description - Post description/excerpt
   * @param {string[]} data.platforms - Target platforms
   * @param {string} [data.linkOverride] - Optional direct link override
   */
  sendApprovalRequestEmail: async (email, data) => {
    try {
      const frontendUrl = getFrontendUrl();
      const {
        requesterName,
        tenantName,
        postId,
        postName,
        description,
        platforms = [],
        linkOverride
      } = data;

      const approvalLink = linkOverride || `${frontendUrl}/content?tab=review&postId=${postId}`;
      const platformsText = Array.isArray(platforms) && platforms.length
        ? platforms.map(p => {
            if (typeof p === 'string') return p;
            if (p && typeof p === 'object') {
              if ('platform' in p) return String(p.platform);
              const keys = Object.keys(p);
              return keys.length ? keys[0] : '[unknown]';
            }
            return String(p);
          }).join(', ')
        : 'No channels selected';

      const mailOptions = {
        from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_FROM_ADDRESS}>`,
        to: email,
        subject: `Approval requested: ${postName}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
            <div style="background-color: white; padding: 24px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.08);">
              <h2 style="margin-top: 0; color: #333;">Approval requested</h2>
              <p style="color: #555;">${requesterName} has requested your approval on a post in <strong>${tenantName}</strong>.</p>
              <div style="margin: 16px 0; padding: 12px; background-color: #f5f5f5; border-radius: 6px;">
                <p style="margin: 0; color: #333;"><strong>Post:</strong> ${postName}</p>
                ${description ? `<p style="margin: 8px 0 0; color: #666;"><strong>Summary:</strong> ${description}</p>` : ''}
                <p style="margin: 8px 0 0; color: #666;"><strong>Channels:</strong> ${platformsText}</p>
              </div>
              <div style="text-align: center; margin: 24px 0;">
                <a href="${approvalLink}" style="background-color: #f59e0b; color: white; padding: 12px 20px; text-decoration: none; border-radius: 6px; font-weight: 600;">Review & Approve</a>
              </div>
              <p style="color: #888; font-size: 12px;">If the button doesn’t work, copy and paste this link:</p>
              <p style="color: #4CAF50; font-size: 12px; word-break: break-all; background-color: #f5f5f5; padding: 10px; border-radius: 4px;">${approvalLink}</p>
            </div>
            <div style="text-align: center; margin-top: 12px;">
              <p style="color: #999; font-size: 12px;">This is an automated message. Please do not reply.</p>
            </div>
          </div>
        `
      };

      await transporter.sendMail(mailOptions);
      console.log(`Approval request email sent to ${email} for post ${postId}`);
      return true;
    } catch (error) {
      console.error('Error sending approval request email:', error);
      return false;
    }
  }
};