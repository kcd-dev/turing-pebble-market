/**
 * Pebble 数据库初始化脚本 - MySQL 版本
 * 连接到美国服务器的 MySQL 创建 pebble 数据库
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

const dbConfig = {
  host: process.env.DB_HOST || env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || env.DB_PORT || '3306'),
  user: process.env.DB_USER || env.DB_USER || 'pebble',
  password: process.env.DB_PASSWORD || env.DB_PASSWORD || ''
};

const dbName = process.env.DB_NAME || env.DB_NAME || 'pebble';
const SCHEMA_PATH = join(__dirname, '..', '..', '..', 'docs', 'DATABASE-MYSQL.sql');

console.log('🪨 Pebble Database Initialization (MySQL)');
console.log('==========================================\n');

async function init() {
  let connection = null;

  try {
    // 直接连接到数据库
    console.log(`🔌 Connecting to MySQL: ${dbConfig.user}@${dbConfig.host}:${dbConfig.port}/${dbName}`);
    connection = await mysql.createConnection({ ...dbConfig, database: dbName });
    console.log(`✓ Connected to database: ${dbName}\n`);

    // 读取 SQL schema
    console.log(`📄 Reading schema from: ${SCHEMA_PATH}`);
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf-8');

    // 执行 SQL
    console.log('\n🔨 Executing SQL statements...\n');

    // 移除注释，然后分割 SQL 语句
    const cleanedSchema = schema
      .split('\n')
      .filter(line => !line.trim().startsWith('--'))
      .join('\n');

    const statements = cleanedSchema
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    let successCount = 0;
    let errorCount = 0;
    let skipCount = 0;

    for (const stmt of statements) {
      try {
        await connection.query(stmt);

        // 输出执行的语句类型
        if (stmt.includes('CREATE TABLE')) {
          const tableName = stmt.match(/CREATE TABLE.*?`?(\w+)`?/)?.[1];
          console.log(`  ✓ Created table: ${tableName}`);
        } else if (stmt.includes('CREATE INDEX') || stmt.includes('INDEX')) {
          console.log(`  ✓ Created indexes`);
          skipCount++; // 索引在表创建时已经定义
          continue;
        } else if (stmt.includes('INSERT')) {
          const tableName = stmt.match(/INSERT.*?INTO\s+`?(\w+)`?/)?.[1];
          const match = stmt.match(/VALUES\s*\(/g);
          const rowCount = match ? match.length : 1;
          console.log(`  ✓ Inserted ${rowCount} row(s) into: ${tableName}`);
        }

        successCount++;
      } catch (error) {
        // 忽略 "already exists" 和 "duplicate entry" 错误
        if (error.message.includes('already exists') ||
            error.message.includes('Duplicate entry')) {
          skipCount++;
          continue;
        }
        console.error(`  ✗ Error: ${error.message}`);
        console.error(`  Statement: ${stmt.substring(0, 100)}...`);
        errorCount++;
      }
    }

    console.log(`\n📊 Execution Summary:`);
    console.log(`   - Successful: ${successCount}`);
    console.log(`   - Skipped: ${skipCount}`);
    console.log(`   - Errors: ${errorCount}`);

    // 验证数据库
    console.log('\n🔍 Verifying database...\n');

    const [tables] = await connection.query(`SHOW TABLES`);
    console.log(`  Tables created: ${tables.length}`);
    tables.forEach(t => {
      const tableName = Object.values(t)[0];
      console.log(`    - ${tableName}`);
    });

    // 显示统计信息
    console.log('\n📈 Data Statistics:\n');

    const stats = [
      { table: 'users', query: 'SELECT COUNT(*) as count FROM users' },
      { table: 'skills', query: 'SELECT COUNT(*) as count FROM skills' },
      { table: 'skill_versions', query: 'SELECT COUNT(*) as count FROM skill_versions' },
      { table: 'reviews', query: 'SELECT COUNT(*) as count FROM reviews' },
      { table: 'categories', query: 'SELECT COUNT(*) as count FROM categories' }
    ];

    for (const s of stats) {
      try {
        const [rows] = await connection.query(s.query);
        console.log(`  ${s.table.padEnd(20)}: ${rows[0].count} rows`);
      } catch (err) {
        console.log(`  ${s.table.padEnd(20)}: N/A`);
      }
    }

    await connection.end();

    console.log('\n✅ Database initialization completed successfully!\n');
    console.log(`🎯 Next steps:`);
    console.log(`   1. Start the server: npm run dev`);
    console.log(`   2. Test the API: curl http://localhost:3000/api/skills`);
    console.log(`   3. MySQL connection: ${dbConfig.user}@${dbConfig.host}:${dbConfig.port}/${dbName}`);
    console.log('');

  } catch (error) {
    console.error('\n❌ Database initialization failed:');
    console.error(error);
    if (connection) {
      await connection.end();
    }
    process.exit(1);
  }
}

init();
