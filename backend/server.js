/**
 * Pebble Server - Claude Code Skills 的下一代 CLI 形态
 * Fastify + MySQL
 */

import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Redis from 'ioredis';
import { exec } from 'child_process';
import archiver from 'archiver';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool, query } from './src/db/database.js';

// 获取 __dirname (ES modules)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 环境配置
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';

const fastify = Fastify({
  logger: {
    level: IS_PROD ? 'info' : 'debug',
    transport: IS_PROD ? undefined : {
      target: 'pino-pretty',
      options: {
        translateTime: 'HH:MM:ss Z',
        ignore: 'pid,hostname'
      }
    }
  }
});

// 统一错误响应格式
function errorResponse(code, message, details = null) {
  const response = {
    success: false,
    error: { code, message }
  };
  // 生产环境不暴露详细错误信息
  if (!IS_PROD && details) {
    response.error.details = details;
  }
  return response;
}

// 全局错误处理器
fastify.setErrorHandler((error, request, reply) => {
  // 限流错误特殊处理（不记录为错误日志）
  if (error.success === false && error.error?.code === 'RATE_LIMIT_EXCEEDED') {
    return reply.code(429).send(error);
  }

  // 其他错误记录日志
  fastify.log.error({
    err: error,
    req: {
      method: request.method,
      url: request.url,
      params: request.params,
      query: request.query
    }
  }, 'Request error');

  // 区分不同错误类型
  if (error.validation) {
    reply.code(400).send(errorResponse('VALIDATION_ERROR', 'Invalid request parameters'));
  } else if (error.statusCode === 404) {
    reply.code(404).send(errorResponse('NOT_FOUND', 'Resource not found'));
  } else {
    reply.code(500).send(errorResponse('SERVER_ERROR', 'Internal server error'));
  }
});

// 请求日志钩子
fastify.addHook('onResponse', (request, reply, done) => {
  fastify.log.info({
    method: request.method,
    url: request.url,
    statusCode: reply.statusCode,
    responseTime: reply.elapsedTime
  }, 'Request completed');
  done();
});

// 404 路由处理 (SPA 支持)
fastify.setNotFoundHandler((request, reply) => {
  // API 路由返回 404 JSON
  if (request.url.startsWith('/api')) {
    fastify.log.warn({ method: request.method, url: request.url }, 'API route not found');
    return reply.code(404).send(errorResponse('ROUTE_NOT_FOUND', `Route ${request.method}:${request.url} not found`));
  }

  // 非 API 路由返回 index.html (SPA 前端路由)
  reply.sendFile('index.html');
});

// 配置 Redis (Rate Limiting)
let redis;
const redisUrl = process.env.UPSTASH_REDIS_URL || process.env.REDIS_URL;
if (redisUrl) {
  const redisOptions = {
    family: 4,
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    lazyConnect: false,
  };

  // Upstash/rediss 需要 TLS；本机 redis://127.0.0.1 不启用 TLS。
  if (redisUrl.startsWith('rediss://') || redisUrl.includes('upstash')) {
    redisOptions.tls = { rejectUnauthorized: false };
  }

  redis = new Redis(redisUrl, redisOptions);

  redis.on('connect', () => {
    fastify.log.info('✓ Redis connected');
  });

  redis.on('error', (err) => {
    fastify.log.error({ err }, '✗ Redis connection error');
  });

  redis.on('ready', () => {
    fastify.log.info('✓ Redis ready');
  });
}

// 注册 Rate Limit
await fastify.register(rateLimit, {
  global: true,
  max: 100, // 每分钟最多 100 个请求
  timeWindow: '1 minute',
  cache: 10000,
  redis: redis, // 使用 Upstash Redis 存储
  skipOnError: true, // Redis 故障时跳过限流（不影响服务）
  keyGenerator: (request) => {
    // 优先使用 Cloudflare 传递的真实 IP
    return request.headers['cf-connecting-ip'] || request.ip;
  },
  errorResponseBuilder: (request, context) => {
    // 直接返回响应对象，不要抛出错误
    return errorResponse('RATE_LIMIT_EXCEEDED', `请求过于频繁，请 ${Math.ceil(context.ttl / 1000)} 秒后重试`, {
      retryAfter: Math.ceil(context.ttl / 1000)
    });
  },
  addHeaders: {
    'x-ratelimit-limit': true,
    'x-ratelimit-remaining': true,
    'x-ratelimit-reset': true,
    'retry-after': true
  }
});

// 注册 CORS
await fastify.register(cors, {
  origin: true // 允许所有来源（开发环境）
});

// 注册静态文件服务 (前端 dist/)
await fastify.register(fastifyStatic, {
  root: path.join(__dirname, '../client/dist'),
  prefix: '/',
  constraints: {} // 允许在同一路径上定义其他路由
});

// 健康检查
fastify.get('/health', async (request, reply) => {
  try {
    await query('SELECT 1');
    return { status: 'ok', service: 'pebble', version: '1.0.0', database: 'connected' };
  } catch (error) {
    reply.code(500);
    return { status: 'error', service: 'pebble', version: '1.0.0', database: 'disconnected' };
  }
});

// API 路由前缀
fastify.get('/api', async (request, reply) => {
  return {
    message: 'Welcome to Pebble API - 超越 Claude Code Skills 的智能 CLI 市场',
    version: '1.0.0',
    endpoints: {
      skills: '/api/skills',
      auth: '/api/auth',
      trending: '/api/trending',
      categories: '/api/categories',
      search: '/api/search'
    }
  };
});

// Skills 列表 API
fastify.get('/api/skills', async (request, reply) => {
  const { page = 1, limit = 20, category, agent_type, sort = 'downloads', q } = request.query;

  // 参数验证
  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 20));

  // 验证排序参数
  const validSorts = ['downloads', 'rating', 'updated', 'newest', 'stars'];
  const safeSort = validSorts.includes(sort) ? sort : 'downloads';

  try {
    let sql = `
      SELECT
        s.id,
        s.external_id,
        s.name,
        s.slug,
        s.description,
        s.category,
        s.tags,
        s.agent_type,
        s.current_version,
        s.downloads,
        s.rating,
        s.rating_count,
        s.github_url,
        s.github_path,
        s.github_branch,
        s.stars,
        s.forks,
        s.has_marketplace,
        s.updated_at,
        s.author_name,
        s.author_avatar
      FROM skills s
      WHERE s.status = ?
    `;

    const params = ['published'];

    // 分类筛选（支持多选）
    if (category) {
      const cats = category.split(',')
                          .map(c => c.trim())
                          .filter(c => c !== ''); // 过滤空字符串

      if (cats.length > 0) {
        const placeholders = cats.map(() => '?').join(',');
        sql += ` AND s.category IN (${placeholders})`;
        params.push(...cats);
      }
    }

    // Agent 类型筛选
    if (agent_type && agent_type !== 'all') {
      sql += ' AND (s.agent_type = ? OR s.agent_type = ?)';
      params.push(agent_type, 'all');
    }

    // 搜索
    if (q) {
      sql += ' AND (s.name LIKE ? OR s.description LIKE ?)';
      const searchTerm = `%${q}%`;
      params.push(searchTerm, searchTerm);
    }

    // 排序
    const sortMap = {
      downloads: 's.downloads DESC',
      rating: 's.rating DESC, s.rating_count DESC',
      updated: 's.updated_at DESC',
      newest: 's.created_at DESC',
      stars: 's.stars DESC'
    };
    sql += ` ORDER BY ${sortMap[safeSort] || sortMap.downloads}`;

    // 分页（使用已验证的参数）
    const offset = (pageNum - 1) * limitNum;
    sql += ' LIMIT ? OFFSET ?';
    params.push(limitNum, offset);

    const skills = await query(sql, params);

    // 总数
    let countSql = 'SELECT COUNT(*) as total FROM skills WHERE status = ?';
    const countParams = ['published'];

    if (category) {
      const cats = category.split(',')
                          .map(c => c.trim())
                          .filter(c => c !== '');

      if (cats.length > 0) {
        const placeholders = cats.map(() => '?').join(',');
        countSql += ` AND category IN (${placeholders})`;
        countParams.push(...cats);
      }
    }
    if (agent_type && agent_type !== 'all') {
      countSql += ' AND (agent_type = ? OR agent_type = ?)';
      countParams.push(agent_type, 'all');
    }
    if (q) {
      countSql += ' AND (name LIKE ? OR description LIKE ?)';
      const searchTerm = `%${q}%`;
      countParams.push(searchTerm, searchTerm);
    }

    const countResult = await query(countSql, countParams);
    const total = countResult[0].total;

    // 处理数据
    skills.forEach(skill => {
      skill.author = {
        username: skill.author_name,
        avatar_url: skill.author_avatar
      };
      // 确保数字字段不为 null
      skill.stars = skill.stars || 0;
      skill.forks = skill.forks || 0;
      skill.downloads = skill.downloads || 0;
      delete skill.author_name;
      delete skill.author_avatar;
    });

    return {
      success: true,
      data: {
        skills,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          total_pages: Math.ceil(total / limitNum)
        }
      }
    };
  } catch (error) {
    fastify.log.error({ err: error, query: request.query }, 'Failed to fetch skills');
    reply.code(500);
    return errorResponse('SERVER_ERROR', 'Failed to fetch skills', error.message);
  }
});

// Skill 详情 API
fastify.get('/api/skills/:slug', async (request, reply) => {
  const { slug } = request.params;

  try {
    const skillResult = await query(`
      SELECT s.*
      FROM skills s
      WHERE s.slug = ? AND s.status = 'published'
    `, [slug]);

    if (skillResult.length === 0) {
      reply.code(404);
      return {
        success: false,
        error: {
          code: 'SKILL_NOT_FOUND',
          message: 'Skill not found'
        }
      };
    }

    const skill = skillResult[0];

    // 获取版本列表
    const versions = await query(`
      SELECT version, changelog, downloads, created_at
      FROM skill_versions
      WHERE skill_id = ?
      ORDER BY created_at DESC
    `, [skill.id]);

    // 构建 author 对象
    skill.author = {
      username: skill.author_name,
      avatar_url: skill.author_avatar
    };

    // 确保数字字段不为 null
    skill.stars = skill.stars || 0;
    skill.forks = skill.forks || 0;
    skill.downloads = skill.downloads || 0;

    // 删除冗余字段
    delete skill.author_name;
    delete skill.author_avatar;

    skill.versions = versions;

    return {
      success: true,
      data: skill
    };
  } catch (error) {
    fastify.log.error({ err: error, slug: request.params.slug }, 'Failed to fetch skill');
    reply.code(500);
    return errorResponse('SERVER_ERROR', 'Failed to fetch skill', error.message);
  }
});

// Trending Skills
fastify.get('/api/trending', async (request, reply) => {
  try {
    // 简化版：按下载量排序
    const daily = await query(`
      SELECT s.*
      FROM skills s
      WHERE s.status = 'published'
      ORDER BY s.downloads DESC
      LIMIT 10
    `);

    daily.forEach(skill => {
      skill.author = {
        username: skill.author_name,
        avatar_url: skill.author_avatar
      };
      // 确保数字字段不为 null
      skill.stars = skill.stars || 0;
      skill.forks = skill.forks || 0;
      skill.downloads = skill.downloads || 0;
      delete skill.author_name;
      delete skill.author_avatar;
    });

    return {
      success: true,
      data: {
        daily,
        weekly: daily, // 简化版
        monthly: daily
      }
    };
  } catch (error) {
    fastify.log.error({ err: error }, 'Failed to fetch trending');
    reply.code(500);
    return errorResponse('SERVER_ERROR', 'Failed to fetch trending', error.message);
  }
});

// Categories
fastify.get('/api/categories', async (request, reply) => {
  try {
    const categories = await query(`
      SELECT * FROM categories ORDER BY skill_count DESC
    `);

    return {
      success: true,
      data: { categories }
    };
  } catch (error) {
    fastify.log.error({ err: error }, 'Failed to fetch categories');
    reply.code(500);
    return errorResponse('SERVER_ERROR', 'Failed to fetch categories', error.message);
  }
});

// 下载 Skill 包（pebble install 使用）
// 使用通配符路由支持包含斜杠的 package ID（如 anthropics/skills/tree/main/skills/docx）
fastify.get('/api/v1/packages/download/*', async (request, reply) => {
  // 从完整路径中提取 package ID
  const fullPath = request.url.split('?')[0]; // 移除查询参数
  const id = fullPath.replace('/api/v1/packages/download/', '');
  const { version } = request.query;

  try {
    // 并行查询：数据库 + ghub 搜索
    const [dbResult, ghubResult] = await Promise.allSettled([
      // 数据库查询
      query(
        'SELECT * FROM skills WHERE (external_id = ? OR slug = ?) AND status = ?',
        [id, id, 'published']
      ),
      // ghub 搜索（通过子进程调用）
      new Promise((resolve) => {
        try {
          exec(`ghub search "${id}" --limit 1`, { timeout: 5000 }, (error, stdout, stderr) => {
            if (error) {
              fastify.log.debug({ package_id: id, error: error.message }, 'ghub search failed');
              resolve(null); // ghub 搜索失败不报错，返回 null
              return;
            }

            try {
              // 解析 ghub 输出，提取 GitHub URL
              const match = stdout.match(/链接: (https:\/\/github\.com\/[^\s]+)/);
              if (match) {
                const githubUrl = match[1];
                // 提取 owner/repo
                const urlMatch = githubUrl.match(/github\.com\/([^\/]+\/[^\/]+)/);
                if (urlMatch) {
                  fastify.log.debug({ package_id: id, github_url: urlMatch[1] }, 'ghub search succeeded');
                  resolve({ github_url: urlMatch[1] });
                } else {
                  resolve(null);
                }
              } else {
                resolve(null);
              }
            } catch (parseError) {
              fastify.log.debug({ package_id: id, error: parseError.message }, 'ghub parse failed');
              resolve(null);
            }
          });
        } catch (err) {
          fastify.log.debug({ package_id: id, error: err.message }, 'ghub exec failed');
          resolve(null);
        }
      })
    ]);

    // 调试日志
    fastify.log.debug({
      package_id: id,
      dbResult: {
        status: dbResult.status,
        hasValue: !!dbResult.value,
        valueLength: dbResult.value ? dbResult.value.length : 0
      },
      ghubResult: {
        status: ghubResult.status,
        hasValue: !!ghubResult.value,
        value: ghubResult.value
      }
    }, 'Query results');

    let skillInfo = null;

    // 优先使用数据库结果
    if (dbResult.status === 'fulfilled' && dbResult.value && dbResult.value.length > 0) {
      skillInfo = dbResult.value[0];
      fastify.log.info({ package_id: id }, 'Found skill in database');
    }
    // Fallback 到 ghub 搜索结果
    else if (ghubResult.status === 'fulfilled' && ghubResult.value && ghubResult.value.github_url) {
      skillInfo = {
        name: id,
        github_url: ghubResult.value.github_url,
        github_path: 'SKILL.md', // 默认路径
        github_branch: 'main' // 默认分支
      };
      fastify.log.info({ package_id: id, github_url: skillInfo.github_url }, 'Found skill via ghub search');
    }
    // Fallback 3: 直接识别 GitHub URL 格式的 ID
    // 格式: owner/repo/tree/branch/path 或 github.com/owner/repo/tree/branch/path
    else {
      const githubUrlPattern = /^(?:https?:\/\/)?(?:github\.com\/)?([^\/]+\/[^\/]+)(?:\/tree\/([^\/]+)(?:\/(.+))?)?$/;
      const match = id.match(githubUrlPattern);

      if (match) {
        const ownerRepo = match[1];
        const branch = match[2] || 'main';
        const path = match[3] || '';

        skillInfo = {
          name: id.split('/').pop() || id,
          github_url: ownerRepo,
          github_path: path ? `${path}/SKILL.md` : 'SKILL.md',
          github_branch: branch
        };
        fastify.log.info({ package_id: id, parsed: skillInfo }, 'Recognized as GitHub URL format');
      }
    }

    // 都没找到
    if (!skillInfo) {
      fastify.log.warn({ package_id: id }, 'Package not found in database, ghub, or valid GitHub URL');
      reply.code(404);
      return errorResponse('PACKAGE_NOT_FOUND', `Package '${id}' not found`);
    }

    // 解析 GitHub URL（可能是完整 URL 或 owner/repo 格式）
    let ownerRepo = skillInfo.github_url;
    let filePath = skillInfo.github_path || 'SKILL.md';
    let branch = skillInfo.github_branch || 'main';

    // 如果是完整的 GitHub URL，需要解析
    if (skillInfo.github_url.includes('github.com')) {
      // 示例: https://github.com/owner/repo/tree/main/.claude/skills/xxx
      const urlMatch = skillInfo.github_url.match(/github\.com\/([^\/]+\/[^\/]+)(?:\/tree\/([^\/]+)\/(.+))?/);
      if (urlMatch) {
        ownerRepo = urlMatch[1]; // owner/repo
        if (urlMatch[2]) {
          branch = urlMatch[2]; // 分支名
        }
        if (urlMatch[3]) {
          filePath = `${urlMatch[3]}/${filePath}`; // 路径 + 文件名
        }
      }
    }

    // 构建 GitHub Raw URL
    const githubRawUrl = `https://raw.githubusercontent.com/${ownerRepo}/${branch}/${filePath}`;

    fastify.log.info({ package_id: id, url: githubRawUrl }, 'Downloading from GitHub');

    // 从 GitHub 下载文件
    const response = await fetch(githubRawUrl);

    if (!response.ok) {
      fastify.log.error({
        package_id: id,
        url: githubRawUrl,
        status: response.status
      }, 'Failed to download from GitHub');

      reply.code(404);
      return errorResponse('FILE_NOT_FOUND', `Skill file not found on GitHub (${response.status})`);
    }

    // 从 SKILL.md 获取元数据（前置内容）
    const skillContent = await response.text();
    const frontmatterMatch = skillContent.match(/^---\n([\s\S]*?)\n---/);
    let skillMeta = { name: id, description: '', version: '1.0.0' };

    if (frontmatterMatch) {
      const frontmatter = frontmatterMatch[1];
      const nameMatch = frontmatter.match(/name:\s*(.+)/);
      const descMatch = frontmatter.match(/description:\s*(.+)/);
      if (nameMatch) skillMeta.name = nameMatch[1].trim();
      if (descMatch) skillMeta.description = descMatch[1].trim();
    }

    // 创建 ZIP 包（pebble CLI 期望的 .pebble 格式）
    const archive = archiver('zip', { zlib: { level: 9 } });

    // 设置响应头
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename="${id}.pebble"`);

    // GitHub API Token（避免限流）
    const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
    const githubHeaders = GITHUB_TOKEN ? { Authorization: `token ${GITHUB_TOKEN}` } : {};

    // 递归下载整个 skill 目录
    let fileCount = 0;
    let totalSize = 0;

    async function addDirectoryToZip(apiPath, zipPrefix = '') {
      const contentsUrl = `https://api.github.com/repos/${ownerRepo}/contents/${apiPath}?ref=${branch}`;

      try {
        const apiResponse = await fetch(contentsUrl, { headers: githubHeaders });

        if (!apiResponse.ok) {
          fastify.log.warn({ url: contentsUrl, status: apiResponse.status }, 'GitHub API request failed');
          return;
        }

        const contents = await apiResponse.json();

        // 并发下载（限制并发数为 10）
        const downloadPromises = [];

        for (const item of contents) {
          // 忽略 node_modules, .git, .DS_Store 等
          if (item.name === 'node_modules' || (item.name.startsWith('.') && item.name !== '.')) {
            continue;
          }

          const itemZipPath = zipPrefix ? `${zipPrefix}/${item.name}` : item.name;

          if (item.type === 'file') {
            // 下载文件
            downloadPromises.push(
              fetch(item.download_url, { headers: githubHeaders })
                .then(res => res.arrayBuffer())
                .then(arrayBuffer => {
                  const buffer = Buffer.from(arrayBuffer);
                  archive.append(buffer, { name: itemZipPath });
                  fileCount++;
                  totalSize += buffer.length;
                  fastify.log.debug({ file: itemZipPath, size: buffer.length }, 'Added file to zip');
                })
                .catch(err => {
                  fastify.log.warn({ file: itemZipPath, error: err.message }, 'Failed to download file');
                })
            );

            // 限制并发数
            if (downloadPromises.length >= 10) {
              await Promise.all(downloadPromises);
              downloadPromises.length = 0;
            }
          } else if (item.type === 'dir') {
            // 递归处理子目录（等待完成再继续）
            await addDirectoryToZip(item.path, itemZipPath);
          }
        }

        // 等待剩余的下载完成
        if (downloadPromises.length > 0) {
          await Promise.all(downloadPromises);
        }
      } catch (error) {
        fastify.log.error({ apiPath, error: error.message }, 'Failed to fetch directory contents');
      }
    }

    // 获取 skill 目录路径（SKILL.md 的父目录）
    const skillDirPath = filePath.replace(/\/[^\/]+$/, ''); // 移除最后的 /SKILL.md

    // 递归下载整个目录
    await addDirectoryToZip(skillDirPath);

    // 添加元数据文件
    const metadata = {
      manifest: {
        name: skillMeta.name,
        version: skillMeta.version,
        description: skillMeta.description,
        author: skillInfo.author_name || 'Unknown'
      },
      packed_at: new Date().toISOString(),
      file_count: fileCount,
      total_size: totalSize
    };
    archive.append(JSON.stringify(metadata, null, 2), { name: '__pebble_meta__.json' });

    fastify.log.info({
      package_id: id,
      files: fileCount,
      size: totalSize
    }, 'Package created successfully');

    // 结束压缩
    archive.finalize();

    // 返回 ZIP 流
    return reply.send(archive);

  } catch (error) {
    fastify.log.error({ err: error, package_id: id }, 'Failed to download package');
    reply.code(500);
    return errorResponse('DOWNLOAD_FAILED', 'Failed to download package', error.message);
  }
});

// 优雅关闭
const gracefulShutdown = async (signal) => {
  fastify.log.info(`Received ${signal}, shutting down gracefully...`);
  try {
    await fastify.close();
    fastify.log.info('Server closed');
    process.exit(0);
  } catch (err) {
    fastify.log.error(err, 'Error during shutdown');
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 启动服务器
const start = async () => {
  try {
    // 测试数据库连接
    const pool = getPool();
    const userCount = await query('SELECT COUNT(*) as count FROM users');
    console.log(`📊 Database: ${userCount[0].count} users`);

    const PORT = process.env.PORT || 3000;
    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    console.log('');
    console.log('🪨 Pebble Server is running!');
    console.log(`   Mode: ${NODE_ENV}`);
    console.log('================================');
    console.log('');
    console.log(`  Server:  http://localhost:${PORT}`);
    console.log(`  API:     http://localhost:${PORT}/api`);
    console.log(`  Health:  http://localhost:${PORT}/health`);
    console.log('');
    console.log('  Press Ctrl+C to stop');
    console.log('');
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
