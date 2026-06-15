/**
 * GitHub Skills 数据导入脚本
 * 从 JSON 文件导入 756 个 Claude Skills 到 MySQL 数据库
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query } from '../src/db/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 数据文件路径
const DATA_PATH = '/Users/houzi/code/06-production-business-money-live/website-fetch-analysize-data-skills/data/claude-skills-all.json';

// 分类图标映射
const CATEGORY_ICONS = {
  'cli-tools': '⚡',
  'code-editors': '📝',
  'api-clients': '🔌',
  'testing': '🧪',
  'devops-automation': '🔧',
  'data-processing': '📊',
  'web-scraping': '🕷️',
  'ai-integration': '🤖',
  'documentation': '📚',
  'git-automation': '🔀'
};

// 统计信息
const stats = {
  total: 0,
  imported: 0,
  skipped: 0,
  errors: 0,
  usersCreated: 0,
  categoriesCreated: 0
};

/**
 * 清理字符串，防止 SQL 注入
 */
function sanitize(str) {
  if (!str) return '';
  return String(str).trim().slice(0, 255);
}

/**
 * 从 GitHub ID 生成 slug
 */
function generateSlug(githubId) {
  return githubId.replace(/^github-/, '').replace(/^[^:]+:/, '').toLowerCase();
}

/**
 * 提取标签（合并 topics 和 language）
 */
function extractTags(skill) {
  const tags = [];

  // 添加编程语言
  if (skill.language && skill.language !== 'null') {
    tags.push(skill.language);
  }

  // 添加 topics（最多 10 个）
  if (skill.topics && Array.isArray(skill.topics)) {
    tags.push(...skill.topics.slice(0, 10));
  }

  // 去重并限制数量
  return [...new Set(tags)].slice(0, 10);
}

/**
 * 导入单个技能
 */
async function importSkill(skill, categoryName, categorySlug) {
  try {
    // 1. 创建或获取用户
    const [users] = await query(
      `INSERT INTO users (username, email, avatar_url, bio) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [
        sanitize(skill.author),
        `${sanitize(skill.author)}@github.local`,
        skill.authorAvatar || null,
        `GitHub: ${skill.fullName || skill.name}`
      ]
    );

    const userId = users.insertId;
    if (users.affectedRows > 0) stats.usersCreated++;

    // 2. 创建或获取分类
    const categoryIcon = CATEGORY_ICONS[categorySlug] || '📦';
    const [categories] = await query(
      `INSERT INTO categories (name, slug, description, icon) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [
        categoryName,
        categorySlug,
        `GitHub ${categoryName} - 来自 Claude Skills`,
        categoryIcon
      ]
    );

    const categoryId = categories.insertId;
    if (categories.affectedRows > 0) stats.categoriesCreated++;

    // 3. 检查技能是否已存在（通过 slug）
    const slug = generateSlug(skill.id);
    const [existing] = await query('SELECT id FROM skills WHERE slug = ?', [slug]);

    if (existing.length > 0) {
      stats.skipped++;
      console.log(`⊘ Skipped: ${skill.name} (already exists)`);
      return;
    }

    // 4. 准备技能数据
    const tags = extractTags(skill);
    const description = sanitize(skill.description).slice(0, 500);
    const stars = skill.stars || 0;
    const forks = skill.forks || 0;
    const updatedAt = skill.updatedAt ? new Date(skill.updatedAt * 1000) : new Date();
    const createdAt = skill.createdAt ? new Date(skill.createdAt * 1000) : new Date();

    // 5. 插入技能
    await query(
      `INSERT INTO skills (
        name, slug, description, readme, category, category_id, tags, agent_type,
        current_version, author_id, price, status, downloads, rating, rating_count,
        github_url, homepage_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sanitize(skill.name),
        slug,
        description,
        description, // readme 暂时用 description
        categoryName,
        categoryId,
        JSON.stringify(tags),
        'claude',
        '1.0.0',
        userId,
        '0.00',
        'published',
        stars, // 使用 stars 作为下载量/热度指标
        '4.5', // 默认评分
        0,
        skill.githubUrl || null,
        skill.homepage || null,
        createdAt,
        updatedAt
      ]
    );

    stats.imported++;
    console.log(`✓ Imported [${stats.imported}/${stats.total}]: ${skill.name} (${categoryName})`);

  } catch (error) {
    stats.errors++;
    console.error(`✗ Error importing ${skill.name}:`, error.message);
  }
}

/**
 * 主导入函数
 */
async function importGitHubSkills() {
  console.log('🪨 Pebble GitHub Skills Importer');
  console.log('=====================================\n');

  // 检查数据文件
  if (!fs.existsSync(DATA_PATH)) {
    console.error(`❌ Data file not found: ${DATA_PATH}`);
    process.exit(1);
  }

  console.log(`📂 Reading data from: ${DATA_PATH}`);

  // 读取数据
  let jsonData;
  try {
    const rawData = fs.readFileSync(DATA_PATH, 'utf-8');
    jsonData = JSON.parse(rawData);
  } catch (error) {
    console.error(`❌ Failed to parse JSON:`, error.message);
    process.exit(1);
  }

  console.log(`✓ Data loaded successfully\n`);

  // 遍历所有分类
  for (const [categoryKey, categoryData] of Object.entries(jsonData.categories)) {
    console.log(`\n📦 Processing category: ${categoryData.name} (${categoryData.skills.length} skills)`);

    for (const skill of categoryData.skills) {
      stats.total++;
      await importSkill(skill, categoryData.name, categoryKey);
    }
  }

  // 打印统计信息
  console.log('\n=====================================');
  console.log('📊 Import Statistics:');
  console.log(`  Total skills:      ${stats.total}`);
  console.log(`  ✓ Imported:        ${stats.imported}`);
  console.log(`  ⊘ Skipped:         ${stats.skipped}`);
  console.log(`  ✗ Errors:          ${stats.errors}`);
  console.log(`  New users:         ${stats.usersCreated}`);
  console.log(`  New categories:    ${stats.categoriesCreated}`);
  console.log('=====================================\n');

  // 验证导入结果
  console.log('🔍 Verifying import...\n');

  const [skillCount] = await query('SELECT COUNT(*) as count FROM skills');
  const [userCount] = await query('SELECT COUNT(*) as count FROM users');
  const [categoryCount] = await query('SELECT COUNT(*) as count FROM categories');

  console.log(`  Skills in DB:      ${skillCount[0].count}`);
  console.log(`  Users in DB:       ${userCount[0].count}`);
  console.log(`  Categories in DB:  ${categoryCount[0].count}`);

  console.log('\n✅ Import complete!');
  console.log('\n🧪 Test the API:');
  console.log(`  curl http://localhost:3000/api/skills`);

  process.exit(0);
}

// 运行导入
importGitHubSkills().catch((error) => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
