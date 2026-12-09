# 在构建详情重试当前页的关联工单与 staging 部署

2026-12-06，在本地 `dev` 基线 `38bc13a` 上验证。“关联工单”和“已记录的 staging 部署”各自保留游标。暂时读取失败时，成员可以重试该页，或在后续页选择“返回本层首页”。[构建详情](../../../web/src/nexus-view/CIRunPage.tsx) · [追溯面板](../../../web/src/nexus-view/CIRunTracePanels.tsx) · [ADR-0056](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

合成成员在 390 × 844 的无头 Chrome 中从工作台进入项目频道，经回复打开原讨论，再从“执行与交付”打开具体构建。生产 Web 构建通过回环 HTTPS 访问 Go 服务和临时 PostgreSQL。该构建关联两个受限项目的 27 张工单，并有 26 条合成 staging 部署记录。每页 25 条。

| 操作 | 实际结果 |
| --- | --- |
| 工单停在第二页，使部署第二页暂时读取失败，用键盘选择“重试本页部署” | 按原 URL 读回第 26 条部署。工单第二页的两条链接仍可见，分别属于两个项目，期间没有发起工单请求。 |
| 使工单第二页暂时读取失败，撤回该成员在其中一个项目的读权，再选择“重试本页关联工单” | 相同游标收到 200，第二页从两个项目各一张变为仅保留可读项目的一张。逐页复查只包含该成员仍可读的工单。部署保持在第二页，期间没有重新请求部署。 |
| 使部署第二页暂时读取失败，停用成员的工作区资格，再重试 | 原 URL 收到 404。构建摘要、工单和部署链接、登记 staging 部署的按钮均从页面清除。 |

503 由浏览器对指定的单次翻页请求注入。重试响应和撤权结果来自服务端，成员在构建页面发出的 API 请求均为 GET。

## 回归

- `./scripts/check-web.sh` 通过 50 个文件、400 项测试，以及格式、Lint、类型、生产构建和依赖检查。组件测试分别覆盖工单返回 403、部署返回 404 后的整页清除。Vite 仍提示主 JS chunk 超过 500 kB。[构建详情测试](../../../web/src/nexus-view/CIRunPage.test.tsx)
- `./scripts/check-server-postgres.sh` 使用临时 Go overlay 运行浏览器用例 `TestCIRunReverseTracePageRetryBrowser`，并运行既有用例 `TestTicketCIRunHTTPSAndPortableScope`。两项通过。[工单与构建集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
