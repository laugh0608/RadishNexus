# 指派回执交错重试回归

2026-12-20，沿 `docs/status/current.md` 的双角色交接顺位，补齐指派回执丢失后另一名成员改派或清空负责人的回归。提交 `e49d796` 覆盖 PostgreSQL 真实命令与投影，提交 `c1add1b` 覆盖 Web 指派操作状态。随后提交 `53607b7` 将其余 6 处 PostgreSQL HTTP 集成夹具的 Session 时间统一到数据库时钟，并以 `f0a8aa2` 修复 Repository 详情在 401 重验证时残留旧字段的问题。`b77770e` 再收口成员管理、管理权交接和项目配置详情的 401 旧状态残留。以上均为测试、测试夹具或 Web 状态清理，没有迁移、公共协议或依赖变更。

## PostgreSQL 交错场景

两名仍有 Project 写权的合成成员在同一张新工单上执行两轮场景。

1. A 指派给 B，首次命令提交后视为回执丢失。
2. B 在 A 重试前改派给自己，或清空负责人。
3. A 重试完全相同的 `client_operation_id`、请求体和基线版本。

两轮均确认原回执只返回第一次负责人事实。改派场景保留 B 为当前负责人，清空场景保留未分配。当前负责人版本为 3，状态版本仍为 1。每轮仅有两次负责人变更、两条 receipt、两条 domain event、两条 outbox 记录和两条 Activity，Project 列表与「我的工单」读回没有漂移。

目标测试最初还暴露出一个独立的测试时序问题。成员重新激活后，fixture 用宿主机 `time.Now()` 创建 Session，而成员生命周期触发器用 PostgreSQL `clock_timestamp()` 推进 `session_valid_after`。宿主机与数据库的毫秒偏差会把新 Session 判成过期并返回 403 `workspace_authentication_required`。测试现改为读取同一 PostgreSQL 时钟后创建 Session，未改变生产认证语义。

## Web 交错场景

`TicketAssignmentActions` 回归先让 A 得到未知结果，再让页面重读 B 已改派后的当前负责人。A 点击「重试原负责人操作」时，断言发送的输入仍完全等于首次请求，界面继续显示 B 的当前负责人，并等待父级按当前结果刷新。该测试不把历史回执中的负责人版本当成当前状态。

## 两个浏览器上下文复核

在一次性 PostgreSQL、正式 Go HTTPS handler 和当前 Web production build 上，使用一个 Playwright Chrome 进程中的两个完全隔离 `BrowserContext`。A、B 分别登录为 Workspace owner 与普通成员，各自使用独立 Cookie 和页面状态。没有修改系统证书信任，也没有使用 API 或手工 SQL 代替页面动作。

| 场景 | 实测结果 |
| --- | --- |
| 重新打开 fixture 工单 | A 通过正式「重新打开」动作把已取消工单恢复为待开始。 |
| A 的首次指派 | A 通过「由我负责」提交。浏览器收到服务端已提交但格式损坏的响应，页面保留「重试原负责人操作」和原请求状态。 |
| B 在 A 重试前改派 | B 从候选第二页加载自身身份，正式改派并读回自己为当前负责人。 |
| A 精确重试 | A 点击原操作重试。页面显示「负责人操作已确认」，当前负责人仍是 B，没有回退到历史回执中的 A。 |
| B 清空负责人 | B 正式清空并读回「未分配」。 |

上述流程写入完成标记后，`TestTicketAssignmentHTTPSBrowser` 通过，Go fixture 继续核对负责人变更事件数量并清理临时服务、浏览器和数据库。前序浏览器探测曾产生若干本地 TLS unknown-certificate 日志以及登录前预期的 401 Session 探测，最终两个 context 均通过 `ignoreHTTPSErrors` 访问回环 HTTPS，未改变系统信任。

## Session 夹具时钟审计

目标测试修复后，审计了其余 PostgreSQL HTTP 集成夹具中直接调用宿主机 `time.Now()` 创建 Session 的位置。发现 6 处夹具仍可能在后续成员生命周期场景中受到宿主机与数据库的毫秒偏差影响，新增共享 `postgresClockNow` 测试 helper，并将 discovery、Component、staging、我的工单、消息和 Deployment 夹具改为读取 PostgreSQL `clock_timestamp()`。这只收紧测试时序，不改变生产认证、Session 失效或成员权限语义。

## Web 失权清理回归

Repository 详情在刷新时先隐藏旧内容，但 401 Session 失效返回后仍把旧对象保留在组件状态和 DOM 中，直到外层会话清理完成。`f0a8aa2` 在调用会话失效回调前把详情状态置空，并增加回归检查名称与外部仓库地址均已移除。该修复只改变前端内存清理，不改变会话失效合同或路由行为。

随后审计同一类 401 分支，发现成员管理的预览失败、管理权交接的写入失败，以及项目配置详情的重读失败都可能在回调返回前继续显示上一轮受保护内容。`b77770e` 在回调前清除成员列表、候选、操作结果、管理权交接选择和配置对象，并为三条路径增加回归检查。未修改身份失效合同，也未改变成功、403 或 404 分支。

继续检查 Ticket 负责人和 staging 登记的写入路径，发现 401 返回时仍会保留当前负责人、候选成员、目标环境和冻结的原请求。`f4b5ac0` 在会话失效回调前清空这些受保护状态，并增加负责人操作与 staging 登记回归。文档编辑页面已有冲突、读回延迟、回执重试和撤权清理覆盖，本轮未发现需要改变其合同的缺口。没有引入新的服务端协议或数据迁移。

## 实际验证

- `TestProjectTicketDiscoveryPermissionsPaginationAndScale` 通过。
- `./scripts/check-server-postgres.sh` 通过。最新夹具审计后的 `server/internal/goldenpath/postgres` 用时 281.121 秒，认证 PostgreSQL 包用时 104.509 秒。
- `./scripts/check-server.sh` 通过。
- `./scripts/check-web.sh` 通过，52 个文件、504 项测试、生产构建和 152 个锁定依赖检查通过。
- `./scripts/check-repo.sh` 通过，880 个文件。
- `git diff --check` 通过。
- `TestTicketAssignmentHTTPSBrowser` 通过，耗时约 1818 秒。fixture 完成标记包含 6 项双角色检查，最终负责人事件数量校验通过。

## 边界与接续

本批已完成两个隔离浏览器上下文的自动化双角色复核，但不等同于真人持续使用或独立操作者观察。完整 Golden Path、真实团队持续使用、生产容量和真实交付链不因本批证据而改变状态。
