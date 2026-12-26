# 消息工单分页恢复与双角色交接验收

2026-12-14，基线为 PR #16 的合并提交 `21e0403`，叠加本次 Web 工作区改动。两个消息入口都能从失败页恢复。两名合成成员通过正式 Web 完成指派、回查和结单，未发现需要另建指派行动项才能完成的步骤。

## 环境与证据范围

在本机以 390 × 844 无头 Chrome 访问 React 生产构建。使用临时 Go 测试 overlay 复用 [contextHTTPS](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)、正式 HTTP handler 及[隔离 PostgreSQL 入口](../../../scripts/check-server-postgres.sh)。连接前用夹具 CA 核验回环 HTTPS，Chrome 仅为本次进程固定该证书公钥。未改系统信任。Playwright 在独立浏览器上下文登录，测试结束后关闭浏览器、HTTPS 服务并清理临时库和容器。

两个场景分别从新库开始。夹具准备受限项目、项目可见频道、管理者 A 和贡献者 B。成员资格变化通过管理服务预览并确认。交接中的讨论、决策、工单、负责人和状态都从 Web 写入，无预置交接结果或手工重建 Activity。

## 消息工单恢复

通过正式业务命令给一条频道原消息和一条讨论回复各创建 26 张工单，准备一个活跃项目标签。B 从工作台进入频道，在原消息下操作，再从回复的「打开所属讨论」进入 Thread 重复以下操作。浏览器仅对指定的续页 GET 注入单次 `503`。

| 操作 | 实测结果 |
| --- | --- |
| 在首页填写标题、选择缺陷类型和标签，翻页失败后按 Enter 重试 | 失败期间隐藏旧链接。重试 URL 与失败请求相同，取回剩余 1 张工单，标题、类型和已选标签保留。 |
| 再次翻页失败，按 Enter 返回工单首页 | 请求省略 `after`，恢复 25 张工单，首页不显示返回首页按钮。草稿仍在。两入口共观察 18 次消息工单列表读取，未发出建单请求。 |
| 从恢复列表打开工单，选择「打开原消息」 | 详情正确说明来源为消息，分别定位频道原消息和所属讨论中的具体回复。修正了这两种工单原先都显示为已接受决策建单的问题。 |
| 续页失败后撤销 B 的项目资格，再返回首页 | 两处均得到真实 `404`。外层频道或讨论复核时清除正文、工单面板与草稿。两个场景之间重新授予项目资格。 |

组件测试另覆盖首页读取失败、连续重试失败、失权后恢复访问不带回旧的确认、分类和新工单结果链接，以及受限来源不显示类型或原消息链接。建单仍须显式确认，提交不确定时沿用原操作。[消息面板](../../../web/src/collaboration/ExecutionPanels.tsx) · [工单摘要](../../../web/src/collaboration/CollaborationPage.tsx) · [ADR-0054](../../adr/0054-message-to-ticket-and-execution-discussion.md)

## 双角色工单交接

| 场景 | 实测结果 |
| --- | --- |
| A 发起讨论并交接 | A 发消息并发起受限 Thread，单独授予 B 讨论读权。A 提问、填写结论与理由、勾选确认并接受 Decision，从决策创建工单并确认负责人为 B。 |
| 指派成功后丢失回执 | 第一次负责人写入在服务端返回成功后由浏览器拦截回执。A 点击重试，前后请求体一致。B 从工作台「我的工单」找到唯一一项，详情只有一条负责人变更 Activity。 |
| B 回查并完成 | 全程没有给 B 转发链接或输入对象 ID。B 从工单打开来源决策，核对结论和理由，再打开原讨论及消息。开始处理后工单仍在个人列表，确认完成后退出。A 刷新看到结项负责人和两次状态变化。 |
| 第二张工单改派 | A 从同一决策再建一张工单，按 B → A → B 改派。重新进入「我的工单」后，旧负责人不再看到待办，新负责人能找到并打开它。 |
| 只撤销 B 的讨论读权 | 工单仍可操作，决策仅显示受限来源占位，未暴露私密 Thread 的标题、ID 或跳转入口。 |
| 将 B 降为只读，再撤销项目资格 | 只读时仍显示责任记录和「当前不可执行」，没有执行和改派按钮。撤权后重读工单返回 `404`，旧标题消失，个人列表为空。 |

**行动项判断。** 在主动打开或重读「我的工单」的场景中，当前指派、工单状态和来源权限足以完成交接。沿用 [ADR-0046](../../adr/0046-ticket-assignee.md) 和 [ADR-0052](../../adr/0052-workspace-my-tickets.md)，暂不新增提醒、独立投影或第二份工单状态。此次未衡量成员是否会主动发现新分配、提醒时效或真人持续使用。发生漏接、重复或过期待办时，按[指派行动项](../../topics.md#assignment-attention)复核。

## 回归与异常复核

- 修改前，两项续页用例复现缺少「返回工单首页」。补充三种工单来源显示断言后，旧摘要也未通过。最终 [ExecutionPanels](../../../web/src/collaboration/ExecutionPanels.test.tsx)、[ChannelPage](../../../web/src/channel/ChannelPage.test.tsx) 和 [CollaborationPage](../../../web/src/collaboration/CollaborationPage.test.tsx) 共 86 项通过。`./scripts/check-web.sh` 通过 52 个文件、478 项测试，格式、Lint、类型、生产构建和锁定依赖检查通过。
- `./scripts/check-server.sh` 通过，Go 测试复用缓存。通过 `GOFLAGS` 指定 `-count=1` 和下列用例运行 `./scripts/check-server-postgres.sh`，9 项通过。未重跑全量数据库及备份恢复。

```text
TestMyTicketsCurrentAssignmentAndAccess
TestTicketExecutionHTTPPermissionsAndRoundTrip
TestTicketExecutionCreationRollsBackBeforeRetry
TestTicketAssignmentHistoryEligibilityAndRetry
TestTicketAssignmentFormalMembershipLifecycle
TestTicketAssignmentFailureAtomicityAndCommitLoss
TestTicketStatusHistoryRetryAndReadEntrypoints
TestTicketStatusPermissionsAndInvalidEdges
TestTicketTimelineHTTPS
```

- 初次演练中过早恢复项目资格，频道重读出现一次 `40001`。等待外层读取结束再恢复资格后通过，未证明并发修改时不会冲突。快速切页另有一次会话读取报错，临时诊断复跑确认请求上下文和底层错误均为取消。双角色交接与额外三次个人列表读取均成功，浏览器未收到服务端 5xx。
- 早期浏览器脚本修正了下拉框定位与「开始处理」的确认预期。模拟丢失回执时，Playwright 的独立请求进程首次因临时证书校验失败而输出合成会话请求头。该临时库已销毁，后续在新库中为该进程加载夹具 CA，限制诊断输出后复跑通过。仓库中未写入请求头或登录材料。
- 对照 `ceebec1..21e0403` 和本次工作区差异复核架构图，用 jsdom 展开并选择 117 个节点，核对 5 个更新节点的证据入口及搜索、筛选、上游跳转和重置。`./scripts/check-repo.sh`、检查器 11 项单元测试和 `git diff --check` 通过。

本次只覆盖合成账号协作与恢复。真人多角色操作、真实交付链、试用、完整 Golden Path 和阶段退出仍按[当前状态](../current.md)分别验收。
