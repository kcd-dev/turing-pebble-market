/**
 * 从 JSON 导入数据到本地 MySQL
 */
import mysql from 'mysql2/promise';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 本地 MySQL 配置
const localDb = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306'),
  user: process.env.DB_USER || 'pebble',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'pebble'
};

// JSON 数据路径
const JSON_PATH = join(__dirname, '..', '..', '..', '..', 'data', 'skillsmp-all-skills.json');

async function importData() {
  console.log('🚀 开始导入数据到本地 MySQL...\n');

  // 读取 JSON
  console.log(`📄 读取 JSON: ${JSON_PATH}`);
  const jsonData = JSON.parse(fs.readFileSync(JSON_PATH, 'utf-8'));
  console.log(`   总计 ${jsonData.total} 条数据\n`);

  // 连接数据库
  const conn = await mysql.createConnection(localDb);
  console.log(`✓ 已连接本地 MySQL: ${localDb.user}@${localDb.host}/${localDb.database}\n`);

  // 清空现有数据
  await conn.query('DELETE FROM skills');
  console.log('✓ 已清空 skills 表\n');

  // 批量插入
  const batchSize = 500;
  const skills = jsonData.skills;
  let inserted = 0;
  let errors = 0;

  console.log('📥 开始批量插入...\n');

  for (let i = 0; i < skills.length; i += batchSize) {
    const batch = skills.slice(i, i + batchSize);

    for (const skill of batch) {
      try {
        // 生成 slug
        const slug = skill.id || `${skill.author}-${skill.name}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');

        await conn.query(`
          INSERT INTO skills (
            external_id, name, slug, description,
            author_name, author_avatar,
            github_url, github_path, github_branch,
            stars, forks, has_marketplace,
            category, agent_type, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')
        `, [
          skill.id,
          skill.name,
          slug,
          skill.description || '',
          skill.author || 'unknown',
          skill.authorAvatar || null,
          skill.githubUrl || null,
          skill.path || null,
          skill.branch || 'main',
          skill.stars || 0,
          skill.forks || 0,
          skill.hasMarketplace ? 1 : 0,
          '开发工具',  // 默认分类
          'claude'     // 默认 agent 类型
        ]);
        inserted++;
      } catch (err) {
        if (!err.message.includes('Duplicate')) {
          errors++;
        }
      }
    }

    process.stdout.write(`\r   已处理: ${Math.min(i + batchSize, skills.length)} / ${skills.length}`);
  }

  console.log('\n');

  // 统计
  const [countResult] = await conn.query('SELECT COUNT(*) as count FROM skills');
  console.log(`✅ 导入完成！`);
  console.log(`   插入: ${inserted} 条`);
  console.log(`   错误: ${errors} 条`);
  console.log(`   数据库中: ${countResult[0].count} 条\n`);

  await conn.end();
}

importData().catch(console.error);
