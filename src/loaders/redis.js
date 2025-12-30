const redis = require('redis');
const dotenv = require('dotenv');

dotenv.config();

let redisClient;

const connectRedis = async () => {
  if (!process.env.REDIS_URL) {
    return null;
  }

  try {
    redisClient = redis.createClient({
      url: process.env.REDIS_URL,
      socket: {
        connectTimeout: 5000, // 5 second connection timeout
        reconnectStrategy: (retries) => {
          if (retries > 10) {
            console.error('Redis reconnection failed after 10 retries');
            return new Error('Redis reconnection limit exceeded');
          }
          return Math.min(retries * 100, 3000); // Exponential backoff, max 3s
        },
        // Optimize for high concurrency
        keepAlive: 30000, // Keep connection alive
        noDelay: true // Disable Nagle's algorithm for lower latency
      },
      // Enable command queuing for better performance under high load
      commandsQueueMaxLength: 10000,
      // Optimize for high throughput
      pingInterval: 30000, // Ping every 30s to keep connection alive
      // Disable auto pipelining for better control
      disableClientInfo: true
    });

    redisClient.on('error', (error) => {
      console.error('Redis connection error:', error);
    });

    redisClient.on('connect', () => {
      console.log('Redis connecting...');
    });

    redisClient.on('ready', () => {
      console.log('Redis connection established successfully.');
    });

    await redisClient.connect();
    
    return redisClient;
  } catch (error) {
    console.error('Unable to connect to Redis:', error);
    try {
      if (redisClient) {
        await redisClient.disconnect();
      }
    } catch (disconnectError) {
      if (!disconnectError || disconnectError.name !== 'ClientClosedError') {
        console.error('Failed to cleanup Redis client after connection error:', disconnectError);
      }
    } finally {
      redisClient = undefined;
    }
    // Don't throw - allow app to continue without Redis
    // The controllers will fall back to database
    return null;
  }
};

const getRedisClient = () => {
  if (!redisClient) {
    throw new Error('Redis client not initialized');
  }
  // Check if client is still connected
  if (!redisClient.isReady && !redisClient.isOpen) {
    throw new Error('Redis client not connected');
  }
  return redisClient;
};

module.exports = { connectRedis, getRedisClient };
