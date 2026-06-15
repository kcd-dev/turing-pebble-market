# AGENTS.md — Turing Pebble Market

## 仓库定位

本仓库是 Pebble Market Web 站点的维护仓库，对应线上 `https://pebble.tap365.org`。

- 本机维护路径：`/Users/houzi/code/23-opensource/turing-pebble-market`
- 线上运行信息：已脱敏，仅保留必要结构说明
- Redis：`pebble-redis`，监听本机回环地址

## 职责分离

- `turing-pebble-market`：Web 市场站点，维护后端 API、前端产物/源码、部署示例与文档。
- `pebble-cli`：Rust CLI 工具，不要把 Web 站点代码塞回 CLI 仓库。
- 线上运行态：不是本机开发仓库。

## 安全规则

- 禁止 `rm -rf`；需要清理时移动到 `.trash/`。
- 禁止提交真实 `.env`、DB password、token、cookie。
- 本仓库只保留 `backend/.env.example`。
- 部署配置属于高风险配置；公开仓库只保留脱敏示例。

## 验收标准

存活检查不等于完成。每次变更后至少验证：

```bash
curl -sS -D- https://pebble.tap365.org/api -o /tmp/pebble-api.json
curl -sS -D- https://pebble.tap365.org/api/skills -o /tmp/pebble-skills.json
```

汇报时给出 HTTP 状态码与关键字段，不打印密钥。
