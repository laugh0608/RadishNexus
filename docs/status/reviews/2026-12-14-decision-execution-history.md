# 结单后替代决策与原执行依据回查

2026-12-14，已完成工单仍指向建单时接受的决策，关联设计文档保留原有两版。成员从旧决策能找到当前结论，也能从新决策返回旧结论。两份决策均可读时，替代理由随关系显示。两条私密讨论的详情、来源和提案活动分别受各自读权约束。

## 候选与环境

本地 `dev` 提交 `ca3138a0fa6a4b8a647e0e3c412ead68eccb4232` 记录了[上轮重新登录后的文档回查](2026-12-14-document-source-reentry.md)。相对 `593d147` 仅文档和架构图变化。本次重新构建 Web 并从新库复验，未改业务代码、协议、依赖或远端状态。

使用 Go 1.26.3、Node.js 24.16.0、schema 030 和[仓库固定的 PostgreSQL 镜像](../../../scripts/check-server-postgres.sh)。临时 Go overlay 复用 [contextDatabase](../../../server/internal/goldenpath/postgres/context_integration_test.go) 和 [contextHTTPS](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)，在同源回环 HTTPS 下提供正式 handler 和 Web 生产构建（`index-DXbcRsLx.js`、`CollaborationPage-D5I5igie.js`、`DocumentPage-DnR55Rt5.js`）。校验临时 CA，Chrome 仅为测试进程放行证书公钥。

Playwright 驱动无头 Chrome 158.0.8127.108，在 390 × 844 和 1440 × 900 两个视口各跑一轮。每轮新库、两名合成成员、五次登录，各次均从首页和独立浏览器上下文进入。夹具准备团队、工作区、受限项目、私密频道和两名成员。成员授权与撤销使用[管理服务预览和确认](../../../server/internal/goldenpath/postgres/management_integration_test.go)。下列业务对象均从 Web 创建，未预置最终关系或用对象 ID 导航。

## 从文档追溯新旧决策

1. 项目管理员 A 从频道消息发起受限讨论，在讨论内补充一条私密回复。A 提出并明确接受「提交前执行预检」，从决策建单、指派给贡献者 B，创建文档版本 1。
2. B 从「我的工单」开始处理，沿关联修改文档标题和正文，保存版本 2。B 从文档返回工单并确认完成。此时先核对原决策、执行对象和活动。
3. A 重新登录，在同一频道通过另一条消息发起独立受限讨论，使用不同标题和回复。A 单独接受「预检完成后先展示导入预览」，勾选「只看已确认」，选择旧结论并对照双方来源和版本。填写理由后按钮仍禁用，勾选明确确认后提交一次替代。
4. 替代回执中双方版本均从 2 变为 3。旧决策显示「原接受结论 · 已被替代」，保留原结论与理由，创建工单入口消失。新决策保持已接受，A 仍可从新决策建单。
5. B 重新登录，从项目文档找到版本 2，与版本 1 对比。沿来源工单核对已完成状态和状态版本 3，从建单活动打开旧决策，从「后续对象」进入新决策，再从替代活动返回旧决策。最后仍可沿旧决策的关联工单回到原文档版本 2。

## 讨论权限与活动

在 B 始终能读两份决策的前提下，分别核对详情响应、页面关系区和 Activity。两侧的替代关系指向对方，能看到同一替代理由。两条替代活动使用同一事件 ID，分别标明被替代与替代了旧结论，显示各自的版本变化。活动载荷未复制替代理由。

| B 的讨论读权 | 两个视口的共同结果 |
| --- | --- |
| 新旧均可读 | 两页都有对应的讨论入口，关系与提案活动指向各自来源。B 能打开旧讨论中的私密回复。 |
| 只读新讨论 | 在旧讨论页撤权并触发焦点重读，返回 `404`，旧标题和回复消失。后退和重新登录后，旧决策来源受限，新决策仍可打开新讨论及其回复。 |
| 只读旧讨论 | 在新讨论页撤权并重读，同样返回 `404` 并清除标题和回复。重新授予旧讨论读权后，旧决策恢复原来源入口，新决策仅见受限占位。 |
| 两条均不可读 | 两页的关系与提案活动均为受限占位，仍能双向追溯决策。活动重建后重读结果一致。 |
| 分别重新授予两条讨论读权 | 两页重读后各自恢复来源，工单与文档仍可沿原路径回查。 |

每次来源受限时，决策详情响应和页面 DOM 均不含该讨论标题、ID 或私密回复。关系中的受限项仅含 `visibility`，提案活动不提供跳转。频道本身仍可读，检查针对私密讨论及回复。只验证重读后的展示，未验证实时撤权推送。

## 数据与回归

每个视口在结单、替代、仅新讨论可读、仅旧讨论可读、两侧均失权、活动重建和恢复读权时分别查库，共 14 个检查点。

- 对照结单时的记录，原决策的接受字段、原来源、工单及其关系、两版文档和工单与文档活动均未变化。每轮仍为一张已完成工单、一份文档。
- 每轮只有一次替代回执、一条 `decision.superseded` 事件和对应的 Outbox 记录。新决策以 `supersedes` 指向旧决策，事件分别投影到两个端点。先检查正常写入结果，再重建 Activity 并比对双方全部活动。重进回查期间浏览器无额外业务写入，未观察到 5xx 或页面异常。
- `./scripts/check-web.sh` 通过格式、Lint、52 个文件 494 项测试、类型、生产构建和依赖检查。`./scripts/check-server.sh` 通过，Go 测试使用缓存。
- `./scripts/check-server-postgres.sh` 以 `-count=1` 运行以下十项，全部通过。覆盖替代竞争、建单与撤权顺序、事务故障与回执丢失、权限、历史迁移、文档写权、关系分页和工单时间线。

```text
TestDecisionSupersessionDeterministicCompetition
TestDecisionSupersessionTicketCreationOrdering
TestDecisionSupersessionEvidenceRevocationOrdering
TestDecisionSupersessionAtomicFailuresAndLostCommit
TestDecisionSupersessionCurrentPermissions
TestDecisionSupersessionBothEvidenceAndScopes
TestDecisionSupersessionChainRetryAndPortableHistory
TestDocumentCapabilitiesOnTicketAndDocumentGET
TestNexusRelationPageHTTPSAndPortable
TestTicketTimelineHTTPS
```

对照 `593d147..ca3138a` 和本轮验收结果复核架构图。用 jsdom 逐一选择 117 个节点，核对 4 处验收链接、搜索、筛选、跨分支跳转和重置。仓库检查、检查器 11 项测试与差异检查通过。临时浏览器、服务已关闭，专用测试目录和数据库容器已清理。

本轮覆盖 [ADR-0049](../../adr/0049-decision-supersession.md) 的单次替代与执行历史回查。多级替代及上下文迁移本轮仅跑了定向集成测试。未在这条 Web 路径验证带补充证据的复核历史，未重跑全量数据库、备份恢复或上轮出现跨环境时差的成员生命周期用例。原生中文输入法、真人独立使用、完整 Golden Path 和试用准入仍按各自条件判断。
