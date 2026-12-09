# 代码库关联组件的原页重试

2026-12-09，在 `dev` 基线 `52db3ed` 上验证本批改动。代码库详情的关联组件和来源构建分别维护游标。关联组件读失败后可重试本页或主动返回首页。未发送的解除确认要求当前列表仍有同一条可解除关联。已发送但结果未知的解除，在关联列表恢复后可按原关联 ID 和操作 ID 重试。 [代码库详情](../../../web/src/workspace/RepositoryConfigurationPanel.tsx) · [Repository 与 Component 关系合同](../../adr/0033-repository-mapping-and-component-relations.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 owner 从构建的 checkout 来源打开代码库详情。正式 Web 构建通过回环 HTTPS 访问正式 Go 服务和临时 PostgreSQL。夹具用已有命令及签名接收路径准备 27 条关联组件关系和 26 条合成来源构建。

| 情形 | 实际结果 |
| --- | --- |
| 关联组件第二页暂时读取失败，再重试或返回首页 | 原页重试使用失败时的 URL，返回首页省略游标。来源构建留在第二页，期间没有重新请求来源构建。 |
| 确认解除后服务端已成功，浏览器未收到回执；随后关联列表读取失败并恢复 | 重试前只有一次明确确认的解除。点击“重试原解除请求”后，DELETE 的 URL、关联 ID、操作 ID 和请求体与首次一致，服务端返回原关联 ID 的 200 回执。 |
| 关联组件第二页失败后停用成员的工作区资格，再重试 | 原 URL 返回 404，页面清除代码库详情、关联组件和来源构建。 |

503 与首次解除的响应丢失由浏览器注入。实际解除、原回执与撤权均通过正式服务验证。浏览器业务写入仅有首次确认的解除及用户显式重试这两次同一 DELETE。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 两项新增用例在修改前复现了原页重试缺失。定向测试共 11 项通过，还覆盖了重新关联后一条未发送的旧确认无法用于新关联，以及需重新选中并确认的行为。 [代码库页面测试](../../../web/src/workspace/RepositoryConfigurationPanel.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestFoundationConfigurationFromBootstrap`，其中包括代码库关系授权及原解除请求在重新关联后的精确重试。 [关系合同回归](../../../server/internal/goldenpath/postgres/repository_configuration_integration_test.go)
- `./scripts/check-web.sh` 最终通过 50 个文件和 415 项测试，以及格式、Lint、类型、生产构建和依赖检查。首轮有一项既有工单状态冲突测试等待超时，同文件 14 项定向复验与随后全量复跑均通过。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
