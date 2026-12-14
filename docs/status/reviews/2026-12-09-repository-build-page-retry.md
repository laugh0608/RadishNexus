# 代码库来源构建的原页重试

2026-12-09，在 `dev` 基线 `36b0a92` 上验证本批改动。“来源构建”复用现有游标状态，暂时读取失败时可重试本页，或从后续页回到首页。正常分页、完整 revision 展示与代码库的现有失权处理继续沿用。 [代码库列表](../../../web/src/workspace/RepositoryCIRuns.tsx) · [checkout 来源合同](../../adr/0037-ci-run-repository-checkout-provenance.md)

## 浏览器验收

合成成员在 390 × 844 的无头 Chrome 中从一条成功构建的 checkout 来源进入代码库详情。正式 Web 构建经回环 HTTPS 访问 Go 服务和临时 PostgreSQL。夹具通过既有 HMAC 接收路径准备 26 条带合成 SHA-1 revision 的可读来源构建。

| 情形 | 实际结果 |
| --- | --- |
| 第二页暂时读取失败，再重试 | 同一 URL 返回 200。代码库详情始终可读，恢复后的第二页在同一行显示正确的构建链接和对应的完整 SHA-1 revision。 |
| 第二页再次读取失败，主动返回首页 | 请求省略原游标，首页原有 25 条构建链接重新显示。 |
| 第二页失败后停用成员资格，再按原页重试 | 原 URL 返回 404。代码库详情、构建链接和旧 revision 全部清除。 |

503 由浏览器对指定续页注入，200 和 404 来自正式服务。首次脚本未能在同一行定位构建与 revision，修正相对定位后完整复跑通过。从开始翻页到失权清理共 7 个业务 GET。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具已清理。

## 自动化回归

- 新增用例在修改前复现了原页重试入口缺失，修改后代码库相关定向测试共 9 项通过。用例还确认来源列表重试不会重读仓库详情或关联组件。 [代码库页面测试](../../../web/src/workspace/RepositoryConfigurationPanel.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestCICheckoutTransactionsHistoryAndDiscovery`。 [数据库回归测试](../../../server/internal/goldenpath/postgres/ci_checkout_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件和 413 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、仓库检查器的 9 项单元测试与差异检查均通过。
