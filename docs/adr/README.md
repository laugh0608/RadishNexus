---
maintenance: living
---

# 架构决策记录（ADR）

ADR 记录会长期影响多个模块、协作方式或安全边界的工程取舍。产品已确认事项仍以[决策基线](../decision-baseline.md)为准；ADR 负责解释工程层面的背景、选项和后果。

## 索引

| 编号 | 状态 | 决策 |
| --- | --- | --- |
| [ADR-0001](0001-branch-and-pr-governance.md) | 已替代 | 分支与 PR 治理 |
| [ADR-0002](0002-stable-entity-reference-and-event-projection.md) | 已接受 | 稳定实体引用与事件投影边界 |
| [ADR-0003](0003-go-service-foundation.md) | 已接受 | Go 服务端基础栈与数据访问 |
| [ADR-0004](0004-project-scoped-collaboration-permissions.md) | 已接受 | Project 作用域下的协作对象与权限 |
| [ADR-0005](0005-forward-only-postgresql-migrations.md) | 已接受 | Forward-only PostgreSQL migration runner |
| [ADR-0006](0006-verified-jenkins-delivery-and-ci-run.md) | 已接受 | 已验证 Jenkins delivery 与 CI Run 原子记录 |
| [ADR-0007](0007-component-scoped-ci-run-read.md) | 已接受 | Component 作用域下的 CI Run 读取 |
| [ADR-0008](0008-dev-first-development-governance.md) | 已接受 | `dev` 优先的单维护者开发拓扑 |
| [ADR-0009](0009-explicit-staging-deployment.md) | 已接受 | 显式 staging Deployment 与环境级授权 |
| [ADR-0010](0010-verified-postgresql-backup-and-restore.md) | 已接受 | 可验证 PostgreSQL 备份与全新实例恢复 |
| [ADR-0011](0011-workspace-scoped-deployment-read.md) | 已接受 | Workspace 作用域下的 Deployment 安全读取 |
| [ADR-0012](0012-local-identity-and-session-foundation.md) | 已接受 | 本地身份与服务端 Session 基线 |
| [ADR-0013](0013-public-authentication-transport.md) | 已接受 | 公共认证 Transport 与可信代理边界 |
| [ADR-0014](0014-session-scoped-deployment-nexus-view-transport.md) | 已接受 | Session 作用域下的 Deployment Nexus View Transport |
| [ADR-0015](0015-same-origin-authenticated-web-shell.md) | 已接受 | 同源 Authenticated Web Shell 与显式静态资源装配 |
| [ADR-0016](0016-minimal-docker-compose-self-hosting.md) | 已接受 | 最小 Docker Compose 自部署开发拓扑 |
| [ADR-0017](0017-channel-message-boundary-and-single-process-realtime.md) | 已接受 | Channel / Message 边界与单进程实时收发实验 |
| [ADR-0018](0018-session-scoped-channel-message-transport.md) | 已接受 | Session 作用域下的 Channel Message 短请求 Transport |
| [ADR-0019](0019-session-scoped-thread-decision-ticket-transport.md) | 已接受 | Session 作用域下的 Thread、Decision 与 Ticket 协作 Transport |
| [ADR-0020](0020-session-scoped-single-process-message-realtime.md) | 已接受 | Session 作用域下的单进程 Message 实时增量 |
| [ADR-0021](0021-document-editor-and-collaboration-foundation.md) | 已接受 | Document 正文、编辑器与协同分层 |
| [ADR-0022](0022-transactional-activity-and-incoming-relations.md) | 已接受 | 事务内 Activity 更新与协作对象反向关系 |
| [ADR-0023](0023-local-account-and-radish-oidc-login.md) | 已接受 | 本地账户、邮箱迁移与 Radish OIDC 联合登录 |
| [ADR-0024](0024-read-only-schema-readiness.md) | 已接受 | 只读 schema readiness 与精确 migration 兼容性 |
| [ADR-0025](0025-project-and-channel-discovery.md) | 已接受 | Project 与 Channel 最小发现入口 |
| [ADR-0026](0026-foundation-configuration-and-membership.md) | 已接受 | 基础对象创建与首批成员配置 |
| [ADR-0027](0027-first-visit-administrator-setup.md) | 已接受 | 部署后首次访问创建管理员 |
| [ADR-0028](0028-minimal-markdown-document.md) | 已接受 | 最小 Markdown Document 与不可变版本 |
| [ADR-0029](0029-session-scoped-ci-run-nexus-view.md) | 已接受 | Session 作用域下的 CI Run Nexus View |
| [ADR-0030](0030-authenticated-jenkins-delivery-adapter.md) | 已接受 | 受控 Jenkins 终态 delivery adapter |
| [ADR-0031](0031-session-scoped-staging-deployment-recording.md) | 已接受 | Session 作用域下的 staging Deployment 显式记录 |
| [ADR-0032](0032-component-environment-configuration-and-authorization.md) | 已接受 | Component、Environment 最小配置与环境授权管理 |
| [ADR-0033](0033-repository-mapping-and-component-relations.md) | 已接受 | Repository 最小映射与 Component 关联 |
| [ADR-0034](0034-ticket-component-relations.md) | 已接受 | Ticket 与 Component 的人工关联 |
| [ADR-0035](0035-durable-jenkins-terminal-delivery.md) | A 已实现；B 采集与显式清理代码已具备，真实验收未完成 | Jenkins 终态快照的持久交付与漏采恢复 |
| [ADR-0036](0036-official-client-instance-connection.md) | 规划已接受；尚未实施 | 同一官方客户端连接官方与自部署实例 |
| [ADR-0037](0037-ci-run-repository-checkout-provenance.md) | 已接受；A 已实施，B 暂缓 | CI Run 的 Repository 与 checkout commit 来源 |
| [ADR-0038](0038-project-ticket-discovery.md) | 已接受 | Project 下的 Ticket 只读发现 |
| [ADR-0039](0039-ticket-status-transitions.md) | 已接受；已实施 | Ticket 最小状态流转 |
| [ADR-0040](0040-project-decision-discovery.md) | 已接受 | Project 下的 Decision 只读发现 |
| [ADR-0041](0041-controlled-local-account-recovery.md) | 已接受并实施 | 自部署本地账户受控恢复 |
| [ADR-0042](0042-workspace-owner-handoff.md) | 已接受并实施 | Workspace owner 主动交接 |
| [ADR-0043](0043-single-host-upgrade-failure-recovery.md) | 已接受；已实施，人工复验暂缓 | 单机停机升级与失败恢复 |
| [ADR-0044](0044-portable-project-context-package.md) | 已接受；首片隔离往返通过 | Project 结构化上下文导出与新实例导入 |
| [ADR-0045](0045-membership-lifecycle-and-management-handoff.md) | 已接受并实施 | 成员生命周期与管理交接 |
| [ADR-0046](0046-ticket-assignee.md) | 已接受并实施 | Ticket 最小负责人与历史迁移 |
| [ADR-0047](0047-ticket-priority-and-filtering.md) | 已接受；已实施 | Ticket 最小优先级与项目内筛选 |
| [ADR-0048](0048-decision-lifecycle-and-rejection.md) | 已接受并实施 | Decision 生命周期与最小拒绝切片 |
| [ADR-0049](0049-decision-supersession.md) | 已接受；已实施 | Decision 最小替代与历史兼容 |
| [ADR-0050](0050-decision-manual-review.md) | 已接受并实施 | Decision 最小人工复核 |
| [ADR-0051](0051-single-host-database-roles.md) | 已接受并实施 | 单宿主 PostgreSQL 身份拆分 |
| [ADR-0052](0052-workspace-my-tickets.md) | 已接受 | Workspace「我的工单」只读发现 |
| [ADR-0053](0053-ticket-due-date.md) | 已接受 | Ticket 最小截止日期 |
| [ADR-0054](0054-message-to-ticket-and-execution-discussion.md) | 已接受 | 消息转工单与执行讨论 |
| [ADR-0055](0055-ticket-classification-and-project-search.md) | 已接受 | 工单分类与项目内查找 |
| [ADR-0056](0056-ticket-ci-run-traceability.md) | 已接受 | 工单与构建的可追溯关联 |
| [ADR-0057](0057-thread-delivery-trace.md) | 已接受 | 从原讨论追踪工单、构建与部署 |
| [ADR-0058](0058-nexus-view-relation-pagination.md) | 已接受 | 核心 Nexus View 关系分页 |
| [ADR-0059](0059-ticket-activity-pagination.md) | 已接受 | Ticket Activity 历史分页 |
| [ADR-0060](0060-message-started-thread-lookup.md) | 已接受 | 从频道原消息找回讨论 |
| [ADR-0061](0061-channel-thread-discovery.md) | 已接受 | 频道内的可读讨论列表 |
| [ADR-0062](0062-thread-source-message-navigation.md) | 已接受 | 从讨论返回原消息及来源撤权 |
| [ADR-0063](0063-project-decision-status-filter.md) | 已接受 | 按状态浏览项目决策 |
| [ADR-0064](0064-staging-environment-deployment-history.md) | 已接受 | 从 staging 环境分页查阅已有部署 |
| [ADR-0065](0065-document-write-capabilities.md) | 已接受 | 工单与文档详情的文档写权限提示 |
| [ADR-0066](0066-initiative-minimum-metadata-and-discovery.md) | 已接受；首片已实施 | Initiative 最小元数据与 Workspace 发现 |
| [ADR-0067](0067-project-discovery-key.md) | 已接受 | 按需返回项目短标识以区分同名项目 |
| [ADR-0068](0068-project-decision-heading.md) | 已接受 | 在项目决策列表标题中显示项目短标识 |
| [ADR-0069](0069-my-ticket-project-key.md) | 已接受 | 「我的工单」按需返回所属项目短标识 |

## 新建规则

1. 复制以下结构，使用下一个四位编号；
2. 写清背景、决定、替代方案、后果和迁移；
3. 在本索引加入条目；
4. 接受后不要重写历史结论，改用新 ADR 标记 `Supersedes`。

建议结构：

```markdown
# ADR-NNNN：标题

状态：提议
日期：YYYY-MM-DD

## 背景
## 决定
## 替代方案
## 后果
## 迁移与验证
```
