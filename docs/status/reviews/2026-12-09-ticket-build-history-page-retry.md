# 工单构建关联历史的原页重试

2026-12-09，在 `dev` 基线 `d59d2d6` 上验证本批改动。“构建关联历史”可按原游标重试失败页，后续页也可主动返回首页。历史记录保留 CI Run ID、关系状态和关联 ID，可跨页核对同一关系的建立与解除。 [构建历史列表](../../../web/src/collaboration/TicketCIRuns.tsx) · [Ticket 与 CI Run 关系合同](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 contributor 从正式工单地址打开详情。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具通过现有命令建立 27 条活跃构建关联，再解除最早的一条并重新关联同一构建。最终保留 27 条活跃关系和 29 条历史记录。

| 情形 | 实际结果 |
| --- | --- |
| 构建关联历史第二页临时读取失败 | “重试本页构建关联历史”使用失败时的同一 URL，主动返回首页时省略游标。关联构建主列表、涉及组件和 Activity 都保持第二页，期间没有重新请求。 |
| 同一次运行解除后重新关联 | 第一页的解除记录和恢复后的第二页建立记录指向同一 CI Run 与原关联 ID。第一页重新建立的记录指向同一构建与新的关联 ID。 |
| Project 角色降为 viewer，随后停用工作区资格 | viewer 可重试第二页并继续查看原关联。停用工作区资格后，同一游标的重试返回 404，工单详情和四个列表都清除。 |

503 由浏览器注入。历史记录、viewer 读取和撤权响应经正式服务验证。历史验收过程中发往工单的请求均为 GET。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，两个定向场景复现历史只提供重新读取首页。修改后，工单详情、工单构建及组件关联的 53 项定向 Web 测试通过，覆盖历史重试后核对原关联、主列表保留位置、历史首屏失权后清理待重试操作。 [构建页面测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestTicketCIRunHTTPSAndPortableScope`、`TestTicketCIRunConcurrentAndAtomic` 和 `TestTicketTimelineHTTPS`。 [构建关联集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go) · [工单活动集成测试](../../../server/internal/goldenpath/postgres/ticket_timeline_integration_test.go)
- `./scripts/check-web.sh` 最终通过 50 个文件、423 项测试，以及格式、Lint、类型、生产构建和依赖检查。前两轮各有一个既有用例等待超时，分别涉及工作区重新认证、工单状态冲突。两个文件定向复验的 37 项测试与随后全量复跑均通过。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
