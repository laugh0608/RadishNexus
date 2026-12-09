# 从构建详情区分同名工单并打开所属项目

2026-12-06，在本地 `dev` 基线 `ce7835b` 上验证。构建详情使用反向查询已返回的 Project 引用，在每张可读工单旁展示完整项目 ID，并链接到所属项目的工单列表。工单标题仍指向对应 Ticket，其链接的无障碍名称包含项目 ID。[追溯面板](../../../web/src/nexus-view/CIRunTracePanels.tsx) · [项目工单页](../../../web/src/workspace/ProjectTicketsPage.tsx) · [ADR-0056](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

在两个受限项目中各创建一张「核对构建结果」工单，使用业务命令将两张工单关联到同一次 CI Run。合成成员对第一个项目有 contributor 角色，对第二个项目有 viewer 角色。在 390 × 844 的无头 Chrome 中，该成员从工作台进入项目频道，经回复打开讨论，再从“执行与交付”进入构建详情。生产 Web 构建通过回环 HTTPS 访问 Go 服务和临时 PostgreSQL。

| 操作 | 实际结果 |
| --- | --- |
| 核对两个同名标题及同一行的项目链接 | 两个标题链接的无障碍名称带有各自的项目 ID，地址分别指向对应工单。项目链接显示各自的完整项目 ID，两行内容均在窄屏宽度内。 |
| 分别用 Enter 打开项目链接，再通过浏览器后退返回构建页 | 两个目标页分别显示正确的项目名称，每页均只有一张该标题的工单，其详情地址与构建页的对应行一致。 |
| 撤回第二个项目的 viewer 角色，选择“读取最新构建” | 工单反向查询返回 200。列表只保留第一个项目的工单和项目链接。构建页展示这两个项目的链接期间没有单独请求它们的项目详情。 |
| 直接访问撤权前保存的第二个项目工单地址 | 服务端返回 404，项目工单页显示不可访问提示，旧项目名称及工单标题均已清除。 |

导航和重读期间，浏览器发出的 API 请求均为 GET。

## 回归

- 在现有组件回归中使用同名工单，逐行核对工单与项目链接，并检查第二页重试后的完整链接集合和部署阅读位置。[构建详情测试](../../../web/src/nexus-view/CIRunPage.test.tsx)
- `./scripts/check-web.sh` 通过 50 个文件、400 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS chunk 超过 500 kB。
- `./scripts/check-server-postgres.sh` 定向运行临时 Go overlay 的 `TestCIRunProjectTicketNavigationBrowser` 和既有的 `TestTicketCIRunHTTPSAndPortableScope`，两项通过。[工单与构建集成测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
