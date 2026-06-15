# Pebble MySQL Schema 导出状态

测试日期：2026-05-24  
文档版本：v0.1

本轮已确认线上 Pebble DB 存在且业务 API 可用；schema 脱敏导出暂未完成。

阻断点：使用 `运行态 .env` 中应用用户执行 `mysqldump --no-data` 时返回 MySQL 1045 权限错误。该失败输出已归档到 `.trash/failed-schema-export_*`，未写入密钥。

后续建议：用具备 schema 只读权限的 MySQL 账号，或在服务器侧临时授予最小 `SELECT/SHOW VIEW/TRIGGER` 等导出所需权限后重试。
