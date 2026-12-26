---
maintenance: living
---

# RadishNexus 当前状态

## 接下来的事项

- **优先处理 Web 越权展示、草稿丢失、重复写入和主流程故障。** 分页专项已收尾。[双浏览器 Session 清理](reviews/2026-12-20-session-expiry-cleanup.md) · [消息工单恢复](reviews/2026-12-14-message-recovery-and-handoff.md#消息工单恢复)
- **「我的工单」承接指派。** 已验[双角色交接](reviews/2026-12-14-message-recovery-and-handoff.md#双角色工单交接)及回执丢失后的交错重试。漏接、重复或过期再评审[指派行动项](../topics.md#assignment-attention)。
- **停止线。** 无新故障证据暂不扩展提醒、通用 Timeline、完整聊天或生产容量。真人持续使用与独立操作者观察分别判断。
- **只读复核执行讨论的同题选择、确认及重试。**

## 近期交付摘要

| 日期 | 主要进展 | 详细证据 |
| --- | --- | --- |
| 2026-12-26 | `7bf6e3f` 待办、`e54b957` 工单详情、`c92290f` 决策列表、`6c46cb4` 详情、`848827f` 讨论、`22303ae` 频道、`8d5232d` 文档显示项目 key | [待办](reviews/2026-12-26-my-ticket-project-key.md) · [工单详情](reviews/2026-12-26-ticket-project-identity.md) · [列表](reviews/2026-12-26-project-decision-heading.md) · [决策](reviews/2026-12-26-decision-project-identity.md) · [讨论](reviews/2026-12-26-thread-project-identity.md) · [频道](reviews/2026-12-26-channel-project-identity.md) · [文档](reviews/2026-12-26-document-project-identity.md) |
| 2026-12-26 | `0e08e3f` 工作台、配置与工单区分同名项目 | [ADR-0067](../adr/0067-project-discovery-key.md) · [验收](reviews/2026-12-26-project-discovery-key.md) |
| 2026-12-26 | [讨论追溯与撤权](reviews/2026-12-26-thread-delivery.md)已验 | [目录 `d1deb45`](reviews/2026-12-26-member-discovery.md) [仓库 `f254eb5`](reviews/2026-12-26-repository-access.md) [工单组件 `2abdd3b`](reviews/2026-12-26-ticket-components.md) [构建 `1b04c0d`](reviews/2026-12-26-ticket-ci-runs.md) [表单 `2d05e4d`](reviews/2026-12-26-staging-recovery.md) [授权 `0d572a6`](reviews/2026-12-26-environment-authorization.md) [部署 `b9abc2d`](reviews/2026-12-26-deployment-recovery.md) |
| 2026-12-26 | `beca2ab` 032 补齐 Initiative 事件归属，已验双角色、冲突重试与空库恢复 | [双角色验收](reviews/2026-12-26-initiative-https.md) · [ADR-0066](../adr/0066-initiative-minimum-metadata-and-discovery.md) |
| 2026-12-20 | 接通 Initiative 读取、owner 写入及备份清单 | [首片实施](reviews/2026-12-20-initiative-first-slice.md) |
| 2026-12-20 | `cdd4468` Workspace owner 责任 Team 目录、分页重试与会话清理 | [目录验收](reviews/2026-12-20-team-directory.md) |
| 2026-12-20 | 双浏览器复核 Session 清理、指派重试、403 / 409 重读、Thread 取消与 CSRF | [Session 失效状态清理](reviews/2026-12-20-session-expiry-cleanup.md) |
| 2026-12-20 | 复核代码、ADR、状态与架构图 | [日终收口](reviews/2026-12-20-daily-closeout.md) |
| 2026-12-14 | 消息工单分页恢复收尾；双合成成员完成讨论 → 决策 → 指派 → 文档修订 → 结单及替代后来源回查；文档保存/恢复与决策复核精确重试及撤权已验 | [当日提交与验收](reviews/2026-12-14-daily-closeout.md#提交回顾) · [验证范围与待观察项](reviews/2026-12-14-daily-closeout.md#验证范围与待观察项) |
| 2026-12-10 | 工作台、协作关系、工单 Activity、候选与标签管理、文档列表与历史补齐失败页恢复入口；详情按路由分包，主 JS 降至 476.69 kB | [当日提交与技术验收](reviews/2026-12-10-daily-closeout.md#提交回顾) · [分页与分包验收](reviews/2026-12-10-daily-closeout.md#验证范围) |
| 2026-12-09 | 详情列表与执行讨论选择器可重试。staging 来源失权清理与精确重试已验 | [当日提交与验收](reviews/2026-12-09-daily-closeout.md) |
| 2026-12-06 | 讨论查工单、决策复核与构建部署追溯，关联与环境选择恢复已验 | [当日验收](reviews/2026-12-06-daily-closeout.md) |
| 2026-11-29 | staging 环境查已有部署、组件/代码库查来源构建、活动回查来源/版本及文档写入口按权展示 | [当日回顾](reviews/2026-11-29-daily-closeout.md) |
| 2026-11-23 | 工单 Activity 分页、频道/讨论/原消息导航、决策状态筛选与替代候选、复核证据/执行讨论选择（九笔提交） | [当日提交与技术验证](reviews/2026-11-23-daily-closeout.md) |
| 2026-11-15 | 工单截止日期、消息转工单与执行讨论、分类查找、ADR-0056 工单构建关联及固定候选 `1036b21` 本机 Web 验收 | [11 月 15 日提交回顾](reviews/2026-11-15-daily-closeout.md) |

整体目标与阶段范围见[路线图](../roadmap.md)，能力归属与任务 / 验收来源见[专题地图](../topics.md)。完整历史流水保留于[原状态快照](history/planning-structure-2026-11-01.md)，不恢复旧运行授权。2026-11-14 已停用 Pencil，后续代表设计见[视觉方向](../design/visual-direction.md)。

## 当前阶段

M0.5 Golden Path / M1 Web 平台基础纵向原型。正式 Go、PostgreSQL 和 React Web 已建立若干真实业务切片；完整 Golden Path、普通成员独立操作及真实团队持续使用尚未整体验收。Decision 最小拒绝（[ADR-0048](../adr/0048-decision-lifecycle-and-rejection.md)）、最小替代（[ADR-0049](../adr/0049-decision-supersession.md)）与人工复核（[ADR-0050](../adr/0050-decision-manual-review.md)）已接通 Go、PostgreSQL 与 Web 并完成分层验收。

当前以 **Web 功能开发** 为主。固定候选 `1036b21` 已在本机 OrbStack 合成环境通过有限 Web 协作技术验收，开发批次由 Agent 自行验证。书面授权专业复核挂起，授权未签发，试用保持关闭。完整 Golden Path、M1、M4 和生产准备分别沿原门槛判断。[候选实测和预演](reviews/2026-11-10-web-candidate-1036b21.md#2026-11-15-合成账号预演) · [路线图](../roadmap.md#推进原则)

### 已确认待实施的客户端方向

2026-10-12 已确认[客户端连接规划](../architecture/client-server-connection-plan.md)与 [ADR-0036](../adr/0036-official-client-instance-connection.md)：同一官方安装包运行时选择官方端点或用户自部署后端，无需重新编译。官方端点与 Flutter 选择能力尚未交付，当前 Web Golden Path / M1 和已有停止线继续有效。

## 完成线与成熟度

| 能力主线 | 当前基线与未关闭范围 | 正式来源 |
| --- | --- | --- |
| 身份与管理 | 本地账户、邀请、初始化、恢复、owner / 成员管理交接已有技术证据；真实 OIDC / Radish 联调与团队持续使用仍未验收 | [身份专题](../topics.md#identity) |
| 沟通与决策 | 频道、讨论和决策显示项目 key。可查讨论与原消息，按状态筛决策。支持提案、接受、拒绝、单链替代和人工复核。替代保留原执行依据，复核证据逐条核权，回执丢失可原页核验 | [沟通与决策专题](../topics.md#communication-decisions) |
| 工单与上下文 | 成员可查 Initiative，owner 管理目标。决策或消息建单，来源按权显示。列表、看板、待办及消息关联工单可恢复失败页。已接入负责人、状态、优先级、截止日期和分类。工单可关联讨论、组件和 CI Run，从讨论可追溯构建与 staging 部署 | [工单与上下文专题](../topics.md#tickets-context) |
| 文档协作 | 项目 key、文档 ID 区分同题。列表与历史可翻页重试。切回先核权，失权清空。冲突重读后再确认，回执未知可精确重试。原生中文 IME 与持续使用待验 | [文档专题](../topics.md#documents) |
| 交付集成 | 已验终态收发、checkout、staging 授权与部署追溯、组件仓库互查。ADR-0035 B / 0037 B 暂缓 | [交付专题](../topics.md#delivery-integration) |
| 运行与产品交付 | Web、自部署、升级恢复、单 Project 上下文包及补验已有指定环境证据；U27、生产容量、更广迁移、有效试用授权与独立持续使用未闭合 | [运行交付专题](../topics.md#product-delivery) |

内部契约、正式入口 / 浏览器、普通用户独立操作与持续使用分别判断。原逐切片矩阵保留于[历史快照](history/planning-structure-2026-11-01.md#完成线与成熟度)，原验收记录仍限定其版本、环境及范围。

## 已确认缺口

[9 月 5 日审阅](reviews/2026-09-05-project-review.md)后，9 月 10 日按 [ADR-0022](../adr/0022-transactional-activity-and-incoming-relations.md) 接通 [Activity 更新及反向发现](reviews/2026-09-10-activity-relations.md)。

1. **升级运维**：只读 schema readiness（[ADR-0024](../adr/0024-read-only-schema-readiness.md)）与单机停机升级失败恢复（[ADR-0043](../adr/0043-single-host-upgrade-failure-recovery.md)）已完成手册与隔离演练（[记录](reviews/2026-10-24-upgrade-failure-recovery.md)）；独立操作者复验已暂缓，跨 schema 兼容窗口与生产编排仍待建立。
2. **使用入口**：首页、Team / Project / Channel 创建、首次初始化、owner / Project admin 交接与成员生命周期已接通；其他对象列表仍缺，Document 原生 IME 复核与真实外部交付链独立推进。
3. **关系与时间线范围**：Thread、Decision、Ticket 已接入关系分页与 schema 030 入向索引，Ticket Activity 已分页，Thread “执行与交付”支持三类来源追溯构建与 staging（[ADR-0057 技术验收](reviews/2026-11-15-thread-delivery-trace.md)）；其余 Nexus View 时间线仍沿各自合同。
4. **证据边界**：自动化、真实数据库与隔离浏览器证明局部闭环；Document 剩余人工复核、真实交付链、完整 Golden Path 与真实团队持续使用仍分别验收。

## 近期执行顺序与暂缓项

2026-11-23 确认按路线图推进 Web，按风险做自动化及合成账号浏览器验证。[原顺位](reviews/2026-11-10-planning-closeout.md)。

<a id="resume-conditions"></a>

### 暂缓项与恢复条件

真人观察和真人实测暂缓，待产品能力对标参考项目后再由所有者决定是否开展。条件就绪后仍须所有者确认执行范围；无新增证据前，“暂缓 / 未验收”状态不变。

| 项目与当前状态 | 恢复条件及协调角色 | 影响与验收来源 |
| --- | --- | --- |
| 独立成员观察、R08：暂缓 | 所有者决定开展后，落实参与者、任务与观察窗口；维护者完成准入准备，成员从正常入口独立操作 | 独立使用与产品价值未验证。[ADR-0050 R08](../adr/0050-decision-manual-review.md#验收矩阵) · [使用观察](../golden-path.md#从演示到持续使用) |
| 书面授权专业复核：挂起 | 所有者确认恢复后落实复核人，并提供实际主体、候选、用途、期限和取回范围 | T02 待确认，书面授权未签发，试用关闭。[评估授权待决矩阵](../evaluation-authorization-decisions.md#待决矩阵) |
| U27 独立运维走查：暂缓 | 所有者决定开展后，部署负责人落实另一操作者、目标环境、匹配工件、数据取舍与演练范围并确认授权 | 独立运维未验收。[原矩阵](../adr/0043-single-host-upgrade-failure-recovery.md) |
| 原生中文 IME 真人实测：暂缓 | 所有者决定开展后，维护者与所有者落实输入法、浏览器、操作者与正式 Document 场景 | 中文文档组合输入体验未验收。[原缺口](reviews/2026-09-26-markdown-document.md) |
| ADR-0035 B / 0037 B 与真实交付整链：暂缓 | 部署负责人落实原生 Linux 持久目录、真实 Jenkins / SCM、受控凭据、重启/挂载与双边清理范围并获授权 | 不阻塞有限 Web 批次，继续阻塞完整交付链结论；Ticket / CI Run 人工关联已由 ADR-0056 接通 |

已完成的负责人、优先级及上下文迁移补验沿[原记录](reviews/2026-10-28-daily-closeout.md)转入有界观察；单宿主身份拆分沿 [ADR-0051](../adr/0051-single-host-database-roles.md) 与[隔离证据](reviews/2026-11-08-single-host-database-roles.md)复用。真实团队持续使用、生产容量、完整聊天、CRDT、Flutter、通用插件平台与更广迁移保持原阶段门槛。

### 交付链保留完成线与恢复顺序

Ticket / Component 人工关联（ADR-0034）与 [ADR-0035 A](../adr/0035-durable-jenkins-terminal-delivery.md) 单 source / 单 worker 持久发送已完成。交付链恢复时的依赖与未完成项如下，不改变当前执行顺位：

1. **来源接收与发现**：[ADR-0037](../adr/0037-ci-run-repository-checkout-provenance.md) A 已实施（[原实施记录](reviews/2026-10-13-checkout-provenance.md)），Ticket 已可人工关联 CI Run 并读已有 staging（[ADR-0056](../adr/0056-ticket-ci-run-traceability.md)）；真实 checkout 采集 B 暂缓。
2. **ADR-0035 B：真实终态采集验收（暂缓）**：独立 controller 与双边清理具离线证据，原生 Linux 重启 / 挂载验收暂缓，见[采集记录](reviews/2026-10-09-jenkins-collector.md)与[清理记录](reviews/2026-10-09-jenkins-cleanup.md)。
3. **真实整链验收**：正式新配置对象 → 真实 Jenkins → 浏览器记录已完成外部 staging → 撤权阻止新记录且历史按当前权限可读。

## Document 实施边界

M0.5 / M1 采用服务端权威 Markdown、显式保存与 revision 冲突控制，不引入 CRDT（[ADR-0021](../adr/0021-document-editor-and-collaboration-foundation.md)、[ADR-0028](../adr/0028-minimal-markdown-document.md)、[ADR-0065](../adr/0065-document-write-capabilities.md)）。正式实现固定 `goldmark v1.8.6`，实现与端点见 [server](../../server/README.md#最小-markdown-document) 和 [Web](../../web/README.md#最小-markdown-document)，检查局限见[实施记录](reviews/2026-09-26-markdown-document.md)。原生 IME 人工复核已暂缓；Tiptap / ProseMirror 与 Yjs 延后，重启须重新评审依赖与授权。

## 停止线

- 不把内部 service、静态 fixture、手工投影重建或一次浏览器验收描述成完整产品闭环。
- 引用、反向关系、旧 membership、客户端角色和订阅状态都不授予权限；新入口继续复用既有当前权限与不可发现性。
- SSE replay 不作权威存储，写 command 继续使用短请求；不引入隐藏 polling fallback、多副本 fan-out、独立消息中间件或新的实时 transport。
- 近期不横向补齐完整聊天 UI、附件、表情、复杂搜索、未读与通知；Document 沿 ADR-0028 / 0065 推进，正式富文本、CRDT 与实时协同未授权。
- 不启动 Flutter、微服务拆分、插件市场、通用多语言 SDK、完整软件目录或完整离线文档。
- CI Run 成功不触发 Deployment；本阶段只记录外部已完成 staging 终态，不执行 production、审批或回滚，不自动确认 AI 草案。
- 文档顺序调整不授予依赖安装、长驻服务、系统配置、提交、push、PR、发布、部署或外发消息权限。

## 开放问题

- 其他对象的关系分页、查询容量与跨对象 Timeline（核心对象入向索引见 ADR-0058，事务 Activity 见 ADR-0022）；
- 其他协作对象发现与超出 ADR-0041 / 0042 / 0045 的应急入口；
- Document 正式页面原生中文 IME 与持续使用证据、正式富文本 / CRDT、受控脱敏与可移植导出；
- Jenkins 持续终态采集与业务实例配置、持久来源管理 / 安全审计、真实 checkout 采集与其余交付关系；
- PostgreSQL 支持矩阵、schema 兼容窗口、forward repair、其他部署拓扑的数据库权限与容量基线；
- 人工复核的独立使用证据，以及后续 `review_at` 与触发模型；
- 安全 Audit、消息 / 事件 / receipt 的保留和受控脱敏边界；
- `.nexus` 版本化格式、脱敏与导入映射；免费评估路径及授权签发 / 撤销规则；
- 后续插件运行方式、SDK / 插件许可证与搜索边界；OIDC 关联目标已由 ADR-0023 冻结，真实 provider 与 Radish 联调延至未来独立切片。

## 证据与历史

近期与历史收尾索引：[2026-12-20 Session 失效状态清理](reviews/2026-12-20-session-expiry-cleanup.md) · [2026-12-14 消息工单与双角色交接](reviews/2026-12-14-message-recovery-and-handoff.md) · [2026-12-10 收尾](reviews/2026-12-10-daily-closeout.md) · [有限 Web 候选](reviews/2026-11-10-web-candidate-1036b21.md) · [2026-11-10 规划收口](reviews/2026-11-10-planning-closeout.md) · [2026-11-08 收尾](reviews/2026-11-08-daily-closeout.md) · [2026-11-02 收尾](reviews/2026-11-02-daily-closeout.md)（含[替代实施](reviews/2026-11-02-decision-supersession.md)、[替代设计](reviews/2026-11-02-decision-supersession-design.md)、[拒绝实施](reviews/2026-11-02-decision-rejection.md)、[生命周期设计](reviews/2026-11-02-decision-lifecycle-design.md)） · [2026-10-28 收尾](reviews/2026-10-28-daily-closeout.md) · [规划整理记录](reviews/2026-11-01-planning-alignment.md) · [原状态快照](history/planning-structure-2026-11-01.md#证据与历史) · [2026-09-03 快照](history/2026-09-03-status.md)。

以下旧标题锚点紧凑保留以兼容历史跳转，不再提供当前排期：

- <a id="本轮完成成员生命周期与管理交接"></a>[成员生命周期与管理交接](history/planning-structure-2026-11-01.md#本轮完成成员生命周期与管理交接)
- <a id="本轮完成首片结构化导出与新实例导入"></a>[首片结构化导出与新实例导入](history/planning-structure-2026-11-01.md#本轮完成首片结构化导出与新实例导入)
- <a id="本轮实施单机升级失败恢复试用条件仍待确认"></a>[单机升级失败恢复](history/planning-structure-2026-11-01.md#本轮实施单机升级失败恢复试用条件仍待确认)
- <a id="本轮完成workspace-owner-主动交接"></a>[Workspace owner 主动交接](history/planning-structure-2026-11-01.md#本轮完成workspace-owner-主动交接)
- <a id="本轮完成自部署本地账户受控恢复"></a>[自部署本地账户受控恢复](history/planning-structure-2026-11-01.md#本轮完成自部署本地账户受控恢复)
- <a id="本轮完成project-决策只读发现"></a>[Project 决策只读发现](history/planning-structure-2026-11-01.md#本轮完成project-决策只读发现)
- <a id="本轮完成project-工单只读发现"></a>[Project 工单只读发现](history/planning-structure-2026-11-01.md#本轮完成project-工单只读发现)
- <a id="本轮完成ticket-最小状态流转"></a>[Ticket 最小状态流转](history/planning-structure-2026-11-01.md#本轮完成ticket-最小状态流转)
- <a id="checkout-来源切片-a2026-10-13"></a>[Checkout 来源切片 A（2026-10-13）](history/planning-structure-2026-11-01.md#checkout-来源切片-a2026-10-13)
- <a id="本轮补验与设计2026-10-28"></a>[本轮补验与设计（2026-10-28）](history/planning-structure-2026-11-01.md#本轮补验与设计2026-10-28)
- <a id="本轮完成ticket-最小负责人"></a>[Ticket 最小负责人](history/planning-structure-2026-11-01.md#本轮完成ticket-最小负责人)
- <a id="本轮完成ticket-最小优先级与筛选"></a>[Ticket 最小优先级与筛选](history/planning-structure-2026-11-01.md#本轮完成ticket-最小优先级与筛选)
- <a id="本日收尾2026-10-28"></a>[本日收尾（2026-10-28）](history/planning-structure-2026-11-01.md#本日收尾2026-10-28)
- <a id="历史收尾2026-10-24"></a>[历史收尾（2026-10-24）](history/planning-structure-2026-11-01.md#历史收尾2026-10-24)
- <a id="本轮完成ticket-与-component-人工关联"></a>[Ticket 与 Component 人工关联](history/planning-structure-2026-11-01.md#本轮完成ticket-与-component-人工关联)
- <a id="本轮完成repository-映射与-component-关联"></a>[Repository 映射与 Component 关联](history/planning-structure-2026-11-01.md#本轮完成repository-映射与-component-关联)
- <a id="本轮完成最小配置与环境授权"></a>[最小配置与环境授权](history/planning-structure-2026-11-01.md#本轮完成最小配置与环境授权)
- <a id="本轮完成ci-runjenkins-与-staging-记录"></a>[CI Run、Jenkins 与 staging 记录](history/planning-structure-2026-11-01.md#本轮完成ci-runjenkins-与-staging-记录)
- <a id="本轮完成最小-markdown-document"></a>[最小 Markdown Document](history/planning-structure-2026-11-01.md#本轮完成最小-markdown-document)
- <a id="本轮完成基础配置与首次访问初始化"></a>[基础配置与首次访问初始化](history/planning-structure-2026-11-01.md#本轮完成基础配置与首次访问初始化)
