# 从组件发现构建并返回组件

2026-11-29，验证基线为 `dev` 的 `c02363f` 加本轮工作区修改。组件详情与 Ticket 的构建选择器共用 `GET /components/{component_id}/ci-runs`。普通成员可以直接从组件目录找到运行。列表沿用按运行 ID 升序的游标，展示运行终态和完成时间。工单与具体运行的关系仍须在工单详情显式确认。[组件读权](../../adr/0007-component-scoped-ci-run-read.md) · [列表合同](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

回环 HTTPS、临时 PostgreSQL 和无界面 Chromium。以合成普通成员登录，在工作区的“组件、环境与代码库”中按名称打开组件。26 次合成终态运行来自现有浏览器夹具的业务服务。

| 操作 | 观察结果 |
| --- | --- |
| 从组件打开列表并前后翻页 | 首页 25 条、末页 1 条，按运行 ID 升序，两页无重复。返回首页后条目和顺序一致。 |
| 打开一次 CI Run，点击其组件名返回 | 两端均为同一 Workspace 的正式详情地址。从运行页用中键在新标签页打开组件、刷新、浏览器后退和前进均能重新定位。该浏览路径只发出工作区读取请求。 |
| 在同一成员可进入的另一 Workspace 使用原组件 ID | 页面显示组件不可读取，原组件的运行链接未出现。 |
| 浏览首页后暂停成员的 Workspace 资格 | 下一页请求返回 404，页面移除组件名称和构建链接。另开标签页访问原组件和 CI Run 地址均被工作区准入拦截。 |

浏览器中的成员状态变更只作用于临时数据库。真实 Jenkins 终态采集、外部部署与真人独立使用仍按[当前状态](../current.md#暂缓项与恢复条件)分别验收。

## 自动化验证

- `./scripts/check-web.sh` 通过。49 个文件共 336 项测试，覆盖只读列表与工单选择器的操作差异、翻页重读、构建回链、失权清空和恢复事件。生产构建和锁定依赖检查通过，Vite 仍提示主 JS chunk 超过 500 kB。[列表测试](../../../web/src/collaboration/TicketCIRuns.test.tsx) · [构建页测试](../../../web/src/nexus-view/CIRunPage.test.tsx)
- `GOFLAGS='-run=^TestTicketCIRunHTTPSAndPortableScope$ -v -count=1' ./scripts/check-server-postgres.sh` 通过，复验既有终态列表及工单关联的数据库与 HTTPS 合同。[集成用例](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
- 浏览器复验使用 `RADISHNEXUS_BROWSER_DEPLOYMENT_HISTORY=1` 启动仓库的认证 Web 夹具，以形成同一组件的两页构建数据。结束后清理临时服务及会话状态。[浏览器夹具](../../../server/internal/goldenpath/postgres/authenticated_web_browser_fixture_test.go)
