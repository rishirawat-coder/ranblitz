const request = require('supertest');
const express = require('express');
const authRoutes = require('../../src/routes/v1/auth');
const { User, Tenant, Role } = require('../../src/models');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

// Mock the models
jest.mock('../../src/models');

// Create Express app for testing
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/api/v1/auth', authRoutes);

// Mock error handling middleware
app.use((err, req, res, next) => {
  res.status(err.status || 500).json({
    success: false,
    error: err.message || 'Internal Server Error'
  });
});

describe('Auth API Unit Tests', () => {
  
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /api/v1/auth/register', () => {
    
    it('should register a new user successfully', async () => {
      const mockRole = {
        id: 1,
        name: 'admin',
        permissions: {},
        is_system_role: true
      };

      const mockTenant = {
        id: 1,
        name: 'Test Tenant',
        created_by: 1,
        plan: 'free',
        status: 'active'
      };

      const mockUser = {
        id: 1,
        email: 'newuser@example.com',
        name: 'New User',
        tenant_id: 1,
        role_id: 1,
        is_active: true,
        twofa_enabled: false
      };

      Role.findOne = jest.fn().mockResolvedValue(mockRole);
      Tenant.create = jest.fn().mockResolvedValue(mockTenant);
      Tenant.update = jest.fn().mockResolvedValue([1]);
      User.findOne = jest.fn().mockResolvedValue(null);
      User.create = jest.fn().mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'newuser@example.com',
          password: 'Password@123',
          name: 'New User',
          tenantName: 'Test Tenant'
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Registration successful');
      expect(response.body.data).toHaveProperty('user');
      expect(response.body.data).toHaveProperty('token');
    });

    it('should return 400 if email already exists', async () => {
      const existingUser = {
        id: 1,
        email: 'existing@example.com'
      };

      User.findOne = jest.fn().mockResolvedValue(existingUser);

      const response = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'existing@example.com',
          password: 'Password@123',
          name: 'Existing User',
          tenantName: 'Test Tenant'
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('already registered');
    });

    it('should return 400 if required fields are missing', async () => {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'test@example.com'
          // Missing password, name, tenantName
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

  });

  describe('POST /api/v1/auth/login', () => {
    
    it('should login user successfully with valid credentials', async () => {
      const hashedPassword = await bcrypt.hash('Password@123', 10);
      const mockUser = {
        id: 1,
        email: 'user@example.com',
        password: hashedPassword,
        name: 'Test User',
        tenant_id: 1,
        role_id: 1,
        is_active: true,
        twofa_enabled: false,
        isValidPassword: jest.fn().mockResolvedValue(true)
      };

      User.findOne = jest.fn().mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'user@example.com',
          password: 'Password@123'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Login successful');
      expect(response.body.data).toHaveProperty('token');
      expect(response.body.data).toHaveProperty('user');
    });

    it('should return 401 for invalid email', async () => {
      User.findOne = jest.fn().mockResolvedValue(null);

      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'Password@123'
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('Invalid credentials');
    });

    it('should return 401 for invalid password', async () => {
      const mockUser = {
        id: 1,
        email: 'user@example.com',
        password: 'hashedpassword',
        isValidPassword: jest.fn().mockResolvedValue(false)
      };

      User.findOne = jest.fn().mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'user@example.com',
          password: 'WrongPassword'
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it('should return 403 for inactive user', async () => {
      const mockUser = {
        id: 1,
        email: 'user@example.com',
        is_active: false,
        isValidPassword: jest.fn().mockResolvedValue(true)
      };

      User.findOne = jest.fn().mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'user@example.com',
          password: 'Password@123'
        });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('inactive');
    });

  });

  describe('POST /api/v1/auth/refresh-token', () => {
    
    it('should refresh token successfully', async () => {
      const mockUser = {
        id: 1,
        email: 'user@example.com',
        tenant_id: 1,
        role_id: 1
      };

      const mockRefreshToken = jwt.sign(
        { id: 1, email: 'user@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
      );

      User.findByPk = jest.fn().mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: mockRefreshToken });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('token');
    });

    it('should return 401 without authorization token', async () => {
      const response = await request(app)
        .post('/api/v1/auth/refresh-token')
        .send();

      expect(response.status).toBe(401);
    });

  });

  describe('POST /api/v1/auth/forgot-password', () => {
    
    it('should send reset password email successfully', async () => {
      const mockUser = {
        id: 1,
        email: 'user@example.com',
        save: jest.fn().mockResolvedValue(true)
      };

      User.findOne = jest.fn().mockResolvedValue(mockUser);

      const response = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({
          email: 'user@example.com'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toContain('reset link');
    });

    it('should return 404 for non-existent email', async () => {
      User.findOne = jest.fn().mockResolvedValue(null);

      const response = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({
          email: 'nonexistent@example.com'
        });

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
    });

  });

  describe('POST /api/v1/auth/logout', () => {
    
    it('should logout user successfully', async () => {
      const mockRefreshToken = jwt.sign(
        { id: 1, email: 'user@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
      );

      const response = await request(app)
        .post('/api/v1/auth/logout')
        .send({ refreshToken: mockRefreshToken });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Logout successful');
    });

  });

});

describe('JWT Token Validation Tests', () => {
  
  it('should create valid JWT token with correct payload', () => {
    const payload = {
      userId: 1,
      email: 'test@example.com',
      tenantId: 1,
      roleId: 1
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.email).toBe(payload.email);
    expect(decoded.tenantId).toBe(payload.tenantId);
  });

  it('should reject expired token', () => {
    const token = jwt.sign(
      { userId: 1, email: 'test@example.com' },
      process.env.JWT_SECRET,
      { expiresIn: '0s' }
    );

    expect(() => {
      jwt.verify(token, process.env.JWT_SECRET);
    }).toThrow();
  });

  it('should reject token with invalid secret', () => {
    const token = jwt.sign(
      { userId: 1, email: 'test@example.com' },
      'wrong-secret',
      { expiresIn: '1h' }
    );

    expect(() => {
      jwt.verify(token, process.env.JWT_SECRET);
    }).toThrow();
  });

});

