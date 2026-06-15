# Turing Pebble Market

Turing Pebble Market 是一个 Pebble 市场站点维护仓库，用于承载 Web 市场站点的后端 API、前端构建产物、部署示例与维护文档。

## 职责边界

- `turing-pebble-market`：Web 市场站点维护仓库（后端 API + 前端页面产物 + 部署示例 + 文档）。
- `pebble-cli`：Rust CLI 工具，不承载 Web 站点运行态。
- 线上运行态目录：仅保留通用部署说明，不直接当作本机源码仓库编辑。

## 项目概览

| 项 | 当前值 |
|---|---|
| 域名 | `https://pebble.tap365.org` |
| PM2 app | `pebble-backend` |
| 后端端口 | `8007` |
| Redis | `pebble-redis` / 本机回环地址 |
| 前端 | 当前仓库保留线上构建产物 |
| 后端 | 当前仓库保留可维护后端代码 |

## 仓库结构

```text
backend/       # 后端代码，排除 node_modules 与真实 .env
frontend/dist/ # 前端构建产物；若后续找到源码，应补充 frontend 源码目录
deploy/        # 部署示例与配置快照（已做脱敏处理）
docs/          # 维护文档
scripts/       # 辅助脚本
```

> 注意：`frontend/dist/` 是构建产物，不等于前端源码。

## 本地开发入口

```bash
cd backend
cp .env.example .env
# 修改 .env 中 DB_PASSWORD 等真实值后再运行
npm install
npm run dev
```

## 验收口径

不要只看 `/health`、端口或进程。至少验证业务 API：

```bash
curl -sS https://pebble.tap365.org/api
curl -sS https://pebble.tap365.org/api/skills | head
```

## 敏感信息规则

- 不提交真实 `.env`、数据库密码、token、cookie。
- 仓库只保留 `.env.example`。
- 部署示例与运行态路径已脱敏处理。
