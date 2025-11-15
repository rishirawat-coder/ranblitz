const redis = require('redis');
const dotenv = require('dotenv');

dotenv.config();

let redisClient;

console.log("Redis URL:", process.env.REDIS_URL);
const connectRedis = async () => {
  try {
    redisClient = redis.createClient({
      url: process.env.REDIS_URL
    });

    redisClient.on('error', (error) => {
      console.error('Redis connection error:', error);
    });

    await redisClient.connect();
    console.log('Redis connection established successfully.');
    
    return redisClient;
  } catch (error) {
    console.error('Unable to connect to Redis:', error);
    throw error;
  }
};

const getRedisClient = () => {
  if (!redisClient) {
    throw new Error('Redis client not initialized');
  }
  return redisClient;
};

module.exports = { connectRedis, getRedisClient };