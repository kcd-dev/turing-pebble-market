#!/usr/bin/env node
/**
 * 技能自动分类脚本
 * 根据 name 和 description 关键词批量更新技能分类
 */

import mysql from 'mysql2/promise';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306'),
  user: process.env.DB_USER || 'pebble',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'pebble',
  waitForConnections: true,
  connectionLimit: 10,
});

// 分类规则：关键词 -> 分类slug
const CLASSIFICATION_RULES = {
  development: [
    'test', 'testing', 'code', 'review', 'debug', 'build', 'deploy', 'CI/CD', 'git', 'github',
    'architecture', 'refactor', 'lint', 'compile', 'framework', 'library', 'API', 'REST',
    'GraphQL', 'TypeScript', 'JavaScript', 'Python', 'Java', 'C++', 'Rust', 'Go',
    'docker', 'kubernetes', 'engineer', 'developer', 'programming', 'software'
  ],
  product: [
    'design', 'UI', 'UX', 'prototype', 'user', 'interface', 'asset', 'animation',
    'mockup', 'wireframe', 'figma', 'sketch', 'adobe', 'brand', 'style guide'
  ],
  business: [
    'business', 'KPI', 'metrics', 'analytics', 'ROI', 'revenue', 'market', 'sales',
    'strategy', 'planning', 'finance', 'budget', 'profit', 'growth', 'milestone'
  ],
  content: [
    'writing', 'blog', 'article', 'marketing', 'copy', 'content', 'documentation',
    'docs', 'README', 'guide', 'tutorial', 'newsletter', 'email', 'SEO'
  ],
  data: [
    'data', 'RAG', 'pipeline', 'fetch', 'query', 'database', 'SQL', 'NoSQL',
    'analytics', 'visualization', 'chart', 'dashboard', 'ETL', 'DataFrame'
  ],
  automation: [
    'workflow', 'automation', 'orchestrator', 'task', 'schedule', 'cron',
    'RPA', 'bot', 'agent', 'CI', 'pipeline', 'trigger', 'webhook'
  ],
  education: [
    'learning', 'tutorial', 'course', 'education', 'teaching', 'training',
    'study', 'lesson', 'exam', 'quiz', 'knowledge', 'skill'
  ],
};

/**
 * 根据关键词匹配分类
 */
function classifySkill(name, description) {
  const text = `${name} ${description}`.toLowerCase();

  // 按优先级匹配（优先匹配更具体的分类）
  const priorities = ['product', 'business', 'data', 'content', 'automation', 'education', 'development'];

  for (const category of priorities) {
    const keywords = CLASSIFICATION_RULES[category];
    for (const keyword of keywords) {
      if (text.includes(keyword.toLowerCase())) {
        return category;
      }
    }
  }

  return 'others'; // 默认分类
}

async function main() {
  try {
    console.log('🚀 开始技能分类...\n');

    // 1. 读取所有技能
    const [skills] = await pool.query(
      'SELECT id, name, description FROM skills'
    );

    console.log(`📊 总共 ${skills.length} 个技能需要分类\n`);

    // 2. 批量分类
    const classifications = {};
    const updates = [];

    for (const skill of skills) {
      const category = classifySkill(skill.name, skill.description || '');
      classifications[category] = (classifications[category] || 0) + 1;
      updates.push({ id: skill.id, category });
    }

    // 3. 批量更新数据库（分批更新，避免单次查询过大）
    console.log('📝 开始更新数据库...\n');
    const batchSize = 1000;

    for (let i = 0; i < updates.length; i += batchSize) {
      const batch = updates.slice(i, i + batchSize);

      // 构建 CASE WHEN 语句
      const caseWhen = batch
        .map(u => `WHEN id = ${u.id} THEN '${u.category}'`)
        .join('\n      ');

      const ids = batch.map(u => u.id).join(',');

      await pool.query(`
        UPDATE skills
        SET category = CASE
          ${caseWhen}
        END
        WHERE id IN (${ids})
      `);

      console.log(`  ✓ 已更新 ${Math.min(i + batchSize, updates.length)} / ${updates.length}`);
    }

    // 4. 更新 categories 表的 skill_count
    console.log('\n📊 更新分类统计...\n');

    await pool.query(`
      UPDATE categories c
      SET skill_count = (
        SELECT COUNT(*) FROM skills s WHERE s.category = c.slug
      )
    `);

    // 5. 显示统计结果
    const [stats] = await pool.query(`
      SELECT c.name, c.slug, c.skill_count
      FROM categories c
      ORDER BY c.skill_count DESC
    `);

    console.log('✅ 分类完成！\n');
    console.log('分类统计：');
    console.log('━'.repeat(50));

    for (const stat of stats) {
      const bar = '█'.repeat(Math.floor(stat.skill_count / 500));
      console.log(`${stat.name.padEnd(10)} │ ${String(stat.skill_count).padStart(6)} │ ${bar}`);
    }

    console.log('━'.repeat(50));

  } catch (error) {
    console.error('❌ 分类失败:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
