# 决策替代后回查复核历史与补充讨论权限

2026-12-14，接手人从设计文档沿已完成工单回到旧决策时，能区分替代后的决策版本 3 和当时复核的版本 2。失去补充讨论读权后，依赖它的整条复核消失，仅用原讨论的复核仍可读。重新授权后原记录恢复，新决策没有继承这些复核。

## 候选与环境

本地 `dev` 提交 `0e01a49173b13220ac2b27915a38e0732790d9c3` 记录了[替代后的执行依据与讨论权限](2026-12-14-decision-execution-history.md)。相对 `ca3138a` 仅文档和架构图变化。本轮补齐 HTTPS 测试夹具和集成断言，未改变生产路由、业务逻辑、协议、依赖或数据库结构。

使用 Go 1.26.3、Node.js 24.16.0、Chrome 158.0.8127.108、schema 030 和[仓库固定的 PostgreSQL 镜像](../../../scripts/check-server-postgres.sh)。临时 Go overlay 复用 [contextDatabase](../../../server/internal/goldenpath/postgres/context_integration_test.go) 和 [contextHTTPS](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)，通过回环 HTTPS 提供正式处理器和本次 Web 生产构建。临时 CA 和证书公钥仅用于测试进程。

## 双角色回查

无头 Chrome 在 390 × 844 和 1440 × 900 各用一套新库，两名合成成员每轮共登录五次。每次从独立浏览器上下文首页进入，退出后再访问首页确认回到登录页。测试夹具准备团队、受限项目、私密频道与成员，逐条讨论的授权和撤销走[成员管理预览与确认](../../../server/internal/goldenpath/postgres/management_integration_test.go)。业务对象从 Web 创建，全程沿界面链接导航。

1. 管理员 A 从频道消息发起受限讨论，补充回复，提出并接受决策。A 据此建单、指派给贡献者 B，创建文档版本 1。B 从「我的工单」开始处理，保存文档标题和正文为版本 2，返回工单并确认完成。
2. A 重新登录，另开一条受限讨论并回复。从项目文档沿工单回到原决策，先记录「仍适用」，只用原讨论。再记录「需重新评估」，从频道选择刚创建的补充讨论。选择器禁选原讨论。两次均须勾选明确确认，提交各返回一次 `201`，对应不同事件，决策版本均为 2。
3. A 从第三条受限讨论提出并接受新结论，对照两份决策的来源和版本后确认替代。新旧决策均从版本 2 变为 3。旧决策保留接受事实，不能再发起复核或建单。
4. B 重新登录，从项目文档打开版本 2 并与版本 1 对比，沿状态版本 3 的已完成工单回到旧决策。复核历史按时间倒序显示，两条记录逐项匹配各自的提交回执。B 从后续对象进入新决策，再从替代活动返回旧决策。替代理由随关系展示，新决策复核列表为空。

## 按当前证据权限重读

B 始终能读频道、新旧决策和新决策的来源讨论。下表中的「原讨论」指旧决策的来源，「补充讨论」只用于第二条复核。

| B 的读权变化 | 复核历史和讨论详情 |
| --- | --- |
| 两条讨论均可读 | 两条复核都能打开原讨论，只有第二条提供补充讨论链接。 |
| 撤销补充讨论 | 暂扣已返回两条记录的历史请求，撤权后触发焦点重读，先核对仅剩「仍适用」，再放行旧响应。页面没有重新显示第二条复核。退出重登、重建 Activity 后重读仍只有第一条。 |
| 重新授予补充讨论，再在该讨论页撤销 | 两条复核先按原内容恢复。B 能打开补充讨论并看到回复。撤权后重读详情返回 `404`，标题和私密回复消失。返回旧决策仍只有第一条。 |
| 恢复补充讨论，撤销原讨论 | 两条复核都依赖原讨论，列表为空。旧决策仍可读，来源显示受限。新决策的来源仍可打开。 |
| 恢复原讨论 | 原有两条版本 2 的复核按原顺序返回，B 能再次打开原讨论并读取回复。 |

逐次将历史响应与可见回执比对，核对页面的结论、时间数量、讨论链接和翻页入口。隐藏记录没有占位、说明、事件 ID 或时间，失权后未见补充讨论标识、标题或回复。普通决策详情和时间线不携带复核说明或补充讨论。焦点由测试触发，只验证重读后的结果，不推断撤权会实时推送，也不要求浏览器实际接收已取消的旧响应。

## 数据与回归

两个视口各在结单、复核、替代、首次撤权、重建活动、再次撤权、仅补充讨论可读和恢复原讨论后查库，共 16 个检查点。

- 复核前后旧决策整行一致，包括 `updated_at`。替代后，原接受字段、来源、工单及其关系、文档两版和工单与文档活动保持不变。补充讨论未变成决策来源。
- 每轮有两条 `decision.reviewed` 事件、两份对应回执和两条复核活动，各事件都有 Outbox 记录。复核活动只投影版本，关联对象列表为空。重建前后事件、回执和投影一致。替代事件只有一条，发生在两次复核之后。B 回查期间浏览器未发出额外业务写请求。
- 首次选择讨论时，[正式服务](../../../server/cmd/radishnexus/main.go)已有的频道讨论列表路由在共享 HTTPS 夹具中缺失。[复核集成测试](../../../server/internal/goldenpath/postgres/decision_review_integration_test.go)先复现 `404`，夹具注册同一处理器后通过。测试在同一读者会话核对讨论候选与复核首页。撤权后跳过 52 条受保护复核，整页响应及游标与追加这些复核前相同。
- 两次单进程试跑在手机视口收尾的不同位置遇到测试页关闭，未确定关闭原因。完整复跑在 A 退出后重新启动无头 Chrome，B 使用同一测试库回查。保留全部登录、退出和读写断言，两个视口均未观察到 5xx 或页面异常。
- `./scripts/check-web.sh` 通过格式、Lint、52 个文件 494 项测试、类型、生产构建及依赖检查。`./scripts/check-server.sh` 通过，Go 常规测试使用缓存。两份测试文件通过 gofmt 检查，PostgreSQL 包另通过带 `integration` 标签的 go vet。
- `./scripts/check-server-postgres.sh` 以 `-count=1` 运行以下十项，全部通过。覆盖权限分页、复核与替代顺序、故障回滚和回执丢失、历史迁移、文档权限、关系与工单时间线。

```text
TestChannelThreadsCurrentAccessAndPagination
TestDecisionReviewHistoryPermissionsAndRoundTrip
TestDecisionReviewOrderedAgainstSupersession
TestDecisionReviewAtomicFailuresAndLostCommit
TestDecisionSupersessionEvidenceRevocationOrdering
TestDecisionSupersessionBothEvidenceAndScopes
TestDecisionSupersessionChainRetryAndPortableHistory
TestDocumentCapabilitiesOnTicketAndDocumentGET
TestNexusRelationPageHTTPSAndPortable
TestTicketTimelineHTTPS
```

对照 `ca3138a..0e01a49` 和本轮结果复核架构图。用 jsdom 选择全部 117 个节点，核对 4 处新证据链接、搜索、筛选、上游跳转和重置。仓库检查、检查器 11 项测试与差异检查通过。临时浏览器、HTTPS 服务已关闭，测试目录和容器已清理。

本轮覆盖 [ADR-0050](../../adr/0050-decision-manual-review.md) 的复核历史与当前证据权限。复核回执丢失和替代后的精确重试本轮仅分别跑了定向集成测试，未在浏览器组合验证。未重跑全量数据库、备份恢复和成员生命周期时差用例。真人独立使用、原生中文输入法、完整 Golden Path 与试用准入仍按各自条件判断。
