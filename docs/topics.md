---
maintenance: living
---

# 能力专题地图

日期：2026-11-01；检查点导航更新：2026-12-26。用途：将长期产品目标、六条能力主线、已有子专题与任务 / 验收来源连接起来。读者为项目所有者、实现者和验证者；本页不修改领域、权限、公共协议或已接受 ADR，不复制完成状态。

[产品定义](product-definition.md)与[路线图](roadmap.md)构成整体规划；本页按能力组织大专题，原 ADR、架构文档和使用 / 运维手册承载具体子专题。M0–M7 是阶段范围与退出条件；纵向切片可以穿过多个阶段，但不因此宣布整个阶段完成。现有目录与编号继续使用，不另建一套 feature 目录或任务卡库。

当前任务顺位、阻塞、暂缓及剩余范围只见[当前状态](status/current.md)。细项完成标准见原合同，实际结果进入 status/reviews；历史快照只保留当时事实。新任务确定主要归属后沿对应专题细化，不在地图、current 和记录三处维护同一份勾选清单。

<a id="identity"></a>

## 身份、权限与管理

目标：让成员在明确作用域内进入、协作与交接管理责任。拥有账户 / Session、成员资格和管理权生命周期；引用、关系和客户端投影均不得授予权限，业务对象复用既有授权语义。

| 子专题与原合同 | 阶段 / 切片与验收来源 | 协同 |
| --- | --- | --- |
| [本地身份与未来 OIDC：ADR-0023](adr/0023-local-account-and-radish-oidc-login.md) | M1；本地与真实 provider / Radish 联调分别验收 | 全部产品入口 |
| [工作台项目与频道发现：ADR-0025](adr/0025-project-and-channel-discovery.md)、[项目短标识：ADR-0067](adr/0067-project-discovery-key.md) | M1，成员按名称与 key 区分同名项目。项目、频道可分别重试或回首页，页面恢复重读目录。项目失权清除选择，工作区目录拒绝访问时清空同区入口并复核会话。[同名项目与工单导航验收](status/reviews/2026-12-26-project-discovery-key.md) | 工作台、频道入口、[成员失权验收](status/reviews/2026-12-26-member-discovery.md) |
| [基础配置：ADR-0026](adr/0026-foundation-configuration-and-membership.md)、[首次初始化：ADR-0027](adr/0027-first-visit-administrator-setup.md) | M0.5 / M1；各合同的初始化、权限与失败恢复矩阵 | 工作台、部署 |
| [账户恢复：ADR-0041](adr/0041-controlled-local-account-recovery.md)、[owner 交接：ADR-0042](adr/0042-workspace-owner-handoff.md) | 原 CLI / 管理切片与审计 / receipt；[恢复证据](status/reviews/2026-10-18-controlled-account-recovery.md)、[交接证据](status/reviews/2026-10-18-workspace-owner-handoff.md) | 运维、历史访问 |
| [成员生命周期与管理交接：ADR-0045](adr/0045-membership-lifecycle-and-management-handoff.md) | G01–G22 沿原合同及[实际记录](status/reviews/2026-10-24-membership-lifecycle.md) | Ticket 资格、私密对象与上下文导入 |

完成按原合同覆盖当前资格、撤权、并发、精确重试和恢复；隔离技术验收不代替真实团队持续使用，也不开放未实现的全局应急接管。

<a id="communication-decisions"></a>

## 沟通与决策

目标是保留决策的讨论依据，追溯 Message、Thread 与 Decision 的来源及生命周期。讨论或决策变化不改写 Ticket 执行状态。

| 子专题与原合同 | 阶段 / 切片与验收来源 | 协同 |
| --- | --- | --- |
| [讨论到决策 / 工单的传输：ADR-0019](adr/0019-session-scoped-thread-decision-ticket-transport.md) | M0.5 / M2；原允许路径、Session 与权限矩阵；Ticket 创建是跨主线交接 | 身份、工单 |
| [从频道原消息找回讨论：ADR-0060](adr/0060-message-started-thread-lookup.md) | [频道页](status/reviews/2026-12-26-channel-project-identity.md)显示频道名和项目名、key。历史和定位卡片按需查讨论。仅来源失权时保留频道草稿 | 频道权限、讨论来源 |
| [频道内的可读讨论列表：ADR-0061](adr/0061-channel-thread-discovery.md) | 按源消息和讨论读权分页，失败可重试原页或回首页。[分页恢复与撤权验收](status/reviews/2026-12-10-channel-thread-page-retry.md) | 成员读权、私密回复、翻页撤权 |
| [从讨论返回原消息：ADR-0062](adr/0062-thread-source-message-navigation.md) | 讨论按名称与 key 区分项目。定位频道原消息或父讨论回复。来源失权保留可读子讨论，讨论失权清除详情和草稿。[讨论详情验收](status/reviews/2026-12-26-thread-project-identity.md) | 消息定位、来源受限 |
| [Project 决策发现：ADR-0040](adr/0040-project-decision-discovery.md)、[列表标题：ADR-0068](adr/0068-project-decision-heading.md) | [列表](status/reviews/2026-10-18-project-decision-discovery.md)与详情按名称和 key 区分项目，详情返回所属项目全部状态首页。[切换与撤权](status/reviews/2026-12-26-project-decision-heading.md) · [详情与草稿清理](status/reviews/2026-12-26-decision-project-identity.md) | Project 导航、工单来源 |
| [项目决策状态筛选](adr/0063-project-decision-status-filter.md) | 四种状态跨页查找，兼容旧游标。失败可保留筛选重试或回首页。[筛选验证](status/reviews/2026-11-23-project-decision-status-filter.md) · [分页恢复与撤权验收](status/reviews/2026-12-10-project-decision-page-retry.md) | Project 决策发现 |
| [Decision 生命周期与最小拒绝：ADR-0048](adr/0048-decision-lifecycle-and-rejection.md) | 首片拒绝合同与 R01～R10，[实际证据](status/reviews/2026-11-02-decision-rejection.md)分别记录验证层次 | 已建 Ticket、Document、Activity 与上下文包兼容 |
| [Decision 最小替代：ADR-0049](adr/0049-decision-supersession.md) | 单链替代、双方版本、原操作重试、执行历史与 v5 迁移已实施。选择旧结论时可筛选已确认项，失败后可保留筛选重试或返回首页。[分层证据](status/reviews/2026-11-02-decision-supersession.md) · [候选筛选与并发验证](status/reviews/2026-11-23-supersession-candidate-filter.md) · [分页恢复与撤权](status/reviews/2026-12-10-supersession-candidate-page-retry.md) | [结单后从文档回查原决策和当前结论](status/reviews/2026-12-14-decision-execution-history.md) · 当前权限、双对象 Activity 与上下文包 |
| [Decision 最小人工复核：ADR-0050](adr/0050-decision-manual-review.md) | 复核保留当时的决策版本，按当前证据读权逐条显示。可从同项目频道选择补充讨论或粘贴链接。决策被替代后，原复核仍可按当前权限精确重试。[分层验证与待验收范围](status/reviews/2026-11-08-decision-manual-review.md) · [补充证据选择与撤权验证](status/reviews/2026-11-23-decision-review-evidence-picker.md) · [候选分页恢复](status/reviews/2026-12-09-project-thread-picker-page-retry.md) | [替代后的复核版本与证据权限](status/reviews/2026-12-14-decision-review-history.md) · [原复核精确重试与撤权](status/reviews/2026-12-14-decision-review-receipt.md) · Activity 与上下文包 |

完整聊天、通知、复杂搜索等仍按路线图范围推进。Decision 生命周期先明确触发、理由、历史与兼容，再通过正式决策；本次归属整理不授予实现权。

<a id="assignment-attention"></a>

### M1 行动项首片评审 · 被指派的工单

由沟通与决策专题评审[行动项](domain-model.md#attention-item)，工单专题提供[分配事实](adr/0046-ticket-assignee.md)与[我的工单](adr/0052-workspace-my-tickets.md)。[双角色合成交接](status/reviews/2026-12-14-message-recovery-and-handoff.md#双角色工单交接)中，成员主动进入个人列表后能找到任务、回查依据并结单。暂沿用现有入口，保留一份工单状态。若出现漏接、重复或过期待办，再评审指派行动项的展示与恢复。

- 从当前指派与工单状态核对原因、责任人、目标、已有截止日期及完成条件。阅读消息不清除待办。完成、取消或改派后，旧负责人不再有该待办，原责任记录与历史仍可按权限查询。
- 仅失去写权时，沿用现有“当前不可执行”语义。工单、来源讨论分别复核读权，指派不授予来源权限。失去工单读权后，入口也不能披露工单信息。
- 若需新增投影，先评审当前权限、重建和重复事件处理，再以同一指派场景核对有无遗漏、重复或过期待办。通用通知、多来源行动中心和外部推送另行规划。

<a id="tickets-context"></a>

## 工单与研发上下文

目标：让执行责任、状态及来源可从正式入口发现与追溯。拥有 Ticket 执行管理及研发对象的稳定关联、EntityLink / Activity / Nexus View；Initiative、Repository、Component、Environment、CI Run 和 Deployment 保持各自语义。

| 子专题与原合同 | 阶段 / 切片与验收来源 | 协同 |
| --- | --- | --- |
| [Activity 与入向关系：ADR-0022](adr/0022-transactional-activity-and-incoming-relations.md) | M0.5 横切；[正常命令与双向发现证据](status/reviews/2026-09-10-activity-relations.md) | 全部对象、身份 |
| [Initiative：ADR-0066](adr/0066-initiative-minimum-metadata-and-discovery.md) | M1 工作区目标。active 成员可跨页读取，Workspace owner 可创建和编辑，状态流转使用独立命令。[双角色发现与恢复验收](status/reviews/2026-12-26-initiative-https.md) | Workspace 资格、Team 目录、Activity 和整库恢复 |
| [Repository / Component：ADR-0033](adr/0033-repository-mapping-and-component-relations.md)、[Ticket / Component：ADR-0034](adr/0034-ticket-component-relations.md) | M4。两类关系可双向分页，重试时复查权限。组件按 key 区分，仓库按托管服务、地址和外部 ID 区分。同题工单显示工单和项目 ID。失权清除勾选，回执未知可精确重试。[同题工单与项目撤权](status/reviews/2026-12-26-ticket-components.md) · [同名仓库与双角色撤权](status/reviews/2026-12-26-repository-access.md) · [目录、组件与代码库导航](status/reviews/2026-11-29-repository-navigation.md) · [双向恢复验收](status/reviews/2026-12-09-daily-closeout.md#提交回顾) | 交付集成 |
| [工单发现：ADR-0038](adr/0038-project-ticket-discovery.md)、[状态流转：ADR-0039](adr/0039-ticket-status-transitions.md) | 列表可保留筛选重试或回首页。详情按工单所属项目读取名称与 key，可返回该项目工单首页。离开时清空，恢复时重新核权。[同名项目详情与撤权](status/reviews/2026-12-26-ticket-project-identity.md) · [分页恢复](status/reviews/2026-12-10-project-ticket-page-retry.md) · [状态验收](status/reviews/2026-10-13-ticket-status-transitions.md) | Project 导航、Decision |
| [Workspace 我的工单：ADR-0052](adr/0052-workspace-my-tickets.md)、[项目短标识：ADR-0069](adr/0069-my-ticket-project-key.md) | 列出本人负责、项目活跃且可读的待办。链接用项目名与 key 区分不同项目的同题工单。改派、结单或失权后重读移除相应待办。失败可重试原页或返回首页。[同名与撤权验收](status/reviews/2026-12-26-my-ticket-project-key.md) · [分页恢复](status/reviews/2026-12-10-my-tickets-page-retry.md) · [双角色交接与降权](status/reviews/2026-12-14-message-recovery-and-handoff.md#双角色工单交接) | 工作台、Project 权限 |
| [项目工单状态看板](../web/README.md#project-工单浏览) | M4 工单视图，沿用 Project 工单列表接口和四状态，各列可单独重试失败页或返回该列首页，其他列保留页码和阅读位置。[看板验收](status/reviews/2026-11-08-project-ticket-board.md) · [列分页恢复与撤权验收](status/reviews/2026-12-10-ticket-board-column-page-retry.md) | 项目导航、Ticket 详情 |
| [负责人：ADR-0046](adr/0046-ticket-assignee.md)、[优先级与筛选：ADR-0047](adr/0047-ticket-priority-and-filtering.md) | 原任务与退出矩阵见[负责人记录](status/reviews/2026-10-28-ticket-assignee.md)和[优先级记录](status/reviews/2026-10-28-ticket-priority.md)。[负责人候选续页恢复与降权](status/reviews/2026-12-10-ticket-assignee-candidate-retry.md) | 成员生命周期、迁移包版本 |
| [工单截止日期：ADR-0053](adr/0053-ticket-due-date.md) | M4 可选日历日期、独立版本与变更历史 | Ticket 详情、工单发现、备份与 v7 迁移包 |
| [消息转工单与执行讨论：ADR-0054](adr/0054-message-to-ticket-and-execution-discussion.md) | M4 消息来源、执行讨论与 v8 上下文取回。消息和回复的工单续页失败时可重试或返回首页。成员可从工单选择同项目讨论并重试候选原页，也可从讨论按标题查找项目工单并恢复查询中的失败页。已有关系的链接和解除确认在两端均标明目标 ID。[同题关系与撤权](status/reviews/2026-12-26-thread-delivery.md) · [消息工单恢复与来源回查](status/reviews/2026-12-14-message-recovery-and-handoff.md#消息工单恢复) · [从工单选择讨论](status/reviews/2026-11-23-ticket-discussion-picker.md) · [从讨论查找工单](status/reviews/2026-12-06-thread-ticket-title-search.md) · [双向分页验收](status/reviews/2026-12-06-execution-relation-pages.md) · [讨论候选分页恢复](status/reviews/2026-12-09-project-thread-picker-page-retry.md) · [工单候选分页恢复](status/reviews/2026-12-10-thread-ticket-picker-page-retry.md) | Channel、Thread、Ticket、上下文取回 |
| [工单分类与项目内查找：ADR-0055](adr/0055-ticket-classification-and-project-search.md) | M4 类型、项目标签、组合查找与 v9 上下文取回。[标签选择器续页恢复与撤权](status/reviews/2026-12-10-ticket-label-picker-page-retry.md) · [标签管理目录恢复与原写入核验](status/reviews/2026-12-10-ticket-label-directory-page-retry.md) · [项目列表分页恢复与来源回查](status/reviews/2026-12-10-project-ticket-page-retry.md) | Ticket、项目列表、看板、个人工单 |
| [工单与构建的可追溯关联：ADR-0056](adr/0056-ticket-ci-run-traceability.md) | M4 人工构建关联、分权追溯和整库恢复。可从确认返回候选原页，重读权限后改选。历史可在原页恢复，并按关联 ID 配对建立与解除。同名组件按 key 区分，同题工单按 ID 反查。核权后可精确重试，撤权清理两端相关内容。[双角色验收](status/reviews/2026-12-26-ticket-ci-runs.md) · [工单与构建验收](status/reviews/2026-11-15-ticket-ci-run-traceability.md) · [关联历史恢复](status/reviews/2026-12-09-ticket-build-history-page-retry.md) · [确认返回](status/reviews/2026-12-09-ticket-build-confirmation-return.md) · [跨项目导航](status/reviews/2026-12-06-ci-run-ticket-project-navigation.md) | Ticket、Component、CI Run、Deployment、整库备份 |
| [从原讨论追踪工单、构建与部署：ADR-0057](adr/0057-thread-delivery-trace.md) | M4，三类来源逐跳核权。临时失败可原页重试。构建或部署拒绝访问时重查讨论和项目，关联与交付从工单首页重读。[同题区分与跨项目撤权](status/reviews/2026-12-26-thread-delivery.md) · [分层重试与撤权验收](status/reviews/2026-12-06-thread-delivery-page-retry.md) | Thread、Ticket、CI Run、Deployment |
| [核心 Nexus View 关系分页：ADR-0058](adr/0058-nexus-view-relation-pagination.md) | 首批 Thread、Decision、Ticket 的关系分页与详情兼容。失败时可重试原页或返回关联首页。[分页恢复与来源回查](status/reviews/2026-12-10-nexus-relation-page-retry.md) | 协作详情、EntityLink、权限 |
| [Ticket Activity 历史分页：ADR-0059](adr/0059-ticket-activity-pagination.md) | 按当前权限分页读取工单历史，较早页失败时可重试原页或直接返回最新历史。[失败页恢复与撤权](status/reviews/2026-12-10-ticket-activity-page-retry.md) · [分页验收](status/reviews/2026-11-23-ticket-activity-pagination.md) · [活动来源导航](status/reviews/2026-11-29-activity-source-navigation.md) | Ticket、执行讨论、Activity |

完成需沿真实授权与版本恢复路径成立；只读发现、最小状态、负责人、优先级及截止日期是独立交付，不合称完整工单系统、通用 Timeline 分页或生产容量验收。

<a id="documents"></a>

## 文档协作

目标：让设计与执行共用可保留版本、可恢复并受权限保护的 Document。拥有正文、版本、保存冲突和编辑体验；来源关系协同上下文，身份与授权使用原合同。

| 子专题与原合同 | 阶段 / 切片与验收来源 | 协同 |
| --- | --- | --- |
| [编辑器与协同基础：ADR-0021](adr/0021-document-editor-and-collaboration-foundation.md) | 预研与候选边界；正式依赖、CRDT 与后续实验按原门槛 | Web 交付 |
| [最小 Markdown：ADR-0028](adr/0028-minimal-markdown-document.md) | M0.5 最小切片与 M5 长期范围分开；[编辑与恢复验收](status/reviews/2026-09-26-markdown-document.md) · [项目文档分页验收](status/reviews/2026-11-29-project-document-pagination.md) · [项目文档列表恢复与撤权](status/reviews/2026-12-10-project-document-page-retry.md) · [版本历史分页与恢复](status/reviews/2026-11-29-document-revision-pagination.md) · [历史失败页与来源清理](status/reviews/2026-12-10-document-history-page-recovery.md) · [活动定位版本](status/reviews/2026-11-29-document-activity-revision.md) · [写操作被拒后继续阅读](status/reviews/2026-11-29-document-write-refusal.md) | [工单创建入口与读权复核](status/reviews/2026-11-29-ticket-document-creation-refusal.md) · [创建后刷新工单关联](status/reviews/2026-11-29-ticket-document-relation-refresh.md) · [首次读取文档写权限](adr/0065-document-write-capabilities.md) · 备份 / 导入 |

列表和详情显示项目名称、key 与稳定 ID，同题链接含文档 ID。切回详情先核权，降权清除草稿，失权清空页面。[同名导航、撤权与双成员保存验收](status/reviews/2026-12-26-document-project-identity.md)

工单交接后，成员沿工单关系进入文档。版本历史和最近活动在对比时重读正文及写权限，保存冲突保留草稿供手动合并。保存结果未知时保留原输入和基线，精确重试分别核对原操作版本与当前正文。[双角色版本回查与冲突验收](status/reviews/2026-12-14-ticket-document-handoff.md#双角色交接) · [保存回执丢失与精确重试](status/reviews/2026-12-14-document-save-receipt.md#双角色复验)

恢复遇到版本冲突时保留所选历史版，读到新正文后再由成员确认。精确重试保留原恢复来源，历史和活动均可回查。保存或恢复已确认但最新正文未读回时，页面标明上次读取的版本。读回版本不得低于回执版本，也不得低于本页读过的最高正文版本，达标后再按当前写权开放编辑和恢复。[并发恢复](status/reviews/2026-12-14-document-restore-conflict.md#双角色复验) · [恢复回执与正文读回](status/reviews/2026-12-14-document-restore-receipt.md#双角色复验)

服务端权威 Markdown、显式保存、revision 冲突与恢复保持。自动化和隔离浏览器、原生中文 IME、普通成员独立持续使用分别验收；不由最小 Document 通过推定 CRDT 或离线协作完成。

<a id="delivery-integration"></a>

## 交付集成

目标：将可信构建和外部已完成部署事实接入研发上下文。拥有 Jenkins 输入、持续采集 / 发送、CI Run 来源及显式 staging 记录；不执行 production、不将构建成功当部署，也不由 Component 共属推导某 Ticket 已交付。

| 子专题与原合同 | 阶段 / 切片与验收来源 | 协同 |
| --- | --- | --- |
| [受认证 Jenkins 适配：ADR-0030](adr/0030-authenticated-jenkins-delivery-adapter.md)、[staging 记录：ADR-0031](adr/0031-session-scoped-staging-deployment-recording.md) | M0.5 / M3。按当前权限登记。来源失权清空草稿和本地重试材料，未知结果仅手动重试原请求。[表单恢复](status/reviews/2026-12-26-staging-recovery.md) · [来源撤权](status/reviews/2026-12-09-staging-target-source-access.md) · [提交恢复](status/reviews/2026-12-09-staging-submission-recovery.md) | 身份、研发上下文 |
| [组件 / 环境配置与授权：ADR-0032](adr/0032-component-environment-configuration-and-authorization.md) | 重授换代，核权后仅手动重试原请求。[授权恢复](status/reviews/2026-12-26-environment-authorization.md) · [组件目录](status/reviews/2026-12-26-member-discovery.md) | 身份与管理 |
| [环境部署历史：ADR-0064](adr/0064-staging-environment-deployment-history.md) | 切回时核权并重读原页。单独撤销记录权仍可查部署与构建。[同名区分与详情恢复](status/reviews/2026-12-26-deployment-recovery.md) · [技术验收](status/reviews/2026-11-29-staging-environment-deployment-history.md) · [历史分页恢复](status/reviews/2026-12-09-environment-deployment-history-retry.md) | Environment、CI Run、Deployment |
| [持久终态发送：ADR-0035](adr/0035-durable-jenkins-terminal-delivery.md) | A / B 与双边清理分别留证；[采集记录](status/reviews/2026-10-09-jenkins-collector.md)、[清理记录](status/reviews/2026-10-09-jenkins-cleanup.md) | 外部 controller、持久目录 |
| [checkout 来源：ADR-0037](adr/0037-ci-run-repository-checkout-provenance.md) | A 接收 / 发现与 B 真实采集分开；[原证据](status/reviews/2026-10-13-checkout-provenance.md) | Repository、后续 Ticket 具体交付关系 |
| [插件系统](architecture/plugin-system.md) | M6 的 Host API / SDK / 扩展范围；不因已有 Jenkins 切片进入通用市场 | 所有受控接入 |

交付整链恢复时按[当前依赖与暂缓条件](status/current.md#交付链保留完成线与恢复顺序)执行；离线 collector 和清理证据不代签原生 Linux 真实持续采集，合成签名输入不代签真实 SCM。

<a id="product-delivery"></a>

## 运行与产品交付

目标：让用户通过可维护的正式入口使用、恢复及迁移自己的实例。拥有部署、升级、备份、数据迁移、支持准备及共享客户端交付；不将技术准备解释为外部试用许可或生产能力。

| 子专题与原合同 | 阶段 / 切片与验收来源 | 协同 |
| --- | --- | --- |
| [schema readiness：ADR-0024](adr/0024-read-only-schema-readiness.md)、[升级失败恢复：ADR-0043](adr/0043-single-host-upgrade-failure-recovery.md) | M1；U01–U28 沿合同，结果见[隔离演练](status/reviews/2026-10-24-upgrade-failure-recovery.md)，独立操作者 U27 单列 | 身份、数据库与工件 |
| [数据库身份拆分：ADR-0051](adr/0051-single-host-database-roles.md) | M1；专用 PostgreSQL 17 Compose 的角色准备、旧实例切换与独立恢复目标见[运维手册](../deploy/database-roles.md) | readiness、备份、审计与权限 |
| [Project 上下文包：ADR-0044](adr/0044-portable-project-context-package.md) | M1 数据迁移首片；[实际结果](status/reviews/2026-10-24-portable-context-package.md)与[有界补验](status/reviews/2026-10-28-context-package-supplement.md) | 全部对象、当前权限与历史身份 |
| [支持准备](trial-support.md)、[评估授权待决事项](evaluation-authorization-decisions.md) | 原 8 项准入及 E01–E12；技术、有效授权、持续使用分别判断 | Golden Path、运维 |
| [工作台与 Document 代表页](design/workbench-v1.md)、[客户端连接方向](architecture/client-server-connection-plan.md) | Web 既有交付与 M7 后续客户端分开；[视觉证据](status/reviews/2026-09-26-workbench-ui.md) | 所有产品页面 |

单 Project 迁移不代表 Workspace 全量迁移，恢复演练不代表生产容量；官方端点、Flutter 与更广离线能力保持原门槛。

<a id="golden-path"></a>

## Golden Path：跨能力整合验收

[Golden Path](golden-path.md)是 M0.5 的跨能力整合目标，不另维护一套功能任务状态。讨论 → 决策 → 工单 → Document / 研发对象 → 可信构建 → 外部 staging 事实 → 关系追溯与恢复，分别由上述能力合同承接。原故事、范围与验收标准不变。

| 整合责任 | 正式来源 |
| --- | --- |
| 产品价值、演示路径与持续使用观察 | [Golden Path 目的与验收](golden-path.md#验收标准) |
| 有限 Web 协作批次的范围、技术与使用出口 | [有限检查点](golden-path.md#finite-web-closeout) · [重进后从文档回查原讨论及失权验收](status/reviews/2026-12-14-document-source-reentry.md)。完整 Golden Path 门槛保持 |
| 阶段范围和完整退出 | [M0–M7 路线图](roadmap.md) |
| 当前成熟度、阻塞与下一切片 | [当前状态](status/current.md) |
| 已发生的实现与验证 | 各子专题对应 status/reviews；历史状态不提供新授权 |

单个切片通过不能宣布整条 Golden Path、整个 M1 或真实团队持续使用通过。维护规则见[文档治理](governance/documentation-governance.md#planning-hierarchy)。
