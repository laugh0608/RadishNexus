# 组件构建列表与工单候选的原页重试

2026-12-09，在 `dev` 基线 `7aa7855` 上验证本批改动。组件详情和工单构建选择器共用构建列表的当前页重试。后续页临时失败时可以重试原游标，也可以主动回到首页。组件详情仍按已有失权路径清理，工单的选择和提交各自需要明确操作。 [组件详情](../../../web/src/workspace/ComponentPage.tsx) · [共享构建列表](../../../web/src/collaboration/TicketCIRuns.tsx) · [工单与构建关联](../../adr/0056-ticket-ci-run-traceability.md)

## 浏览器验收

合成成员在 390 × 844 的无头 Chrome 中操作已准备 26 条终态构建的组件。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。工单通过频道中的合成消息创建。

| 情形 | 实际结果 |
| --- | --- |
| 组件构建列表第二页暂时读取失败，再重试 | 原 URL 返回 200，组件详情仍可见，第二页显示正确的构建链接。下一次后续页失败时主动返回首页，请求省略游标，重新显示首页 25 条链接。 |
| 在工单选择同一组件，候选第二页暂时失败，再重试 | 重试读取原 URL。分页、重试、选中候选阶段均未提交关联。点击“确认关联构建”后只发送一次 POST，服务端返回 201，工单显示选中的 CI Run。 |
| 组件第二页读取失败后停用该成员的工作区资格，再重试 | 原 URL 返回 404，组件详情、构建列表与旧链接清除。 |

503 由浏览器注入，200、201 和 404 来自正式服务。首次脚本将后台首页读取匹配为候选续页响应，改按是否携带游标匹配后完整复跑通过。候选构建请求均为 GET，临时 PostgreSQL、HTTPS 服务和 Chrome 已清理。

## 自动化回归

- 两条定向用例在修改前都复现了原页重试入口缺失。修改后工单构建测试共 7 项通过。 [定向测试](../../../web/src/collaboration/TicketCIRuns.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestTicketCIRunHTTPSAndPortableScope`。 [数据库回归测试](../../../server/internal/goldenpath/postgres/ticket_ci_run_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件和 412 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、仓库检查器的 9 项单元测试和差异检查均通过。
