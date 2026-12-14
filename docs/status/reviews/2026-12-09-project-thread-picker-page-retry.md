# 执行讨论与复核证据选择器的原页重试

2026-12-09，在 `dev` 基线 `8f036a6` 上验证本批改动。工单选择执行讨论和决策选择补充证据时，频道与讨论分别保留当前页游标。暂时读取失败可重试相应页或从后续页返回本层首页。频道失权后退回可读频道目录。 [共享选择器](../../../web/src/collaboration/ProjectThreadPicker.tsx) · [工单执行讨论合同](../../adr/0054-message-to-ticket-and-execution-discussion.md) · [决策复核合同](../../adr/0050-decision-manual-review.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 decider 通过正式工单和决策地址操作。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具通过现有命令创建 27 个额外频道，并在目标频道创建 27 条当前可读讨论和一条未向该成员授权的讨论。

| 情形 | 实际结果 |
| --- | --- |
| 工单的候选频道与候选讨论第二页分别临时失败 | 两层各自以失败时的相同 URL 重试。主动返回首页时省略游标。选中讨论后，页面先读取讨论的当前关联能力，点击“确认关联讨论”才发送一次 POST。 |
| 决策复核中恢复两个候选列表 | 复核说明和结论保留，未授权的讨论没有出现在返回结果。选中补充讨论后重新读取其详情，勾选确认并保存后才发送一次 POST。 |
| 只撤销所选频道的读权 | 讨论原游标重试返回 404。选择器退回可读频道目录，原频道与讨论都消失，决策详情仍可查看。 |

503 由浏览器注入。候选权限、复核证据重读、两次确认写入和频道失权由正式服务验证。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，三个定向场景复现频道或讨论缺少原页重试。修改后，共享选择器、执行讨论及协作详情的 58 项定向 Web 测试通过，覆盖各层原游标、返回首页、已关联或原讨论禁选、频道失权后重读目录和 Project 失权处理。 [选择器测试](../../../web/src/collaboration/ProjectThreadPicker.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestChannelThreadsCurrentAccessAndPagination`、`TestTicketExecutionHTTPPermissionsAndRoundTrip` 和 `TestDecisionReviewHistoryPermissionsAndRoundTrip`。 [频道讨论测试](../../../server/internal/goldenpath/postgres/channel_threads_integration_test.go) · [工单执行讨论测试](../../../server/internal/goldenpath/postgres/ticket_execution_integration_test.go) · [决策复核测试](../../../server/internal/goldenpath/postgres/decision_review_integration_test.go)
- `./scripts/check-web.sh` 通过 50 个文件、431 项测试，以及格式、Lint、类型、生产构建和依赖检查。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
