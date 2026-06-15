/**
 * Pebble 数据库连接模块 - MySQL 版本
 * 连接到美国服务器的 MySQL 数据库
 */

import mysql from 'mysql2/promise';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 读取环境变量
const envPath = join(__dirname, '..', '..', '.env');
const env = {};
if (fs.existsSync(envPath)) {
  const envFile = fs.readFileSync(envPath, 'utf-8');
  envFile.split('\n').forEach(line => {
    line = line.trim();
    if (line && !line.startsWith('#')) {
      const [key, value] = line.split('=');
      if (key && value) {
        env[key.trim()] = value.trim();
      }
    }
  });
}

// 数据库配置
const dbConfig = {
  host: process.env.DB_HOST || env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || env.DB_PORT || '3306'),
  user: process.env.DB_USER || env.DB_USER || 'pebble',
  password: process.env.DB_PASSWORD || env.DB_PASSWORD || '',
  database: process.env.DB_NAME || env.DB_NAME || 'pebble',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  // 增加超时设置以应对网络不稳定
  connectTimeout: 30000 // 30秒连接超时
};

let pool = null;

/**
 * 获取数据库连接池
 * @returns {mysql.Pool} MySQL connection pool
 */
export function getPool() {
  if (!pool) {
    pool = mysql.createPool(dbConfig);
    console.log(`✓ MySQL pool created: ${dbConfig.user}@${dbConfig.host}:${dbConfig.port}/${dbConfig.database}`);
  }
  return pool;
}

/**
 * 获取单个数据库连接
 * @returns {Promise<mysql.Connection>}
 */
export async function getConnection() {
  const pool = getPool();
  return await pool.getConnection();
}

/**
 * 执行查询（带重试）
 * @param {string} sql SQL query
 * @param {Array} params Query parameters
 * @param {number} retries 重试次数
 * @returns {Promise<Array>} Query results
 */
export async function query(sql, params = [], retries = 3) {
  const pool = getPool();

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const [rows] = await pool.query(sql, params);
      return rows;
    } catch (error) {
      // 只在网络超时错误时重试
      if (error.code === 'ETIMEDOUT' && attempt < retries) {
        console.warn(`Query timeout (attempt ${attempt}/${retries}), retrying in 2s...`);
        await new Promise(resolve => setTimeout(resolve, 2000));
        continue;
      }
      // 其他错误或最后一次重试失败，直接抛出
      throw error;
    }
  }
}

/**
 * 关闭数据库连接池
 */
export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
    console.log('✓ MySQL pool closed');
  }
}

// 优雅关闭
process.on('SIGINT', async () => {
  await closePool();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await closePool();
  process.exit(0);
});
