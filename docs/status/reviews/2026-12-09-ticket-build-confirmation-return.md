# 工单构建关联确认返回原页

2026-12-09，在 `dev` 基线 `77598de` 上验证本批改动。从“确认关联构建”返回，重新读取已选组件的候选构建原页和工单当前关联页。读取恢复后，成员可以改选运行并再次确认。写权收回时关闭编辑、保留可读列表。原组件不可读时重新读取组件目录。 [工单构建选择器](../../../web/src/collaboration/TicketCIRuns.tsx) · [Ticket 与 CI Run 关系合同](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 contributor 打开正式工单详情。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具通过既有命令准备两张工单、同一组件的 30 条终态构建和 27 条活跃关联。

| 情形 | 实际结果 |
| --- | --- |
| 主列表和候选均在第二页，从确认页返回 | 工单关联页与候选构建页都使用原游标重新读取。候选请求暂时失败后可用相同 URL 重试，原组件目录没有重新请求。确认页和旧选择在读取期间不可操作。 |
| 恢复后改选另一运行 | 返回、重试和改选均未发送写入。再次点击“确认关联构建”后，唯一的 POST 返回 201，关系指向改选的 CI Run。 |
| 在确认页收回 Project 写权 | 返回时重新读取工单，保留可读的关联构建，清除选择器和确认。 |
| 从确认页经项目工单列表打开另一张工单 | 新页面只显示其自身的关联状态。旧确认和候选未带入。 |
| 在另一工单的确认页停用成员工作区资格 | 返回时实际读取返回 404，清除工单详情和编辑入口。 |

503 由浏览器注入。关联写入和权限变化由正式服务返回。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，三个定向场景复现返回丢失组件、候选页和权限复核。修改后，70 项定向 Web 测试通过，覆盖候选原页失败与重试、按原主列表游标复核写权、原组件失权后重新读取目录，以及工单切换中取消读取并丢弃晚到响应。 [构建页面测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestFoundationConfigurationFromBootstrap`、`TestTicketCIRunHTTPSAndPortableScope` 和 `TestTicketCIRunConcurrentAndAtomic`，覆盖组件目录、工单构建权限及并发写入。 [构建关系集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件、429 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
