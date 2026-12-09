# 从工作区和组件打开代码库

2026-11-29，基线为本地 `dev` 的 `2a8a54c` 加本轮工作区改动。此前从构建的 checkout 来源可以直达代码库，从工作区目录和组件进入则只展开临时面板。现在三个入口共用正式代码库地址。成员可从这里打开关联组件，或按已记录的 checkout revision 找到来源构建。[映射与关联](../../adr/0033-repository-mapping-and-component-relations.md) · [checkout 来源](../../adr/0037-ci-run-repository-checkout-provenance.md)

## Web 验收

Playwright 使用本地生产构建和无头 Chromium，浏览器请求由合成普通成员的 API 响应应答。只读过程未发出写请求，也未请求外部 Git 站点。

| 操作 | 实际观察 |
| --- | --- |
| 在工作区按仓库名，用 Enter 打开，再点关联组件、从组件返回 | 两次进入同一个代码库地址。组件和代码库名称都是原生链接；用中键另开标签页、刷新、后退和前进均回到预期对象。 |
| 将视口缩到 390 × 844 | 关联组件链接可滚动至可见区域。普通成员页面没有解除关联按钮。 |
| 查阅 25 条来源构建，翻页时让服务返回 404 | 页面移除仓库详情、关联组件与来源构建，显示不可读取。刷新原地址仍显示拒绝状态。 |

组件测试另行覆盖 owner 创建映射遇到未知结果后按原操作重试，成功后进入新仓库地址；解除关联重试仍携带原关系 ID；失去解除权限后表单消失。模拟页面缓存恢复和关联组件翻页拒绝时，仓库详情都按当前读权处理。[配置与导航用例](../../../web/src/workspace/RepositoryConfigurationPanel.test.tsx) · [来源构建用例](../../../web/src/workspace/RepositoryCIRuns.test.tsx)

## 执行记录

- `./scripts/check-web.sh` 通过，包含 49 个文件的 339 项测试、格式、Lint、类型、生产构建与锁定依赖检查。Vite 仍提示主 JS chunk 超过 500 kB。
- 在 `server/` 运行 `go test ./internal/platform/httptransport -run '^TestRepository(DiscoveryScopesAndProjectionSafety|CIRunsSessionCursorAndSafeProjection|RoutesStrictCommandsAndRetryProjection)$' -count=1 -v`，三项通过，涵盖仓库发现、来源构建游标、配置命令与返回字段。
- `GOFLAGS='-run=^TestCICheckoutTransactionsHistoryAndDiscovery$ -count=1 -v' ./scripts/check-server-postgres.sh` 通过，独立复验 PostgreSQL 中 checkout 来源的事务、历史与发现。[数据库用例](../../../server/internal/goldenpath/postgres/ci_checkout_integration_test.go)
- 浏览器导航与服务端分别验证。本轮未做浏览器直连真实后端的整链复验；真实 SCM 采集仍按[当前阶段](../current.md)另行安排。
