# RadishNexus 文档

本目录保存 RadishNexus 的产品、架构、授权、治理和阶段真相。当前文档用于冻结已经确认的方向，避免后续讨论把“已决定事项”“当前建议”和“未来可能性”混为一谈。

## 推荐阅读顺序

1. [产品定义](product-definition.md)：说明项目服务谁、解决什么问题，以及明确不做什么。
2. [领域模型](domain-model.md)：定义 Project、Initiative、Component、Decision、Environment、EntityLink 等核心概念。
3. [Golden Path](golden-path.md)：定义最薄纵向原型、演示故事和验收标准。
4. [决策基线](decision-baseline.md)：记录已确认且不得静默漂移的决策。
5. [总体架构](architecture/overview.md)：说明技术栈、模块边界和部署形态。
6. [核心实体、授权与事件契约](architecture/core-contracts.md)：说明稳定引用、权限解析、Outbox 和 Activity 的 M0 契约基线。
7. [插件系统](architecture/plugin-system.md)：说明为什么做插件、哪些能力适合插件，以及停止线。
8. [许可与分发策略](licensing-strategy.md)：说明核心、SDK、插件和免费授权的边界。
9. [产品路线图](roadmap.md)：说明从 Web-first MVP 到 Flutter 客户端的推进顺序。
10. [当前状态](status/current.md)：唯一的当前阶段、下一步和开放问题入口。
11. [仓库治理](governance/README.md)：说明分支、PR、Ruleset、Agent 和文档协作规则。
12. [架构决策记录](adr/README.md)：解释长期工程与治理取舍及其后果。
13. [开发指南](development/README.md)：说明跨语言工程、测试、安全和兼容性标准。
14. [视觉方向与页面参考](design/visual-direction.md)：Radish 家族视觉来源、页面参考与[本机 Penpot 评审留档及恢复](design/visual-direction.md#penpot-评审留档与恢复)。
15. [工作台与 Document 代表页设计](design/workbench-v1.md)：Pen 原生设计源、桌面 / 手机预览、状态映射及静态检查边界。

客户端连接方向见[官方客户端与实例连接规划](architecture/client-server-connection-plan.md)及 [ADR-0036](adr/0036-official-client-instance-connection.md)：同一官方安装包运行时支持官方端点或用户自部署后端，无需重新编译，Web 保持各实例同源交付。

试用准备见[受控试用支持说明](trial-support.md)、[评估授权待决事项](evaluation-authorization-decisions.md)及 [ADR-0043：单机停机升级与失败恢复](adr/0043-single-host-upgrade-failure-recovery.md)。支持与授权仍为待确认设计；ADR-0043 已接受，执行见[运维手册](../deploy/upgrade-recovery.md)，实际结果与缺口见[2026-10-24 验收记录](status/reviews/2026-10-24-upgrade-failure-recovery.md)。技术实施不代表试用已开放或已授予运行权。

能力归属与任务 / 验收来源统一见[能力专题地图](topics.md)，连接原 M0–M7 阶段与 Golden Path 整合目标，不复制合同或当前进度。

## 文档职责

- 稳定产品定位只写在 `product-definition.md`。
- 稳定业务概念、关系语义和对象职责只写在 `domain-model.md`。
- Golden Path 的演示故事与验收标准只写在 `golden-path.md`。
- 已确认决策只写在 `decision-baseline.md`，修改时必须写明原因和日期。
- 架构原则写在 `architecture/`，实现细节应在真正开发后通过 ADR 补充。
- 稳定引用、授权解析、事件和投影的跨模块技术契约写在 `architecture/core-contracts.md`，其接受状态由对应 ADR 管理。
- 长期工程和治理取舍写在 `adr/`；已接受结论用新 ADR 替代，不静默重写历史。
- 分支、PR、Ruleset、Agent 和文档维护规则写在 `governance/`。
- 跨语言工程基线写在 `development/`；模块实现说明应随未来代码就近维护。
- 当前推进焦点只写在 `status/current.md`，其他文档不重复维护易过期进度。
- 已结束批次与状态快照归入 `status/history/`，结构性审阅证据归入 `status/reviews/`；标明日期、代码基线、验证范围和历史性质，不作为当前推进或授权依据。
- 根 `LICENSE` 是当前核心内容许可条款的优先真相源；许可策略文档不能替代正式许可证或单独书面授权。
- 根 [AGENTS.md](../AGENTS.md) 与 [CLAUDE.md](../CLAUDE.md) 是逐字一致的执行入口；详细理由仍以治理专题和 ADR 为准。

结构化迁移首片见 [ADR-0044](adr/0044-portable-project-context-package.md) 与[上下文迁移手册](../deploy/context-package.md)，其单 Project 范围不等于整个 Workspace 或研发上下文迁移。

成员生命周期、Project admin 与私密对象管理责任见 [ADR-0045](adr/0045-membership-lifecycle-and-management-handoff.md)；会话准入、再加入和内容隔离由同一合同约束。

## 状态与验证入口

- [架构与进度图](architecture/architecture-map.html)可在本地浏览器离线打开，按模块查找归属、上下游、阶段和验收依据。[同步规则](governance/documentation-governance.md#architecture-map)
- [当前状态](status/current.md)：能力成熟度、已确认缺口、近期顺序和停止线。
- [Web 协作闭环有限检查点](golden-path.md#finite-web-closeout)：本批范围、技术出口和独立使用判断，与完整 Golden Path 分开验收。
- [2026-12-14 复核回执丢失后由另一名成员替代决策](status/reviews/2026-12-14-decision-review-receipt.md)记录原请求重试、两个撤权时机及数据库提交确认丢失的验证。
- [2026-12-14 决策替代后回查复核历史](status/reviews/2026-12-14-decision-review-history.md)记录原版本、补充讨论撤权、旧响应延迟与活动重建的双角色验证。
- [2026-12-14 结单后替代决策与原执行依据回查](status/reviews/2026-12-14-decision-execution-history.md)记录从文档追溯新旧决策、分别撤销讨论读权及重建活动的结果。
- [2026-12-14 重新登录后从项目文档追溯原讨论](status/reviews/2026-12-14-document-source-reentry.md)记录两名合成成员从讨论到结单、重进回查和来源失权的手机与桌面验证。
- 2026-12-14 设计文档协作验收覆盖[工单交接与版本回查](status/reviews/2026-12-14-ticket-document-handoff.md)、[保存回执丢失后的精确重试](status/reviews/2026-12-14-document-save-receipt.md)、[并发恢复](status/reviews/2026-12-14-document-restore-conflict.md)和[恢复回执与正文读回](status/reviews/2026-12-14-document-restore-receipt.md)。
- [2026-12-14 消息工单与双角色交接验收](status/reviews/2026-12-14-message-recovery-and-handoff.md)记录分页恢复收尾、指派重试、来源隔离和结单回查。
- [2026-12-10 提交回顾与文档收尾](status/reviews/2026-12-10-daily-closeout.md)汇总 Web 分页与权限恢复、详情分包、架构图复核和下一步。
- [2026-11-15 提交回顾与文档收尾](status/reviews/2026-11-15-daily-closeout.md)汇总候选证据、ADR-0053 至 ADR-0058 的交付及 schema 030 文档核对。
- [2026-11-10 有限 Web 候选](status/reviews/2026-11-10-web-candidate-1036b21.md)：`1036b21` 源码差异、离线验证、工件登记与定向验收清单。
- [2026-11-10 规划收口](status/reviews/2026-11-10-planning-closeout.md)：有限批次、截止日期排期调整、暂缓恢复条件与文档验证。
- [2026-11-08 提交回顾与文档收尾](status/reviews/2026-11-08-daily-closeout.md)汇总 Decision 复核、单宿主运维身份、试用验收和工单入口的提交与证据。
- [2026-11-02 提交回顾与文档收尾](status/reviews/2026-11-02-daily-closeout.md)：当日拒绝、替代设计 / 实现三笔提交映射，代码与文档核对，以及复核设计接续。
- [2026-11-02 Decision 最小替代实施](status/reviews/2026-11-02-decision-supersession.md)：单链替代、双对象版本 / Activity、旧操作重试、v5 往返 / 恢复与正式 Web 验收。
- [2026-11-02 Decision 最小替代设计](status/reviews/2026-11-02-decision-supersession-design.md)：拒绝切片提交映射、替代 ADR 原提案、旧重试 / 执行来源兼容与当时待确认范围；后续确认与实施见上一记录。
- [2026-11-02 Decision 最小拒绝](status/reviews/2026-11-02-decision-rejection.md)：三状态读写、并发 / 重试、v4 历史与隔离浏览器验收。
- [2026-11-02 Decision 生命周期设计](status/reviews/2026-11-02-decision-lifecycle-design.md)：最小拒绝 ADR 的原设计、源码核对与确认边界；后续实施见上条记录。
- [2026-10-28 提交回顾与文档收尾](status/reviews/2026-10-28-daily-closeout.md)：四笔实现 / 修复的代码文档核对、验证边界与接续范围。
- [2026-10-28 Ticket 优先级与筛选](status/reviews/2026-10-28-ticket-priority.md)：schema 022、Activity 10、v3 历史、筛选分页与运行验证。
- [2026-10-28 Ticket 最小负责人](status/reviews/2026-10-28-ticket-assignee.md)：分配、候选、历史身份、v2 兼容与运行验证。
- [2026-10-28 负责人有界补验](status/reviews/2026-10-28-ticket-assignee-supplement.md)：固定并发顺序、同名确认、双标签与页面恢复。
- [2026-10-28 上下文迁移有界补验](status/reviews/2026-10-28-context-package-supplement.md)：边界修复、进程中断、移除关系与容量证据；后续负责人合同见 [ADR-0046](adr/0046-ticket-assignee.md)。
- [2026-10-24 提交回顾与文档收尾](status/reviews/2026-10-24-daily-closeout.md)：升级恢复、上下文迁移、成员生命周期三笔实现的源码核对及接续建议。
- [2026-10-24 成员生命周期与管理交接](status/reviews/2026-10-24-membership-lifecycle.md)：会话代次、私密管理、并发故障、恢复和浏览器证据。
- [2026-10-24 升级失败恢复](status/reviews/2026-10-24-upgrade-failure-recovery.md)：历史工件停写、失败诊断、空目标恢复及独立操作者缺口。
- [2026-10-24 Project 上下文迁移](status/reviews/2026-10-24-portable-context-package.md)：版本化包、历史来源、目标权限、独立往返与部分覆盖边界。
- [2026-10-18 提交回顾与文档收尾](status/reviews/2026-10-18-daily-closeout.md)：决策发现、账户恢复、owner 交接和试用准备设计的提交映射、源码文档核对与下一切片。
- [2026-10-18 Workspace owner 主动交接](status/reviews/2026-10-18-workspace-owner-handoff.md)：角色代次、邀请任期、历史查询、并发与旧工件恢复。
- [2026-10-18 本地账户受控恢复](status/reviews/2026-10-18-controlled-account-recovery.md)：独立 CLI、全账户 Session 撤销、审计与隔离恢复。
- [2026-10-18 Project 决策只读发现](status/reviews/2026-10-18-project-decision-discovery.md)：当前权限、稳定分页、来源隔离与浏览器恢复。
- [2026-10-13 提交回顾与文档收尾](status/reviews/2026-10-13-daily-closeout.md)：checkout 来源、工单发现与状态流转的提交映射、文档核对和接续建议。
- [2026-10-13 Ticket 最小状态流转](status/reviews/2026-10-13-ticket-status-transitions.md)：四状态、精确重试、升级恢复与权限验收。
- [2026-10-13 Project 工单只读发现](status/reviews/2026-10-13-project-ticket-discovery.md)：正式入口、分页、普通成员发现与撤权恢复。
- [2026-10-13 checkout 来源 A](status/reviews/2026-10-13-checkout-provenance.md)：来源接收、不可变关系与双向发现；真实采集 B 暂缓。
- [2026-10-09 提交回顾与文档收尾](status/reviews/2026-10-09-daily-closeout.md)：持久发送、可信采集与双边清理的提交映射、文档核对和次日接续建议。
- [2026-10-09 双边显式清理](status/reviews/2026-10-09-jenkins-cleanup.md)：双方确认、7 天保留、紧凑索引、进程中断与恢复；真实联调暂缓。
- [2026-10-09 可信 collector 代码与离线验证](status/reviews/2026-10-09-jenkins-collector.md)：周期补采、历史缺口、故障与交接契约；真实联调暂缓。
- [2026-10-09 浏览器补验与持久终态快照发送](status/reviews/2026-10-09-delivery-continuation.md)：Ticket / Component 撤权补验、ADR-0035 A 实现与恢复证据；B 后续见采集记录。
- [2026-10-06 提交回顾与文档收尾](status/reviews/2026-10-06-daily-closeout.md)：Repository / Component 与 Ticket / Component 两段人工关联、文档核对及次日接续建议。
- [2026-10-01 提交回顾与文档收尾](status/reviews/2026-10-01-daily-closeout.md)：依赖修复、阶段晋级、组件环境配置与授权管理，以及次日接续建议。
- [2026-09-26 提交回顾与文档收尾](status/reviews/2026-09-26-daily-closeout.md)：Document、工作台视觉、CI Run、Jenkins 与 staging 记录的提交映射和文档核对。
- [2026-09-10 提交回顾与文档收尾](status/reviews/2026-09-10-daily-closeout.md)：Activity、身份、readiness 与发现入口的提交映射和文档审阅结果。
- [2026-09-05 项目审阅](status/reviews/2026-09-05-project-review.md)：源码发现、建议与实际验证范围。
- [2026-09-03 状态快照](status/history/2026-09-03-status.md)：此前阶段事实及浏览器、数据库、部署和编辑器验收流水；旧计划不再生效。

正式产品完成线只看当前状态与对应验收证据；专题中的目标模型、候选技术与历史测试通过不自动表示公共入口、团队使用或生产能力已经完成。
