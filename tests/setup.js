// Test setup file
require('dotenv').config({ path: '.env' });

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-testing';
process.env.JWT_EXPIRATION = '1h';

// Mock Redis before any imports
jest.mock('../src/loaders/redis', () => require('./__mocks__/redis'));

// Increase timeout for database operations
jest.setTimeout(10000);

// Global test utilities
global.testUser = {
  email: 'test@example.com',
  password: 'Test@1234',
  name: 'Test User'
};

console.log('Test environment initialized');

