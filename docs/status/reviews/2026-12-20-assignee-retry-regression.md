# 指派回执交错重试回归

2026-12-20，沿 `docs/status/current.md` 的双角色交接顺位，补齐指派回执丢失后另一名成员改派或清空负责人的回归。提交 `e49d796` 覆盖 PostgreSQL 真实命令与投影，提交 `c1add1b` 覆盖 Web 指派操作状态。两处均为测试与测试夹具修正，没有生产服务、迁移、公共协议或依赖变更。

## PostgreSQL 交错场景

两名仍有 Project 写权的合成成员在同一张新工单上执行两轮场景。

1. A 指派给 B，首次命令提交后视为回执丢失。
2. B 在 A 重试前改派给自己，或清空负责人。
3. A 重试完全相同的 `client_operation_id`、请求体和基线版本。

两轮均确认原回执只返回第一次负责人事实。改派场景保留 B 为当前负责人，清空场景保留未分配。当前负责人版本为 3，状态版本仍为 1。每轮仅有两次负责人变更、两条 receipt、两条 domain event、两条 outbox 记录和两条 Activity，Project 列表与「我的工单」读回没有漂移。

目标测试最初还暴露出一个独立的测试时序问题。成员重新激活后，fixture 用宿主机 `time.Now()` 创建 Session，而成员生命周期触发器用 PostgreSQL `clock_timestamp()` 推进 `session_valid_after`。宿主机与数据库的毫秒偏差会把新 Session 判成过期并返回 403 `workspace_authentication_required`。测试现改为读取同一 PostgreSQL 时钟后创建 Session，未改变生产认证语义。

## Web 交错场景

`TicketAssignmentActions` 回归先让 A 得到未知结果，再让页面重读 B 已改派后的当前负责人。A 点击「重试原负责人操作」时，断言发送的输入仍完全等于首次请求，界面继续显示 B 的当前负责人，并等待父级按当前结果刷新。该测试不把历史回执中的负责人版本当成当前状态。

## 实际验证

- `TestProjectTicketDiscoveryPermissionsPaginationAndScale` 通过。
- `./scripts/check-server-postgres.sh` 通过。`server/internal/goldenpath/postgres` 用时约 262 秒，认证 PostgreSQL 包约 97 秒。
- `./scripts/check-server.sh` 通过。
- `./scripts/check-web.sh` 通过，52 个文件、498 项测试、生产构建和 152 个锁定依赖检查通过。
- `./scripts/check-repo.sh` 通过，878 个文件。
- `git diff --check` 通过。

## 边界与接续

本批没有启动浏览器服务，也没有做真人或原生浏览器验收。浏览器中的双角色交错操作仍需在后续人工复核窗口按当前正式入口执行。完整 Golden Path、真实团队持续使用、生产容量和真实交付链不因本批自动化证据而改变状态。
