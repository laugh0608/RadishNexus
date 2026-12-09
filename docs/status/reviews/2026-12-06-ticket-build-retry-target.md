# 构建关联回执丢失后核对目标并重试

2026-12-06，在本地 `dev` 基线 `f1eeac6` 上验证。工单详情把确认时的动作和 CI Run ID 保存在原操作的按钮文案中。成员翻到其他页仍能核对目标。构建关联历史与关联列表共用工单不可访问时的清理逻辑。[工单构建面板](../../../web/src/collaboration/TicketCIRuns.tsx) · [ADR-0056](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

合成 contributor 在 390 × 844 的无头 Chrome 中从工作台打开项目工单列表，进入一张关联了 27 次构建的工单。生产 Web 构建经回环 HTTPS 访问 Go 服务和临时 PostgreSQL。对解除和重新关联各拦截一次浏览器请求，将原请求发送至服务端，收到成功回执后中断返回浏览器的响应。

| 操作 | 实际结果 |
| --- | --- |
| 在第一页确认解除，丢失回执后翻到第二页，用键盘重试 | 服务端首次解除返回 200。第二页重试按钮完整显示“解除构建关联”和原构建 ID。翻页只读。重试使用相同的 DELETE 地址、请求体和操作标识，返回 200 和原关联 ID。 |
| 重新选择并关联同一次运行，丢失回执后翻页，再显式重试 | 新关联返回 201，取得新的关联 ID。重试按钮显示“关联构建”和同一构建 ID。相同的 POST 地址与请求体重试返回 200，回执指向刚建立的关系。两次重试成功后对应按钮均消失。最新历史依次显示新关联和旧关联的解除，各一条。 |
| 让另一笔解除在到达服务端前中断，随后停用成员的工作区资格并打开“构建关联历史” | 历史 GET 返回 404，页面清除工单详情、目标构建 ID 和重试按钮。权限变化后没有再发出写请求。 |

## 回归

- 定向组件测试 6 项通过。修复前分别复现了重试按钮缺少运行 ID，以及历史读取被拒后没有通知工单页的问题。[工单构建测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-web.sh` 最终通过 50 个文件、402 项测试，以及格式、Lint、类型、生产构建和依赖检查。首轮类型检查发现测试用了不支持的查询选项，移除后全量复跑通过。Vite 仍提示主 JS chunk 超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行临时 Go overlay 的 `TestTicketBuildRetryTargetBrowser` 和既有的 `TestTicketCIRunHTTPSAndPortableScope`、`TestTicketCIRunConcurrentAndAtomic`，三项通过。[关联回执、并发与原子性测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
