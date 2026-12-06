# 工单构建列表翻页取消待解除的选择

2026-12-06，在本地 `dev` 基线 `14dab4c` 上验证。修复前，成员在第一页点“解除关联”后翻页，上一页构建的确认框会在第二页载入后重新出现。现在列表开始重读时即清除选择。已提交但结果未知的操作保留原关联 ID 和操作标识，成员仍可显式重试。[工单构建面板](../../../web/src/collaboration/TicketCIRuns.tsx) · [ADR-0056](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

通过业务命令将一张工单关联到 27 次合成构建。合成 contributor 在 390 × 844 的无头 Chrome 中从工作台选择项目，经项目工单列表打开这张工单。生产 Web 构建通过回环 HTTPS 访问 Go 服务和临时 PostgreSQL。

| 操作 | 实际结果 |
| --- | --- |
| 在第一页选中一条关联，用键盘翻到第二页，再选中另一条并返回第一页 | 两页分别显示 25 和 2 次运行。每次翻页后确认框均已清除，返回后第一页数据与原来相同。浏览器在这段操作期间只发出 GET 请求。 |
| 在第一页重新选择原构建并确认解除 | 浏览器只发出一次 DELETE，使用所选工单及关联 ID。服务端返回 200，回执中的关联 ID 与选中项一致。 |
| 刷新工单，读完两页并打开构建关联历史 | 逐项比对，剩余 26 对运行 ID 和关联 ID 与操作前一致。最新历史显示“解除”，其运行和关联均与该次回执相符。 |

## 回归

- 新用例在修复前复现了第二页显示旧确认的问题。修复后定向测试 5 项通过，其中包括已提交的解除结果未知时，翻页只读，显式重试沿用原操作标识及精确关联。[工单构建测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-web.sh` 通过 50 个文件、401 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS chunk 超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行临时 Go overlay 的 `TestTicketBuildUnlinkPageChangeBrowser` 及既有的 `TestTicketCIRunHTTPSAndPortableScope`、`TestTicketCIRunConcurrentAndAtomic`，三项通过。[关联回执、并发与原子性测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
