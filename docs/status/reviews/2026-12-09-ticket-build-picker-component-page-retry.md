# 工单构建选择器的候选组件原页重试

2026-12-09，在 `dev` 基线 `d13c8f8` 上验证本批改动。工单详情“选择构建”中的候选组件目录可按原游标重试失败页，后续页也可主动返回首页。恢复目录后，成员仍需选择组件、选择具体 CI Run，再确认写入。目录确认工作区已不可访问时，沿工单的失权路径清除详情与表单。 [工单构建选择器](../../../web/src/collaboration/TicketCIRuns.tsx) · [Ticket 与 CI Run 关系合同](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 contributor 打开正式工单详情。正式 Web 构建经回环 HTTPS 访问 Go 服务和临时 PostgreSQL。夹具通过现有命令准备 27 个合成组件，每个组件有两次终态运行，其中一次已关联该工单。

| 情形 | 实际结果 |
| --- | --- |
| 候选组件第二页临时读取失败 | “重试本页候选组件”使用失败时的同一 URL，“返回本层首页”省略游标。关联构建、涉及组件和 Activity 均保持第二页，三者没有重新请求。 |
| 恢复后选择第二页的组件和未关联构建 | 翻页、重试、选择组件及选择具体运行只发起读取。显式确认后发送一次 POST，载荷指向所选 CI Run，服务端返回 201 并建立该关系。 |
| 候选目录临时失效期间，Project 角色降为 viewer | 目录仍可读取。已打开的选择器显式确认时，服务端返回 403，未建立关系。工作台重新读取当前工单后关闭关联编辑，保留可读内容。 |
| 候选组件第二页读取失败后停用工作区资格 | 重试原 URL 得到 404，页面清除工单详情、选择器、关联构建、涉及组件及 Activity。 |

503 由浏览器注入。创建、拒绝和工作区失权响应来自正式服务。浏览器进行了两次显式确认，首次建立关联，第二次在撤回写权后被拒绝。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，两个定向场景复现候选组件目录缺少原页重试。修改后，工单详情、构建和组件关联共 55 项定向 Web 测试通过，覆盖原游标与返回首页、确认前无写入、候选读取失权后的通知。 [构建选择器测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestFoundationConfigurationFromBootstrap`、`TestTicketCIRunHTTPSAndPortableScope` 和 `TestTicketCIRunConcurrentAndAtomic`，覆盖组件配置目录、工单构建关系的权限及并发。 [构建关系集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件、425 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
