# 工单关联组件的原页重试

2026-12-09，在 `dev` 基线 `7adc5f0` 上验证本批改动。工单详情的“涉及组件”可重试失败页或返回首页，恢复只读取关联组件。新的解除确认要求当前页仍有同一条可解除的关联。结果未知的关联与解除在读回当前 Project 写权后可按原请求重试。 [工单组件列表](../../../web/src/collaboration/TicketComponents.tsx) · [Ticket 与 Component 关系合同](../../adr/0034-ticket-component-relations.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 contributor 从正式工单地址打开详情。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具通过服务命令从消息建单，建立 27 条组件关联与 27 条构建关联，并保留一个未关联的候选组件。

| 情形 | 实际结果 |
| --- | --- |
| 关联组件第二页临时读取失败 | “重试本页关联组件”使用失败时的同一 URL，“返回本层首页”省略游标。关联构建和 Activity 保持第二页且没有重新请求。 |
| 首次解除的响应丢失，随后列表读取失败 | 首次确认的解除已将关系写为 removed。列表读回前没有解除表单。读回后显式重试发出同一 URL、请求体和操作 ID，返回原关联 ID 的 200 回执。 |
| 首次关联的响应丢失，随后列表读取失败 | 选择候选并确认后，服务端新建关系并返回 201，浏览器没有收到响应。列表读回后显式重试发出同一 POST，返回原关联 ID 的 200 回执。 |
| Project 角色降为 viewer，随后在第二页读取失败时停用工作区资格 | viewer 仍可读组件关系，关联与解除表单消失。停用工作区资格后，重试原第二页 URL 得到 404，工单详情、涉及组件、关联构建和 Activity 均清除。 |

503 和响应丢失由浏览器注入。实际写入、原回执和失权经正式服务验证。浏览器业务写入是一次关联、一次解除及各一次显式重试。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，四个定向场景复现了原页重试缺失、原解除的权限读取与翻页读取重复，以及重新关联后的陈旧解除确认。修改后，工单和组件页面、工单关联构建的 52 项定向 Web 测试通过。 [工单详情测试](../../../web/src/collaboration/CollaborationPage.test.tsx) · [关联组件测试](../../../web/src/collaboration/TicketComponents.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestTicketComponentHTTPHistoryAndCurrentPermissions`、`TestTicketComponentFilteredPaginationAndConcurrentWriters` 和 `TestTicketCIRunHTTPSAndPortableScope`，覆盖工单组件关联及其读写权限、过滤分页与并发、关联构建 HTTP 和作用域。 [工单组件关系测试](../../../server/internal/goldenpath/postgres/ticket_component_integration_test.go) · [工单构建关系测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件、422 项测试，以及格式、Lint、类型、生产构建和依赖检查。组件侧解除权限核对按每次读取结果区分，修正 Lint 检出的 effect 内同步状态更新后通过全量检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
