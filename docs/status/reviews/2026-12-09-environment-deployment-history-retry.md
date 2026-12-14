# staging 环境部署历史的原页重试

2026-12-09，在 `dev` 基线 `10f55c8` 上验证本批改动。环境历史接入共享的当前页重试。读取失败后可重用当前游标，或从后续页主动返回首页。每次读取沿用现有服务端权限过滤。 [环境历史组件](../../../web/src/workspace/EnvironmentDeploymentHistory.tsx) · [环境历史读取合同](../../adr/0064-staging-environment-deployment-history.md)

## 浏览器验收

合成成员用键盘在 390 × 844 的无头 Chrome 中操作已有 26 条合成部署记录的 staging 环境。正式 Web 构建经回环 HTTPS 访问 Go 与临时 PostgreSQL。

| 情形 | 实际结果 |
| --- | --- |
| 第二页暂时读取失败，撤销该成员的环境记录权，再按“重试本页部署历史” | 请求 URL 与失败页完全一致。服务端返回 200，显示第二页的部署及来源构建链接。 |
| 再次遇到第二页读取失败，按“返回本层首页” | 新请求保留 `limit=25`，省略 `after`。首页重新显示原有 25 条记录。 |
| 第二页读取失败后停用成员的工作区资格，再按原页重试 | 同一 URL 返回 404。环境详情、历史列表、部署及来源构建链接全部清除。 |

503 由浏览器对指定翻页请求注入。200 和 404 均由正式服务返回。首轮验收脚本将首页请求误判为无查询参数，改为核对是否省略 `after` 后全流程通过。从第一次翻页至失权清屏共 7 个业务 GET，部署记录总数保持 26 条。临时 HTTPS、PostgreSQL 和 Chrome 已清理。

## 自动化回归

- 新增的页面测试在修复前复现了失败页无法重试。修复后定向测试共 8 项通过，覆盖原游标、首页回退和 404 清屏。 [环境详情测试](../../../web/src/workspace/DeliveryConfigurationPanel.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestEnvironmentDeploymentHistoryHTTPS`，包含游标作用域、记录权撤销、归档环境读取与成员失权。 [数据库回归测试](../../../server/internal/goldenpath/postgres/environment_deployments_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件和 412 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、仓库检查器的 9 项单元测试及差异检查均通过。
