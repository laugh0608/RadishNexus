# 工单关联构建主列表的原页重试

2026-12-09，在 `dev` 基线 `a068323` 上验证本批改动。工单详情的“关联构建”主列表可按原游标重试失败页，后续页也可主动返回首页。读取期间取消未提交的关联或解除确认。已提交但结果未知的解除，在列表复核当前 Project 写权后可按原关联 ID 和操作 ID 显式重试。 [工单构建列表](../../../web/src/collaboration/TicketCIRuns.tsx) · [Ticket 与 CI Run 关系合同](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 contributor 从正式工单地址打开详情。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具通过服务命令从消息建单，建立 27 条组件关联与 27 条构建关联。

| 情形 | 实际结果 |
| --- | --- |
| 关联构建第二页临时读取失败 | “重试本页关联构建”使用失败时的同一 URL，“返回本层首页”省略游标。涉及组件和 Activity 保持第二页，期间没有重新请求。翻页取消了未提交的解除确认。 |
| 首次解除已成功但浏览器未收到响应，随后构建读取失败 | 列表恢复写权前不提供原操作重试。读回后，显式重试使用相同的 DELETE URL、请求体和操作 ID。服务端返回原关联 ID，构建关联历史显示原 CI Run ID 和同一关联 ID 的解除记录。 |
| Project 角色降为 viewer，随后停用工作区资格 | viewer 仍可浏览关联构建并翻页，关联和解除入口消失。停用工作区资格后，重试原第二页 URL 得到 404，工单详情、关联构建、涉及组件和 Activity 均清除。 |

503 和首次解除响应丢失由浏览器注入。实际写入、原回执、构建历史和失权经正式服务验证。浏览器业务写入为一次确认解除和对同一 DELETE 的一次显式重试。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，三个定向场景复现主列表缺少原页重试和独立的返回首页入口。修改后，工单详情、工单构建及组件关联的 53 项定向 Web 测试通过，覆盖取消未提交的解除、失败页恢复后重试原解除、失去写权后丢弃待重试操作、重新获权后要求新操作，以及主列表失权。 [构建列表测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestTicketCIRunHTTPSAndPortableScope`、`TestTicketCIRunConcurrentAndAtomic` 和 `TestTicketTimelineHTTPS`。 [构建关系集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go) · [工单活动集成测试](../../../server/internal/goldenpath/postgres/ticket_timeline_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件、423 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
