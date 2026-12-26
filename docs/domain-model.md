---
maintenance: normative
---

# RadishNexus 领域模型

状态：M0 领域基线，首批核心与沟通入口字段已冻结

基线日期为 2026-10-24。后续变更按相关 ADR 执行。

## 目标

本文件定义 RadishNexus 首期最重要的业务概念及其边界。目标不是建立一个抽象程度很高的“万能实体系统”，而是避免 `Project`、`Ticket` 和插件在实现过程中逐渐承担彼此冲突的职责。

领域模型优先服务于一个产品承诺：让团队能够从讨论追溯到决策、执行、代码、构建、部署和复盘，并明确知道每段上下文来自哪里、当前由谁负责、对谁可见。

## 顶层关系

```text
Workspace
├── Team
├── Project                 协作和权限边界
├── Initiative              有目标和结束条件的阶段性工作
└── Component               长期存在的软件资产
    ├── Repository          外部代码库映射
    ├── CI Run              一次构建或流水线运行
    ├── Environment         dev / staging / production
    └── Deployment          某版本进入某环境的事实

Channel / Conversation / Message
Ticket / Document / Decision
        │
        └── EntityLink ── 连接上述任意对象
```

这些关系不是严格的数据库父子树。一个 Initiative 可以涉及多个 Component，一个 Channel 也可以同时服务于 Initiative 和 Component；跨域关联统一使用 `EntityLink` 表达。

## M0 核心字段约定

本节冻结业务字段的含义，不冻结数据库列类型、索引、HTTP 表示或 ID 生成算法。具体稳定引用、授权和事件协议见已由 ADR-0002 接受的[核心实体、授权与事件契约](architecture/core-contracts.md)。

Project、Initiative、Component、Decision、Environment 和 EntityLink 共享以下字段：

| 字段 | 含义 |
| --- | --- |
| `id` | 对象类型内唯一、创建后不可变且不复用的稳定 ID |
| `workspace_id` | 对象所属 Workspace，创建后不可变 |
| `created_by` | 创建该对象的用户、系统、插件或导入主体 |
| `created_at` | 权威记录中的创建时间 |
| `updated_at` | 最近一次业务变化时间，不因读取或投影重建而变化 |

共同不变量：

- 名称、slug、外部 URL 和数据库行号都不是对象身份；重命名不能改变 `id`。
- 普通备份恢复必须保留 `id`；合并导入遇到冲突时必须显式映射，不能静默复用或改写关系。
- M0 不支持跨 Workspace 的 EntityLink。所有关系、事件和投影都必须能验证同一 `workspace_id`。
- `created_by` 表达来源主体，不等于该主体永久拥有读取或修改权限。
- 删除、归档和移除是不同语义。归档不删除历史，EntityLink 的移除也不删除其来源证据。

### 可移植上下文中的身份与事实

[ADR-0044](adr/0044-portable-project-context-package.md) 的结构化导入为目标对象、事件和历史作者生成新 ID，持久保存源引用与有界来源链；不按相同 ID、邮箱或名称自动认领。历史作者为 disabled account 与 suspended membership，不建凭据、不取得目标角色能力；备份恢复与跨实例导入是不同操作。

历史状态、原作者和发生时间属于来源声明；真实导入负责人及接纳时间单独记录。accepted Decision 或 Ticket done 不代表目标用户刚完成审批或部署。首片目标为空业务实例，新 Project 为 restricted，初始仅负责人获得显式 admin 与包内私密对象访问；后续成员通过正式授权加入，源 ACL 不自动迁移。

## 组织和工作边界

### Workspace

一个独立组织的最高数据、成员、配置和授权边界。任何实体、事件、搜索索引和插件数据都必须能够明确归属到一个 Workspace。

首期 Workspace membership 独立保存 `status: active / suspended / removed` 与 `role: owner / member`。`owner` 表示 Workspace 级管理责任，不自动授予 restricted Project、私密协作对象或 Environment Deployment 权限；这些能力仍由对应对象的显式授权决定。用户 Session 不固定 Workspace，业务请求选择 Workspace 后必须以当前 active membership、生命周期代次和会话准入起点重新解析权限。

身份模型按 [ADR-0023](adr/0023-local-account-and-radish-oidc-login.md) 分离用户、账户状态、本地密码凭证与外部身份。正式本地凭证采用规范化邮箱，展示名独立；Radish OIDC 以 exact `(issuer, subject)` 关联本地用户，两种认证都进入 Nexus Session。旧登录名到邮箱使用管理员显式映射，不改变稳定用户 ID，不自动合并账户或继承上游权限。迁移与当前实现完成线分别见 ADR 和[当前状态](status/current.md)。

Workspace owner 主动交接按 [ADR-0042](adr/0042-workspace-owner-handoff.md) 由近期认证的当前 owner 明确确认，向同 Workspace 已有 active member 原子移交：接收人升为 owner，操作者降为 member，各自 `role_revision` 加一；其他 owner 和全部对象级权限不变。代次检查防止角色回转后的旧请求复用，邀请绑定创建者任期，旧任期邀请不会因重新接任而复活。操作者仍是有效成员时可查询本人的最小历史成功；该例外不开放其他配置审计或恢复管理权。此能力不包含应急接管；成员暂停、恢复、正式退出与再加入由 [ADR-0045](adr/0045-membership-lifecycle-and-management-handoff.md) 承接。

成员生命周期按 ADR-0045 区分临时暂停和正式退出。暂停保留协作角色与窄授权但阻断访问；恢复只启用尚存授权，要求目标重新认证。正式退出保留稳定身份与历史作者，清除 Project / Channel / Thread 授权；重新加入只可兑换绑定本人及退出代次的新邀请，从普通 member 和空显式授权开始。两种停权均撤销 Deployment 授权，恢复不自动重授。旧 Session 在本 Workspace 永久失效，其他 Workspace 不受影响。

正常退出、角色降级和管理交接不能留下无有效管理者的作用域；安全暂停可以暂时造成 Project / 私密对象失管，但不自动转交内容，且最后有效 Workspace owner 仍受保护。历史导入身份不进入选任、恢复或再邀请流程。Workspace owner 可管理成员状态，不能通过目录、审计或隐藏责任提示获得私密对象的 ID、名称、数量或正文。

首位管理员初始化按 [ADR-0027](adr/0027-first-visit-administrator-setup.md) 创建一个本地账户与 Workspace owner；网页凭部署者的一次性初始化码，CLI 使用既有运维入口，两者共享唯一事务锁。该流程不产生跨 Workspace 的超级权限，也不自动建立业务对象或 Session；任何账户已存在后不重新开放。

### Team

稳定的人员责任边界，用于成员管理、默认权限和软件资产所有权。首期可以只实现简单团队和成员关系，不建设复杂组织架构。

首批 Team 仅维护同 Workspace 的责任元数据，由 owner 显式创建；尚无 Team membership 或权限继承。Team 所有权不授予 Project 或私密对象访问权。

### Project

用于协作导航和权限管理的工作空间。Project 不是代码仓库、软件服务或一次性计划的同义词。

Project 可以承载频道、工单和文档，也可以关联 Initiative 与 Component。它存在的主要理由是为小团队提供一个容易理解的协作入口，而不是成为所有业务数据的万能父对象。

M0 最小字段：

| 字段 | 约束 |
| --- | --- |
| `key` | Workspace 内唯一的短标识，可修改，不能代替稳定 ID |
| `name` | 用户可见名称 |
| `summary` | 可选的用途说明 |
| `owner_team_id` | 对 Project 负责的 Team |
| `visibility` | `workspace / restricted` |
| `status` | `active / archived` |

`workspace` 表示 Workspace 成员默认可发现，`restricted` 表示必须通过显式成员或角色授权。Project 的可见性只提供默认边界，不能自动放宽其中私密 Channel、Conversation、Document 或其它对象的权限。归档 Project 不级联删除其内容或关系。

创建与首批成员配置遵循 [ADR-0026](adr/0026-foundation-configuration-and-membership.md)：owner 显式指定本人为新 Project 的初始 admin；[ADR-0045](adr/0045-membership-lifecycle-and-management-handoff.md) 扩展为多个 admin 的增补、降级、移除与主动交接；接任者须为已有有效显式成员，原管理员明确选择后续角色或退出。撤销 Project 角色会清理该成员在其下的显式 Channel / Thread 授权，重新加入不恢复历史私密授权。工作区可见项目的只读基线仍保留。

restricted Channel / Thread 的 membership 独立保存 `management_role: manager / member`。当前可读该对象的 Project admin 或局部 manager 可以管理其受众与责任；必须同时满足 Project、来源 Channel 和自身成员边界。viewer 可以成为局部 manager，但不因此获得业务写入能力。新建私密对象的创建者、导入目标的负责人取得明确的初始局部管理责任；历史 creator 字段不随交接改变。Thread 加人不补授来源 Channel 权限，退出 Channel 同时清理其下 Thread 授权并保护剩余管理责任。

### Initiative

具有明确目标、负责人、健康状态和结束条件的阶段性工作，例如“完成私有化部署首版”或“迁移支付链路”。

M0 最小字段：

| 字段 | 约束 |
| --- | --- |
| `title` | 用户可见标题 |
| `summary` | 可选背景摘要 |
| `desired_outcome` | 计划进入 `active` 前必填的完成判断 |
| `owner_user_id` | 计划进入 `active` 前必填的个人负责人 |
| `owner_team_id` | 计划进入 `active` 前必填的责任 Team |
| `status` | `proposed / planned / active / completed / canceled` |
| `health` | `on-track / at-risk / off-track / unknown` |
| `start_at` | 可选开始时间 |
| `target_at` | 可选目标完成时间 |
| `completed_at` | 进入 `completed` 时必填 |

按 [ADR-0066](adr/0066-initiative-minimum-metadata-and-discovery.md)，Initiative 属于 Workspace。active 成员可以查看，Workspace owner 可以创建、编辑和单独变更状态。个人负责人和责任 Team 表示责任归属，均不授予管理权。

进入 `active` 需要个人负责人、责任 Team 和期望结果。进入 `completed` 时由服务端记录完成时间。`canceled` 与 `completed` 均为终态。健康度只描述目标风险。

首片只提供独立目标。与 Project、Component、Ticket、Document 和 Decision 的关联将在后续通过 EntityLink 表达，禁止复制对象 ID 数组。当前单 Project 的 `.nexus` 包不含 Initiative。

### Component

由团队长期维护的软件资产，例如服务、网站、客户端、库、数据管道或基础设施组件。

M0 最小字段：

| 字段 | 约束 |
| --- | --- |
| `key` | Workspace 内唯一、可修改的短标识 |
| `name` | 用户可见名称 |
| `summary` | 可选资产说明 |
| `type` | `service / web / client / library / data-pipeline / infrastructure / other` |
| `owner_team_id` | 进入 `active` 前必填的责任 Team |
| `lifecycle` | `planned / active / deprecated / retired` |

主要 Repository、CI pipeline、Environment、Runbook、文档和依赖都通过有类型的 EntityLink 表达。`retired` 不删除历史 CI Run、Deployment 或 Decision；`other` 只用于无法归入现有类型的真实资产，不能作为绕过建模的默认值。

首期只需维护最小元数据和引用，不建设完整内部开发者门户或复杂依赖拓扑。

Ticket 与 Component 的 `affects` 关系按 [ADR-0034](adr/0034-ticket-component-relations.md) 表达人工确认的涉及范围。多对多关系要求 Ticket 当前 Project 的协作权限，owner 不越过该边界；反向发现逐 Ticket 授权。新关联允许 planned / active / deprecated，retired 只保留读取与解除。解除精确指向旧 EntityLink，重连追加新记录，关系变化不改 Ticket 状态或证明代码已交付。

### Repository

外部 Git 代码库的受控映射。RadishNexus 不托管 Git。首批合同见 [ADR-0033](adr/0033-repository-mapping-and-component-relations.md)：`repository / rep_` 归属 Workspace，保存 name、provider、HTTPS provider origin、稳定外部 ID、同 origin 浏览 URL 和人工登记的默认分支。身份由 `(workspace, provider, provider_origin, external_id)` 唯一确定；首批不开放元数据修改或删除。凭据属于插件或集成 Secrets，不属于普通业务字段。

active Workspace owner 创建映射并明确确认 Component → Repository 的 `source-repository` 关系；所有 active Workspace 成员共享读取映射元数据，引用本身不授予任何外部代码访问权。多对多关系保留人工来源，同一对至多一条 active；新关联要求 Component active，解除允许非 active Component。解除只移除指定 EntityLink，重新关联生成新 ID；旧请求的精确重试不改变当前关系。映射不证明 provider 连接成功，不推导 CI Run / commit 来源。

### CI Run

一次构建或流水线运行的独立事实。M0 正式切片冻结 `ci-run` 类型与 `cir_` ID 前缀，并先验证 Jenkins 完成事实；CI Run 归属一个 Component，但不等于 Repository、commit 或 Deployment。

首批最小字段：

| 字段 | 约束 |
| --- | --- |
| `component_id` | 同一 Workspace 内稳定且创建后不可修改的 Component |
| `source_kind` | 当前只允许 `jenkins` |
| `source_id` | 受控来源 adapter 的不透明稳定标识 |
| `external_run_key` | source 作用域内稳定的外部运行标识，与 source 组合后唯一 |
| `status` | `queued / running / succeeded / failed / canceled` |
| `started_at` | 可选的来源开始时间 |
| `completed_at` | `succeeded / failed / canceled` 时必填 |

当前 application service 只记录完成终态，不定义 `queued / running` 的乱序更新、回退或重开语义。Jenkins delivery ID 是 receipt 的幂等身份，不是 CI Run ID；完全重复只返回既有 CI Run，相同 delivery 的 payload digest 改变则失败。receipt、CI Run、领域事件和 Outbox 原子提交，Secret 与原始 webhook body 不进入这些记录。精确边界见 [ADR-0006](adr/0006-verified-jenkins-delivery-and-ci-run.md)。

CI Run 成功只表达构建事实，不能自动创建 Deployment。Repository checkout 来源按 ADR-0037 通过不可变 `built-from` EntityLink 表达；[ADR-0056](adr/0056-ticket-ci-run-traceability.md) 以人工确认的 `ticket --tracks-build--> ci-run` 记录某工单参考的具体 Jenkins 终态。关联和解除要求活跃 Project 的贡献角色及两端可读权限。CI Run 反查工单逐项复核 Project 权限，可读的既有 staging 记录沿 CI Run 和 Environment 权限读取。

M0 读取以 Component 为授权边界：同一 Workspace 的活跃成员可以读取 Component 及其 CI Run；非成员、暂停成员和跨 Workspace 主体不可发现。`owner_team_id` 只表示责任，不形成私密访问组；Jenkins source 和 plugin actor 也不授予用户权限。CI Run 的 Nexus View 投影受控状态、时间、当前 Component 与按当前 Repository 权限过滤的 checkout 摘要，不暴露机器来源标识和 receipt。详见 [ADR-0007](adr/0007-component-scoped-ci-run-read.md)。

[ADR-0037](adr/0037-ci-run-repository-checkout-provenance.md) 冻结来源状态 `not_collected / observed / unavailable`。v1 保持未采集；v2 由部署者绑定一个 Repository 稳定外部身份，首次成功提交后 binding、状态和原因不可变。observed 恰好有一条 `ci-run --built-from--> repository`，完整 SHA-1 Git OID 只保存于 EntityLink metadata；unavailable 保留有效构建终态和受控原因，不制造关系。该事实表达管理员仓库绑定与 controller checkout 观察，不证明完整构建输入、工单交付或部署。

来源关系属于 source 的窄 capability，独立于 Component 的人工仓库关联；解除人工关系不撤销机器来源，停写须撤销 source / key 并重启。仓库不可读时来源摘要和关系仅返回无内容占位，不泄漏状态、原因或 commit。Repository 的反向构建列表只查询 built-from，并在分页前按当前 Component 权限过滤。真实 Jenkins checkout 采集仍待 ADR-0037 B 验收。

Component 与 Environment 的创建、发现和环境授权管理按 [ADR-0032](adr/0032-component-environment-configuration-and-authorization.md) 冻结：active Workspace owner 可创建最小 active Component / staging Environment，创建不附带记录权。环境授权必须显式授予，撤销后重新授予生成新 ID 与递增代次，旧记录和历史 Deployment 引用不可改写；普通读取不暴露授权管理明细。

### Environment

一个稳定部署目标，例如 `development`、`staging` 或 `production`。Environment 承载部署保护策略、审批要求和 Secrets 引用，但不保存 Secrets 明文。

M0 最小字段：

| 字段 | 约束 |
| --- | --- |
| `key` | Workspace 内唯一、可修改的短标识 |
| `name` | 用户可见名称 |
| `classification` | `development / staging / production / other` |
| `owner_team_id` | 对该部署目标负责的 Team |
| `status` | `active / archived` |

Environment 独立存在并通过 EntityLink 关联 Component，不能假设一个 Environment 只属于一个 Component。保护策略、审批规则和 Secret binding 是独立受控记录；Environment 只引用这些记录，不保存凭据。`production` 分类不得因改名或 UI 简化而失去独立权限和明确确认要求。

### Deployment

某个版本、制品或提交进入某个 Environment 的事实记录。Deployment 与 CI Run 分开：构建成功不等于已经部署；已经发生的来源、操作者、审批和回滚关系必须保留，M0 尚无审批或回滚时不能伪造这些事实。

M0 正式切片先冻结 `deployment` 类型与 `dpl_` ID 前缀，并只记录显式、终态的 staging 事实：

| 字段 | 约束 |
| --- | --- |
| `environment_id` | 同一 Workspace 内 active 且 classification 为 `staging` 的 Environment |
| `ci_run_id` | 同一 Workspace 内已经 `succeeded` 的 CI Run |
| `authorization_id` | 操作者针对目标 Environment 的 active 显式授权 |
| `status` | `succeeded / failed / canceled` |
| `started_at` | 可选外部执行开始时间 |
| `completed_at` | 必填，且不能早于开始时间 |
| `recorded_by` | 明确记录该事实的用户 |
| `source_kind / source_id` | 受控 `web / api` 调用来源 |
| `recorded_at` | RadishNexus 原子记录时间 |

同一 CI Run 在同一 Environment 最多形成一条 Deployment。[ADR-0031](adr/0031-session-scoped-staging-deployment-recording.md) 为显式记录增加操作身份：同一操作者 / 来源构建 / 操作 ID 的精确重试返回原事实，修改内容或不同操作重复该组合仍冲突；重试继续验证当前环境授权。CI Run 成功不会调用 Deployment 写入；只有 active Workspace 用户持有目标 Environment 的显式授权后，才能通过独立命令记录。Project 角色、owner Team、EntityLink 和 CI source 都不隐式授予部署能力。

M0 command 只记录调用方已经确认的外部终态，不执行部署、不读取 Secret，也不建立 production、审批、回滚或运行中状态。Deployment、`deploys` CI Run 关系、`deployment.recorded` 事件和 Outbox 原子提交；权威行保留授权、操作者和来源，但不替代未来通用 Audit 与外部执行日志。精确边界见 [ADR-0009](adr/0009-explicit-staging-deployment.md)。

## 协作对象

### Channel、Conversation 与 Message

- Channel 是 Project 内公开或 restricted 的持续协作空间；Conversation 表示后续私聊和群聊，本轮不冻结；
- M0.5 Channel 使用 `channel` / `chn_` 稳定引用，最小字段为 `governing_project_id`、`name`、`visibility: project / restricted` 与 `status: active / archived`；
- `project` Channel 复用 governing Project 读取，`restricted` Channel 还要求显式 Channel membership；Project `admin` 不自动穿透；
- Message 使用 `message` / `msg_` 稳定引用，保存不可变 `channel_id`、可选 `thread_id`、服务端 `author_id`、原始 UTF-8 `body`、`client_operation_id` 与 `created_at`；
- Message 正文 M0.5 上限 16 KiB，不支持编辑、删除、附件或富文本变换；幂等范围为 `(workspace_id, channel_id, author_id, client_operation_id)`，相同键不同正文必须冲突；
- `client_operation_id` 只用于写入幂等，不是 EntityID，也不进入其它读者可见的实时投影、领域事件或 Activity；
- canonical Channel 历史按 `(created_at, message_id)` 稳定排序并使用 exclusive keyset 向更旧消息翻页；带 `thread_id` 的回复只有在当前 Thread 也可读时才进入结果，幂等键不进入可读 DTO；
- Message 与 Thread 保存原始讨论；讨论可以产生 Ticket、Document 或 Decision，但转换后仍保留结构化双向引用。

### M0 协作作用域

M0 纵向切片继续冻结 `thread` / `thr_` 与 `ticket` / `tkt_` 的稳定引用。Thread、Decision 和 Ticket 各自保存不可变的 `governing_project_id` 作为协作与授权上下文；来源、实现和其它业务关系仍由 EntityLink 表达。Thread 首批冻结 `title` 与 `project / restricted` 可见性；由 Message 发起的 Thread 另存不可变 `origin_channel_id`，读取时同时通过当前 Channel 与 Thread 权限，并以 asserted + user 的 `thread --started-from--> message` 关系保留来源，不复制正文。Ticket 首批冻结 `title` 与 `open / in-progress / done / canceled` 状态。Session 作用域的 Proposed Decision、人工 acceptance 与 Ticket 创建使用 target-scoped `client_operation_id` + canonical payload digest receipt 实现幂等；receipt 不进入业务对象、EntityRef、事件、Activity 或公共读取，但必须随 PostgreSQL 备份恢复。完整聊天和工单工作流字段等待 Golden Path 交互验证。Project / Thread 精确权限见 [ADR-0004](adr/0004-project-scoped-collaboration-permissions.md)，Channel / Message、来源与实时收发边界见 [ADR-0017](adr/0017-channel-message-boundary-and-single-process-realtime.md)，公共协作与 receipt 精确边界见 [ADR-0019](adr/0019-session-scoped-thread-decision-ticket-transport.md)。

一条回复可以属于一个 Thread，同时作为另一个 Thread 的来源。频道讨论列表要求来源消息与它发起的讨论都可读。若成员失去父讨论读权，但仍可读频道和子讨论，子讨论详情仍可打开，来源只显示受限占位。重新授予父讨论读权后，成员可从子讨论定位到那条回复。[频道讨论发现](adr/0061-channel-thread-discovery.md) · [讨论来源导航](adr/0062-thread-source-message-navigation.md)

### Ticket

可执行工作的统一对象。需求、任务、缺陷、事故和改进项的长期表达保持同一模型。当前实现包括四状态、单一可选负责人、固定优先级、可选截止日期、固定工单类型和 Project 标签。项目状态看板使用这四种状态，自定义工作流属于后续能力。 [状态流转](adr/0039-ticket-status-transitions.md) · [负责人](adr/0046-ticket-assignee.md) · [优先级](adr/0047-ticket-priority-and-filtering.md) · [截止日期](adr/0053-ticket-due-date.md) · [分类与查找](adr/0055-ticket-classification-and-project-search.md)

[ADR-0039](adr/0039-ticket-status-transitions.md) 冻结最小四状态：open 待开始、in-progress 处理中、done 已完成、canceled 已取消。前两者可转向其他状态；两个终态只能显式重新打开为 open，不能直接互转。done 只表示人工完成执行事项，不证明 Decision、CI Run 或 Deployment 结果。

Ticket 初始 `status_revision=1`，只随有效状态变化递增；当前 active Workspace 与 Project 的 contributor / decider / admin 基于所见版本显式提交，创建者和 owner 不绕过该边界，也不重新要求来源私密 Thread 的读取权。旧版本或同状态冲突；精确重试重新授权后确认原操作并读取当前状态。状态、版本、时间、不可变事件、receipt、Outbox 与 Activity 同事务，关系和原创建事实保持独立。

负责人按 [ADR-0046](adr/0046-ticket-assignee.md) 保存可空 `assignee_user_id` 与独立 `assignment_revision`，旧工单和新建工单均初始未分配 / 1。当前有 Project 写权者只能在 open / in-progress 设置、改派或清空；候选须同 Workspace 的 active 账户和成员，当前 Project 为 contributor / decider / admin，排除历史导入身份。分配不授予权限，也不限制其他有权成员改变工单状态。

成员暂停、退出或失去写权后保留责任记录，读取时显示当前不可执行；恢复后的资格按当前权限计算。历史导入负责人保持不可登录，必须显式重新分配目标成员。新分配绑定所见负责人、状态、成员生命周期及项目管理代次；分配历史与状态历史分别递增，共用工单更新时间，原操作重试只返回原 applied 事实。负责人字段与历史随权威备份保存。上下文包自 v2 承载负责人，自 v3 承载优先级。 [上下文迁移手册](../deploy/context-package.md)

优先级按 [ADR-0047](adr/0047-ticket-priority-and-filtering.md) 使用 `unset / low / normal / high / urgent`，初始 unset / 1，不把未设置当成普通优先级。当前有 Project 写权的成员只在 open / in-progress 显式修改；独立 `priority_revision` 与所见状态版本共同防止旧确认覆盖，负责人变化不制造无关冲突。优先级不代表严重性、SLA、执行顺序或权限，终态保留结项值，须先重开后修改。

Project 内状态、负责人（本人 / 未分配）和优先级三组单选条件按 AND 组合，默认全部，继续稳定 ID 分页。本人筛选表达责任记录，不暗示可执行资格；未分配仅指 SQL NULL，历史身份不算未分配。Workspace「我的工单」仅列本人负责、仍可读且所属 Project 活跃的待处理工单。 [ADR-0052](adr/0052-workspace-my-tickets.md)

截止日期按 [ADR-0053](adr/0053-ticket-due-date.md) 保存可空 `due_date` 和独立 `due_date_revision`，初始为空 / 1。日期表示公历年月日，各时区显示同一天。当前有 Project 写权的成员只在 open / in-progress 设置、修改或显式清除。动作绑定日期和状态版本，终态保留原日期。Project 列表、状态看板和「我的工单」沿现有顺序展示日期。v7 包校验状态、分配、优先级与截止日期的连续历史。 [上下文迁移手册](../deploy/context-package.md)

Ticket 可从已接受的 Decision 或一条 Project 可见消息创建。两类创建分别形成不可变的 `implements` 或 `started-from`。消息来源保留原始 Message ref，同一 Project 内可显式关联现有 Thread 作为执行讨论。讨论关系可解除并保留历史，两端按当前 Ticket、Channel 与 Thread 权限读取。回复仍是原 Thread 的 Message。 [ADR-0054](adr/0054-message-to-ticket-and-execution-discussion.md)

按 [ADR-0055](adr/0055-ticket-classification-and-project-search.md)，Ticket 保存固定类型与独立分类版本，旧工单默认为未分类、版本 1。Project 标签使用稳定的 `ticket-label / lbl_` 引用，目录与绑定同属 governing Project。归档保留原绑定和筛选，分类历史记录操作时的名称与目录版本。活跃 Project 的 contributor、decider、admin 可整理任一状态的工单。Project 列表和看板在稳定 ID 分页前组合状态、负责人、优先级、类型、全匹配标签和字面标题查询。

### Document

承载设计、说明、Runbook 和复盘等长内容。在线协作、版本和离线同步属于 Document 自身能力；Document 不能代替结构化 Decision、Ticket 或 Deployment。

首个最小合同已按 [ADR-0028](adr/0028-minimal-markdown-document.md) 接入正式实现：`document / doc_`，固定 Workspace 与 governing Project，首期仅 `project` 可见性；当前版本指向不可变的标题与 UTF-8 Markdown 快照。读取及全部历史复用当前 Project 权限，写入要求活跃 Project 的 contributor / decider / admin；作者或 Workspace owner 不额外越权。显式保存检查 base revision，恢复旧版追加新版本。首期从 Ticket 创建并原子建立带来源的 `ticket relates-to document`，不表示 Ticket 已确认某个正文版本。格式、限制、事件与备份 / 导出边界集中维护在 ADR，不引入 CRDT 或浏览器持久化。

### Decision

Decision 是一等对象，不只是文档中的一个标题或被置顶的消息。

M0 最小字段：

| 字段 | 约束 |
| --- | --- |
| `question` | 需要回答的问题 |
| `outcome` | 最终结论；`accepted` 时必填 |
| `status` | `proposed / accepted / rejected / superseded` |
| `decision_revision` | 提案为 1，接受 / 拒绝为 2；一次替代使双方各增加 1 |
| `proposer_id` | 提议人 |
| `decider_ids` | 实际作出接受或拒绝结论的用户集合 |
| `decided_at` | `accepted / rejected / superseded` 时必填；被替代后保留原决定时间 |
| `rationale` | 采用结论的理由；`accepted / superseded` 时保留 |
| `alternatives` | 被评估的主要方案及取舍 |
| `consequences` | 已知影响和后续动作 |
| `rejection_reason` | `rejected` 时必填 |
| `review_at` | 可选复核时间 |

原始 Thread、Document、实验、Ticket 或 CI Run 作为 evidence EntityLink；Decision 的替代关系也由 EntityLink 表达，不复制为对象 ID 数组。

字段不变量：

- `proposed` 可以暂缺 outcome，但必须有 question、proposer 和至少一个 evidence 引用；
- `accepted` 必须有 `outcome`、`rationale`、`decider_ids` 和 `decided_at`，并由具备确认权限的人执行状态变化；
- `rejected` 必须有 `rejection_reason`、`decider_ids` 和 `decided_at`，不能通过删除草案伪造从未讨论；
- `superseded` 必须成为一条有效 `supersedes` EntityLink 的终点，该关系的起点是替代它的新 Decision；
- evidence、关联 Ticket 和 Component 统一通过 EntityLink 表达，不复制原始 Thread 或 Document 全文；
- 自动提炼只能写入草案字段，不能成为确认主体或直接产生 `accepted`。

正式最小生命周期按 [ADR-0048](adr/0048-decision-lifecycle-and-rejection.md)开放 proposed → accepted / rejected。拒绝与接受都需要当前 active Project 的 decider / admin、全部 evidence 当前可读和人工明确确认；拒绝保留 rejection_reason、实际决策人与时间，来源不授予权限。accepted 不能被拒绝，rejected 不编辑或重开；重新考虑从原讨论提出新 Decision。现有 Ticket / Document 的状态与来源不随拒绝隐式变化。

接受 / 拒绝在同一 Decision 锁下裁决，先复核当前权限再处理原 receipt，旧接受 body / digest 保持不变。[ADR-0049](adr/0049-decision-supersession.md) 增加同 Workspace / Project 的单链替代：双方必须已接受、全部 evidence 当前可读，并由当前 decider / admin 对照后明确确认。新 → 旧建立不可变 active `supersedes`，旧变为 superseded，新仍为 accepted，双方版本各 +1；不分叉、不成环、不撤销或重开。替代理由仅存于该关系的严格 metadata，双方 Decision 均可读才返回；原结论、接受主体、时间和已有执行来源不变。

完整 Decision 读取包含第四状态和版本。原接受精确重试返回真实当前 accepted / superseded；已创建 Ticket 的原操作仍可按当前贡献权核验，新 operation 不能从 superseded 创建 Ticket。已有 Ticket / Document 继续按自身权限维护，不自动迁移到新结论。上下文包以双对象历史重放保留替代链，并按 Ticket 创建当时的 accepted 事实校验来源。旧包保留原 manifest digest 和事件来源。 [上下文迁移手册](../deploy/context-package.md)

人工复核在当前 accepted 结论上追加不可变的评估事实，保存所见版本、说明、结论、主体、时间和证据。仍适用或需重新评估均保留原 Decision 状态、版本、更新时间和执行来源。普通读者须可读该 Decision 和该条复核的全部证据；写入另需当前决策权。到期触发与内容编辑分别设计。 [ADR-0050](adr/0050-decision-manual-review.md)

首期产品动作：

- 从 Message 或 Thread 创建 Decision 草案；
- 在原讨论中显示 Decision 卡片和当前状态；
- 将 Accepted Decision 关联到 Ticket、Document 和 Component；
- 提供“待我决策”和“已被替代”视图；
- 所有自动提炼内容必须由人确认后才能成为 Accepted。

## 关系与时间线

### EntityLink

跨对象关系必须是一等记录，而不是散落在各模块中的临时外键或正文 URL。

M0 最小字段：

```text
id
workspace_id
from_ref
relation_type
to_ref
assertion           asserted / derived
origin              user / system / plugin / import
origin_ref
created_by
created_at
source_event_id
metadata
state               active / removed
removed_by
removed_at
removal_reason
```

`assertion` 表达关系是否经过有权主体明确确认，`origin` 表达关系从哪类入口产生；两者不能合并成一个字段。`origin_ref` 指向具体插件、导入批次或系统规则，用户直接创建时可以为空。`source_event_id` 在关系由既有事件触发时必填，用户与关系创建事件同事务的直接操作可以为空。

典型关系包括：

- `derived-from`：Decision 来源于 Thread；
- `implements`：Ticket 实现某 Decision；
- `started-from`：Thread 或 Ticket 指向其创建来源 Message；
- `relates-to`：Ticket 指向关联文档或显式关联的执行讨论 Thread；
- `tracks-build`：Ticket 关联一条已记录的 CI Run；
- `documents`：Document 解释某 Component 或 Initiative；
- `source-repository`：Component 明确关联 Repository（ADR-0033 已实现）；
- `built-from`：CI Run 来源于 Repository commit；
- `deploys`：Deployment 发布某构建或制品；
- `affects`：Ticket 人工确认涉及 Component（ADR-0034 已实现）；Incident 方向尚未实现；
- `supersedes`：新 Decision 替代旧 Decision。

关系必须保留来源和建立时间。插件推导的关系与用户明确建立的关系要能区分，避免自动化结果被误认为人工确认事实。

附加不变量：

- 两端必须是同一 Workspace 中已注册且允许该关系方向的实体类型；
- 创建关系必须同时通过关系类型规则和两端对象权限，EntityLink 不是万能写接口；
- `removed` 是不可逆的历史状态；重新建立关系创建新记录，不能覆盖旧来源和时间；
- 插件、导入器和重试任务必须使用稳定交付身份实现幂等，同一交付不能产生重复 EntityLink；
- 不同来源对同一语义关系的记录可以并存，展示层可以合并显示，但不能丢失各自来源；
- `metadata` 只允许关系类型已声明的非敏感字段，不能存放目标标题快照、Secret 或用来绕过目标模块不变量的数据。

### Activity

每个重要实体都提供统一活动时间线。Activity 是领域事件的权限过滤投影，用于解释“发生了什么”，而不是另一套可随意写入的业务数据库。

时间线至少能展示：

- 状态和负责人变化；
- 新建或解除的关系；
- Decision 状态变化；
- CI Run 和 Deployment；
- 高风险外部操作及审批；
- 插件失败、重试和人工接管。

### 权限规则

- 引用不会授予目标对象权限；
- 不可读的反向发现目标完全隐藏。已知来源可以依该对象合同显示通用受限占位，占位省略目标类型、ID、标题和时间；
- 搜索、通知、时间线和 AI 插件使用同一权限判断；
- 关系两端权限变化后，缓存和派生视图必须及时失效；
- 删除、撤销访问和导出时必须处理关系残留。

## 个人行动投影

### Attention Item

“未读”与“需要我行动”是两种不同状态。Attention Item 是面向用户的行动投影，可以由以下事件产生：

- 被要求作出 Decision；
- 收到审批请求；
- 被分配 Ticket；
- CI Run 失败且用户是责任人；
- Initiative 状态更新过期；
- Playbook Run 中的检查项到期。

每个 Attention Item 必须包含产生原因、目标对象、负责人、截止时间和明确完成条件。阅读消息不能自动完成行动项。

## Nexus View

主要对象页面采用一致的信息结构，而不是只提供一组模块间跳转链接：

1. Current：当前状态、负责人、健康度和关键结论；
2. Relations：相关 Decision、Ticket、Document、Component、CI Run 和 Deployment；
3. Timeline：当前对象合同内、经过权限过滤的 Activity；
4. Actions：用户当前有权执行的下一步。

这四类信息由各对象合同决定。Thread、Decision 和 Ticket 的关系分页保留创建来源及直接替代关系，独立读取可增长的关联。Thread 的执行与交付从工单来源或有效执行讨论关系出发，逐跳读取已关联构建及已有部署。后续对象的事件继续留在其自身的时间线。 [交付追溯](adr/0057-thread-delivery-trace.md) · [核心关系分页](adr/0058-nexus-view-relation-pagination.md)

## 后续对象

### Playbook 与 Run

Playbook 是可重复流程模板；Run 是一次不可被后续模板修改追溯改变的执行实例。适合发布、故障、迁移、值班交接和入职等场景。

Run 可以创建或关联频道、检查表、Ticket、负责人、CI Run、Deployment、状态更新和复盘 Document。该能力在 Golden Path 稳定后引入，不进入首期通用插件运行时。

## 实现约束

- 首期使用 PostgreSQL 普通表、索引和递归查询即可，不引入图数据库；
- 稳定实体引用与数据库主键表示可以分离；
- EntityLink 不能成为绕过各模块不变量的万能写接口；
- Initiative、Component、Decision 和 Environment 先冻结语义，再决定完整 UI；
- 派生的 Attention Item 和 Activity 必须能够从权威业务记录重新构建。
