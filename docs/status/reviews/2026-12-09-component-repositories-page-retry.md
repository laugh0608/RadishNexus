# 组件关联代码库的原页重试

2026-12-09，在 `dev` 基线 `64b8c7c` 上验证本批改动。组件详情的“关联代码库”可按原游标重试失败页，也可主动返回首页。结果未知的关联或解除请求保留原操作 ID，等列表读回后由 owner 显式重试。重新关联产生新的关联 ID 时，需要选中当前关系再确认新的解除。 [组件代码库列表](../../../web/src/workspace/RepositoryConfigurationPanel.tsx) · [Repository 与 Component 关系合同](../../adr/0033-repository-mapping-and-component-relations.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 owner 打开组件详情。正式 Web 构建通过回环 HTTPS 访问 Go 服务和临时 PostgreSQL。夹具通过现有命令准备 27 条关联代码库和 26 条关联事项，通过签名接收准备多页来源构建。

| 情形 | 实际结果 |
| --- | --- |
| 关联代码库第二页临时读取失败，再重试或返回首页 | 重试请求使用失败时的相同 URL，返回首页时省略游标。构建及事项都保持第二页，期间未重新请求这两个列表。 |
| 确认解除后服务端已成功，浏览器未收到回执；随后关联列表读取失败并恢复 | 勾选确认后才发送首次解除。读回列表后可显式重试，两个 DELETE 的 URL 及请求体一致，服务端返回原关联 ID 的 200 回执。构建与事项仍在第二页。 |
| 关联代码库第二页失败后停用成员的工作区资格，再重试 | 原 URL 返回 404，页面清除组件详情及关联代码库、构建与事项三个列表。 |

503 与首次解除的响应丢失由浏览器注入。实际解除、原回执和失权由正式服务返回。浏览器中的业务写入为首次确认的解除和显式重试的同一 DELETE。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已退出。

## 自动化回归

- 修改前，三个定向场景复现了原页重试缺失。修改后，组件与代码库页面的 12 项定向测试通过，覆盖结果未知的关联和解除在读失败后按原操作重试，以及旧确认不能解除重新建立的关系。 [页面测试](../../../web/src/workspace/RepositoryConfigurationPanel.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestFoundationConfigurationFromBootstrap` 和 `TestTicketComponentHTTPHistoryAndCurrentPermissions`，分别覆盖代码库配置与关联，以及工单关联组件的历史和当前权限。 [代码库关系测试](../../../server/internal/goldenpath/postgres/repository_configuration_integration_test.go) · [事项关系测试](../../../server/internal/goldenpath/postgres/ticket_component_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件、416 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
