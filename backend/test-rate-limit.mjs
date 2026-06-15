#!/usr/bin/env node
/**
 * Rate Limit 测试脚本
 * 验证限流功能是否正常工作
 */

const API_URL = 'http://localhost:3000/api/skills?limit=1';
const MAX_REQUESTS = 120; // 超过限制的请求数
const DELAY_MS = 100; // 每个请求之间的延迟

async function testRateLimit() {
  console.log('🧪 Rate Limit 测试\n');
  console.log(`目标: ${API_URL}`);
  console.log(`限制: 100 请求/分钟`);
  console.log(`测试: 发送 ${MAX_REQUESTS} 个请求\n`);

  let successCount = 0;
  let rateLimitCount = 0;
  let errorCount = 0;

  const headers = {};
  let rateLimitHeaders = null;

  for (let i = 1; i <= MAX_REQUESTS; i++) {
    try {
      const response = await fetch(API_URL, { headers });

      // 提取 rate limit headers
      if (response.headers.has('x-ratelimit-limit')) {
        rateLimitHeaders = {
          limit: response.headers.get('x-ratelimit-limit'),
          remaining: response.headers.get('x-ratelimit-remaining'),
          reset: response.headers.get('x-ratelimit-reset'),
        };
      }

      if (response.status === 429) {
        // 被限流
        rateLimitCount++;
        const data = await response.json();

        if (rateLimitCount === 1) {
          console.log(`\n❌ 第 ${i} 个请求被限流`);
          console.log(`   消息: ${data.error.message}`);
          console.log(`   剩余: ${rateLimitHeaders?.remaining || 'N/A'}`);
          console.log('\n✅ Rate Limit 功能正常！');
          console.log(`   前 ${i - 1} 个请求成功`);
          console.log(`   第 ${i} 个请求被拦截`);
          break;
        }
      } else if (response.ok) {
        successCount++;

        // 每 20 个请求输出一次进度
        if (i % 20 === 0) {
          console.log(`✓ ${i} 个请求完成 (剩余: ${rateLimitHeaders?.remaining || 'N/A'})`);
        }
      } else {
        errorCount++;
        console.log(`✗ 请求 ${i} 失败: ${response.status}`);
      }

      // 添加延迟，避免瞬间发送
      await new Promise(resolve => setTimeout(resolve, DELAY_MS));

    } catch (error) {
      errorCount++;
      console.error(`✗ 请求 ${i} 异常:`, error.message);
    }
  }

  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('测试结果汇总');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`✅ 成功请求: ${successCount}`);
  console.log(`❌ 限流拦截: ${rateLimitCount}`);
  console.log(`✗  错误请求: ${errorCount}`);

  if (rateLimitCount > 0) {
    console.log('\n🎉 Rate Limit 配置成功！');
  } else {
    console.log('\n⚠️  未检测到限流，请检查配置');
  }
}

// 运行测试
testRateLimit().catch(console.error);
