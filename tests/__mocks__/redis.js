// Mock Redis client for testing

const mockRedisClient = {
  set: jest.fn().mockResolvedValue('OK'),
  get: jest.fn().mockResolvedValue(null),
  del: jest.fn().mockResolvedValue(1),
  expire: jest.fn().mockResolvedValue(1),
  exists: jest.fn().mockResolvedValue(0),
  setex: jest.fn().mockResolvedValue('OK'),
  keys: jest.fn().mockResolvedValue([]),
  isOpen: true,
  isReady: true
};

const getRedisClient = jest.fn(() => mockRedisClient);

const initRedis = jest.fn().mockResolvedValue(mockRedisClient);

const closeRedis = jest.fn().mockResolvedValue(undefined);

module.exports = {
  getRedisClient,
  initRedis,
  closeRedis,
  mockRedisClient
};

