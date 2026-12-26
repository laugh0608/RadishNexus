---
maintenance: normative
---

# RadishNexus 总体架构

状态：方向基线，M0.5 / M1 首批纵向边界已冻结

基线日期为 2026-09-26。后续变更按各节引用的 ADR 执行。

## 架构目标

RadishNexus 首期架构必须同时服务于四个目标：

1. 小团队能够持续开发，不被基础设施和多语言边界拖慢；
2. 消息、工单、文档和 CI/CD 使用统一身份、权限、引用和事件；
3. 自部署实例能够安装、升级、备份、恢复和诊断；
4. 插件可以扩展外部能力，但不能破坏平台稳定性和数据边界。

## 初始形态

采用模块化单体，而不是从微服务起步。

下图表达目标职责。各模块的实现阶段、直接上下游与验收依据见[交互式架构与进度图](architecture-map.html)，现行顺位见[当前状态](../status/current.md)。

```text
React + TypeScript Web App
            │
      HTTP API + SSE / future WebSocket
            │
┌────────── Go Server ──────────┐
│ Identity / Workspace / RBAC   │
│ Chat / Decision / Ticket      │
│ Document / Component / Deploy │
│ EntityLink / Activity / Event │
│ Plugin Manager / Job Runner   │
└──────────────┬────────────────┘
               │
        Plugin Boundary
       ┌───────┴────────┐
 Declarative/WASM   Sidecar Process
                    Jenkins / GitLab
```

模块化单体允许共享事务和快速重构；统一事件 Outbox 和稳定模块接口为未来拆分提供边界，但在实际容量或组织需求出现前不拆服务。

## 技术职责

### Go 主服务

Go 承担首期主要业务能力：

- HTTP API、M0.5 单进程 SSE 和后续版本化 WebSocket；
- 身份、Workspace、Project 和 RBAC；
- 私聊、频道、消息和 Thread；
- Decision、工单及其状态流；
- Initiative、Component、Repository、Environment 和 Deployment；
- 通知、审计和后台任务；
- EntityLink、Activity 投影和事件 Outbox；
- 插件安装、配置、权限和调用编排；
- 自部署健康检查、迁移和运维接口。

### Rust 组件

Rust 不作为第二套平行业务后端。只有出现明确收益时才引入，例如：

- 文档 CRDT 或离线同步内核，并且确实需要跨 Web/Flutter 复用；
- WASM 插件运行时或受限执行组件；
- 本地索引、附件处理、加密或高性能协议；
- Flutter FFI 共享核心；
- 经测量确认的性能瓶颈。

每个 Rust 组件都必须有清楚的进程、FFI、WASM 或协议边界，不能直接共享 Go 进程内状态。

### React Web

Web App 是前期唯一正式用户界面，负责：

- 团队空间和项目导航；
- 私聊、频道和 Thread；
- Decision 和 Attention Item；
- 工单列表、详情和看板；
- 文档编辑和协作状态；
- Component、Environment、CI/CD 卡片和 Nexus View；
- 管理、授权、插件和自部署诊断页面。

Go 同源交付工作台与 API。工作台完成会话和工作区检查后，按路由加载频道详情、协作详情（Thread、Decision、Ticket）和文档详情。详情模块加载或渲染失败时，工作台保留导航，成员可重新加载当前地址。[同源 Web Shell 合同](../adr/0015-same-origin-authenticated-web-shell.md) · [详情加载验收](../status/reviews/2026-12-10-project-ticket-page-retry.md#vite-构建与详情加载)

工作台区分原操作的回执与对象的当前状态。文档保存和恢复回执只确认该次产生的版本。详情读回前标明旧正文并暂停编辑与恢复，读回版本须同时达到回执版本和本页已读取的最高正文版本，再按当前写权开放操作。复核请求同样保留原版本，重试时重新校验证据权限。[文档版本与恢复](../topics.md#documents) · [决策复核](../adr/0050-decision-manual-review.md)

Web App 应从一开始适配常见 PC 分辨率和移动浏览器，但移动 Web 适配不等于启动 Flutter 客户端开发。

### Flutter 客户端

Flutter 在 Web 产品闭环稳定后统一承载移动端和 PC 安装包。首期客户端应优先覆盖消息、通知、工单快速操作和文档阅读，再按真实需求增加完整编辑能力。

同一官方 Flutter 安装包须在运行时选择官方端点或用户自部署的兼容实例，无需重新编译；实例与 Workspace 分离，凭据、缓存、realtime 与离线状态按实例隔离。该目标尚未实施，详细流程及 Web 同源边界见[客户端连接规划](client-server-connection-plan.md)和 [ADR-0036](../adr/0036-official-client-instance-connection.md)。

Flutter 与 Web 共享：

- HTTP/WebSocket 协议；
- OpenAPI 或其他可生成的客户端契约；
- 权限和错误语义；
- 设计 token 和品牌规范；
- 离线同步协议。

Flutter 与 React 不强求共享 UI 代码。

## 平台内核与业务模块

### 平台内核

- Identity 与认证；
- Workspace、Team、Project 和 Membership；
- RBAC 与对象权限检查；
- 稳定实体 ID 和引用；
- EntityLink 与 Activity 投影；
- 文件与对象存储抽象；
- 通知、搜索和审计框架；
- Event Outbox；
- Plugin Manager、Secrets 和配置；
- 数据迁移、健康检查和系统诊断。

M1 Identity 使用一次性显式 bootstrap 建立本地账户和首个 Workspace owner；[ADR-0027](../adr/0027-first-visit-administrator-setup.md) 已接通部署者初始化码保护的网页首访入口，与 CLI 共用唯一事务锁，任何账户存在后关闭。服务端 opaque Session 通过后续登录建立。账户状态与密码凭证已按 [ADR-0023](../adr/0023-local-account-and-radish-oidc-login.md) 拆分，本地登录采用邮箱；可选 Radish OIDC 已确认接入合同，真实 provider 延后且当前保持关闭。Session 不携带固定 Workspace 授权，路由选择稳定 Workspace ID 后必须重新验证 active membership。浏览器 Cookie、CSRF、request ID、版本化错误对象和恢复时 Session 失效语义见 [ADR-0012](../adr/0012-local-identity-and-session-foundation.md)；精确 public origin、可信代理、客户端 IP、登录限流和基础 Session 路由见 [ADR-0013](../adr/0013-public-authentication-transport.md)；首个 Workspace 路径业务读取、公共 DTO 和 no-store Web 消费见 [ADR-0014](../adr/0014-session-scoped-deployment-nexus-view-transport.md)；同源 authenticated Web Shell、显式 production build root、页面 allowlist 与静态缓存边界见 [ADR-0015](../adr/0015-same-origin-authenticated-web-shell.md)。

### 内建业务模块

- Chat；
- Decision；
- Ticket；
- Document；
- Initiative 与 Component Context；
- Environment 与 Deployment；
- 基础自动化；
- 管理控制台。

这些模块可以遵循统一内部接口，但不要求通过第三方插件运行时加载。

### 外部插件

- Jenkins、GitLab、GitHub、Gitea 等开发工具连接器；
- 日历、视频会议和通知渠道；
- AI、知识检索和自动总结；
- 行业或组织专属扩展；
- 可独立安装和升级的高级能力。

## 统一实体引用

跨模块关联不直接泄漏数据库表结构。每个对象拥有稳定引用，例如：

```text
entity://thread/thr_123
entity://decision/dec_234
entity://ticket/tkt_456
entity://component/cmp_321
entity://environment/env_002
```

引用必须经过原对象权限检查。能够看到工单不表示自动获得关联私密频道或文档的读取权。

[工作区目标](../adr/0066-initiative-minimum-metadata-and-discovery.md)独立归属 Workspace。迁移 031 和 032 分别建立目标数据及其事件归属检查。active 成员可读，写入由 Workspace owner 执行。

项目短标识用于区分同名项目。项目发现和个人待办的返回字段见[发现合同](core-contracts.md#项目发现与短标识)。授权和对象跳转沿用稳定 ID。

类型注册、结构化表示、Workspace 解析和受限占位的 M0 基线见[核心实体、授权与事件契约](core-contracts.md)。Thread、Decision、Ticket 的首段 Project 作用域与物理 schema 已由 ADR-0004、ADR-0005 和正式 migration 落地；Component、CI Run 的来源与读取边界已由 ADR-0006、ADR-0007 和 migration 003 落地；Environment、显式 staging Deployment、环境级写授权与安全读取已由 ADR-0009、ADR-0011 和 migration 004 落地；Channel、Message 与 messaging-origin Thread 的最小身份、来源、权限和幂等边界已由 ADR-0017 与 migration 006 落地；Thread → Decision → Ticket 的 Session transport、人工确认和命令 receipt 已由 ADR-0019 与 migration 007 落地。Document 的 `document / doc_` 身份、Project 读取边界、不可变 Markdown revision 和公共读写合同已由 [ADR-0028](../adr/0028-minimal-markdown-document.md) 落实到正式注册表、migration 010、Go HTTP 与 React 页面，文档与不可变版本纳入权威备份。Repository 映射由 ADR-0033 与 migration 013 冻结；具体 ID 生成算法及其余对象 schema 仍未冻结。

CI Run 的 Session 公共读取合同见 [ADR-0029](../adr/0029-session-scoped-ci-run-nexus-view.md)，外部终态写入的受控来源、签名与重放边界见 [ADR-0030](../adr/0030-authenticated-jenkins-delivery-adapter.md)。Jenkins adapter 验证后调用既有 service，不承担 Deployment 确认或用户授权，也不要求 Nexus 默认自部署拓扑启动 Jenkins。成功 CI Run 的 staging 记录按 [ADR-0031](../adr/0031-session-scoped-staging-deployment-recording.md) 通过独立 Session 命令和显式环境授权完成；migration 011 扩展既有 receipt，精确重试与当前权限复核共用唯一业务事务。

[ADR-0035](../adr/0035-durable-jenkins-terminal-delivery.md) 将可信 controller 快照采集与独立 Go 签名发送分开，用本地不可变输入、持久预算、确认记录和显式双边清理恢复交付；不扩展公共 v1 payload 或核心业务表。运行与验证边界见[插件系统](plugin-system.md)，操作与备份见 [worker 说明](../../server/jenkins-worker.md)。本地 spool manifest 不等于核心数据库中的来源注册或权限配置。

Component / staging Environment 的最小创建、发现与显式授权管理已按 [ADR-0032](../adr/0032-component-environment-configuration-and-authorization.md) 接入既有配置 service、成功 Audit / receipt 与 Session API。migration 012 保留撤销授权并追加不可变代次，历史 Deployment 继续引用当时授权；owner 管理权不自动成为部署记录权。该切片的创建事件自 Activity v3 起纳入投影，授权明细只进入窄 Audit。Repository 最小映射与 Component 的人工 `source-repository` 已按 [ADR-0033](../adr/0033-repository-mapping-and-component-relations.md) 和 migration 013 接通，沿 Workspace owner 配置权管理，成员共享读取；外部 provider 连接与通用来源管理仍是独立范围；具体 checkout 来源由下方 ADR-0037 承载。

Ticket 与 Component 已按 [ADR-0034](../adr/0034-ticket-component-relations.md) 接通人工 `affects` 关系、Project 权限与双向读取。独立关系 service 复用协作 receipt 和业务事务，migration 014 与 Activity v5 配套升级；组件页仅汇集当前可读关系，不从共属组件推导 Ticket 已交付。

[ADR-0037](../adr/0037-ci-run-repository-checkout-provenance.md) 增加受控 checkout binding 与不可变 `built-from`，由 migration 015 保存来源事实；来源 capability 与人工组件关联独立。一次性 sender / receiver 支持 v2，持久 collector / worker 的来源升级属于后续 B；当前接收与发现证据不代表真实 Jenkins checkout 采集完成。

Project 工单只读发现按 [ADR-0038](../adr/0038-project-ticket-discovery.md) 复用当前 Project 权限和稳定 ID 分页；[ADR-0039](../adr/0039-ticket-status-transitions.md) 以独立状态版本与精确 receipt 接通四状态流转。migration 016、Activity v7、HTTP 与 Web 配套升级，状态命令和原操作重试均重新授权；工单完成不触发 CI Run 或 Deployment。协议与投影细节见[核心契约](core-contracts.md)。

Project 决策列表在每页的 repeatable-read 快照中复核 governing Project 当前权限，仅返回问题、引用与当前状态。可选的 `status` 在稳定 ID 分页前筛选 proposed、accepted、rejected 或 superseded。省略筛选时沿用原游标，指定状态时游标同时绑定该状态。evidence Thread 与来源 Channel 的读权独立。Web 在撤权或恢复时重新读取项目元数据与列表，决定动作仍在详情页显式确认。[项目决策发现](../adr/0040-project-decision-discovery.md) · [状态筛选](../adr/0063-project-decision-status-filter.md)

[ADR-0048](../adr/0048-decision-lifecycle-and-rejection.md) 的拒绝与 [ADR-0049](../adr/0049-decision-supersession.md) 的同 Project 单链替代已接入正式 Go / Web。接受 / 拒绝锁住单个 Decision，替代按 ID 排序锁住双方并各推进 decision_revision；每次决定与原操作重试重新检查当前角色及全部 evidence。替代保留原接受事实和已有执行来源，理由仅存于不可变 EntityLink metadata；单事件显式投影双方，旧接受 / 已建 Ticket 原请求仍可核验。替代首次交付采用 schema 024、Activity 12 与 v5 包。人工复核追加独立历史，按证据当前权限分页读取，并随 schema 025、Activity 13 和 v6 包配套交付。 [核心契约](core-contracts.md#decision-最小替代) · [ADR-0050](../adr/0050-decision-manual-review.md)

## EntityLink 与 Nexus View

跨模块关系使用一等 `EntityLink` 记录，而不是让每个模块分别维护不可追溯的关联字段。EntityLink 至少保存关系类型、两端实体、来源、创建者、建立时间和状态。

关系的事实强度分为：

- asserted：用户或受权系统明确确认的事实；
- derived：插件、导入器或规则推导的关系。

关系来源另行记录为 user、system、plugin 或 import，并指向具体来源主体。事实强度与来源是两个维度：用户可以明确确认 `derived-from` 关系，插件也只能在获权范围内写入推导关系。两者必须在 API 和 UI 中可区分，自动推导的关系不能冒充人工确认的 Decision 或 Deployment 事实。

每个主要对象通过 Nexus View 统一提供：

- Current：当前状态、负责人和关键结论；
- Relations：经过权限过滤的相关实体；
- Timeline：由领域事件投影的 Activity；
- Actions：当前用户有权执行的操作。

首期使用 PostgreSQL 表和索引实现关系查询。除非真实数据规模和查询模式证明有必要，不引入图数据库。

## 事件模型

首期使用 PostgreSQL Transactional Outbox 保证业务写入和事件记录的一致性。事件至少包含：

- event ID 和 type；
- workspace 和可选 project context；
- actor 和 source；
- primary entity；
- correlation ID 和 causation ID；
- occurred time；
- schema version；
- 最小且经过权限评估的 payload。

Activity 不是 Outbox 的副本。Outbox 用于可靠投递，Activity 是可重建、可权限过滤的产品时间线投影；审计日志则保存安全与合规所需的操作证据。三者可以来自同一领域事件，但保留不同职责和生命周期。

本地账户受控恢复按 [ADR-0041](../adr/0041-controlled-local-account-recovery.md) 由独立运维 CLI 执行：账户 → 凭证锁内复核版本与状态，密码更新、全账户旧 Session 撤销和 operator 成功审计原子提交。migration 017 扩展既有 `identity_audit`，保留旧 user actor，分离 operator / target、唯一 operation_id 与前后密码版本；恢复记录不可变并纳入权威备份。status 只证明历史提交，模糊提交不可当作回滚。失败登录按校验时的凭证版本匹配，恢复不改变授权、外部身份或业务 Activity；该能力依赖宿主 / 数据库运维授权，产品 owner 无对应 HTTP 权限。旧备份可能带回旧 verifier，必须在隔离目标重新核验和恢复。

Workspace owner 主动交接按 [ADR-0042](../adr/0042-workspace-owner-handoff.md) 使用独立配置命令，并由 [ADR-0045](../adr/0045-membership-lifecycle-and-management-handoff.md) 将 schema 共享锁、Workspace 排他协调锁置于行锁之前：排序锁定双方账户，再锁 Session、排序锁定双方 membership，最后锁 Workspace；全部等待后复核有效期、近期认证和预期代次。双角色 / revision、配置 Audit 和 receipt 原子提交，不获取邀请或业务对象锁。migration 018 增加角色代次、邀请任期绑定和交接审计形状；历史成功仅允许当前有效成员读取本人最小结果，其他配置命令仍按当前管理权检查。提交确认丢失通过原 operation ID 查询，不自动生成新操作；不新增 Activity / Outbox 或全局最后 owner 约束。


当前白名单事件已在业务事务内同步投影，提交成功后重新读取即可看到对应对象的 Timeline；失败回滚整笔业务。显式全量重建与正常投影共用映射，并通过先锁定投影表、再取源事件快照避免丢失并发提交。Thread / Decision 的反向关系从同一 EntityLink 查询，继续复用当前权限；精确时效、方向、升级与运行成本见 [ADR-0022](../adr/0022-transactional-activity-and-incoming-relations.md)。

M0 契约把不可变领域事件事实与可变投递状态作逻辑分离，避免已投递 Outbox 清理后无法重建 Activity 或验证备份；具体一表或分表由 PostgreSQL 原型决定。详见[核心实体、授权与事件契约](core-contracts.md)和 [ADR-0002](../adr/0002-stable-entity-reference-and-event-projection.md)。

早期不强制引入独立消息中间件。只有插件吞吐、跨进程可靠消费或服务拆分形成真实需求后，再评估 NATS JetStream 等方案。

## 数据和基础设施

基础设施按实际需求引入；以下区分已用基础与候选，不要求自部署实例预装所有组件：

- PostgreSQL：当前核心业务与 Outbox；插件命名空间和初始全文搜索按后续切片落地；
- Redis（候选）：出现进程外协调需求后再评估；当前 Message SSE 与登录限流使用单进程边界，不要求 Redis；
- S3 兼容对象存储（候选）：附件、图片、文档资源和可选构建制品进入实现时再评估；
- SSE：M0.5 单进程、Session 作用域的 Message 单向增量；
- WebSocket：M2 出现双向 presence、typing 或协作控制需求后的版本化目标；
- Docker Compose：首个正式自部署方式；
- OpenTelemetry 兼容日志、指标和追踪边界。

独立搜索集群、Kubernetes 和高可用拓扑都在真实规模需求出现后引入。

canonical Channel Web 对 SSE 使用“先建立连接并收到 `ready`、再读取 canonical history、随后合并缓冲增量”的状态机。原生 EventSource 负责在同一进程 generation 内携带 `Last-Event-ID` 重连；`resync-required` 必须建立新边界并全量重读，`access-revoked` 必须清空已渲染正文和草稿。写 command 继续使用具备 CSRF 与幂等语义的短请求，不通过 SSE 发送，也不建立隐藏 polling fallback。Document 协同在自身协议、权限和恢复合同冻结前不得复用或扩展这条 Message transport。

## API 原则

- 对 Web、Flutter 和外部开发者提供稳定的 HTTP API；
- M0.5 Message 单向实时增量使用可回到 canonical history 的版本化 SSE 事件；M2 双向实时能力另行冻结 WebSocket 协议；
- 公共 API 生成机器可读契约；
- 插件不能直接访问核心数据库表；
- 外部写操作必须支持幂等键、权限检查和审计；
- 列表和搜索 API 从第一版考虑游标分页和权限过滤。

## 自部署边界

首个正式部署必须同时包含：

- Docker Compose 和显式版本镜像；
- 配置校验；
- 数据库迁移；
- 健康检查；
- 备份和恢复说明；
- 插件和密钥数据的备份边界；
- 升级前检查和失败停止线；
- 不依赖 RadishNexus 官方云才能完成的核心运行路径。

M0.5 已建立第一条可验证恢复路径：显式命令生成版本化 manifest 与 PostgreSQL custom archive，只在本地或受控私有连接的全新空 PostgreSQL 17 目标上以单事务恢复，随后执行正式 forward-only migration 校验并从不可变领域事件重建 Activity。当前工件是同 major 整库运维备份，不是 `.nexus` 开放导出，也不包含自动覆盖、TLS 工具桥接、跨大版本承诺、远程存储、加密或 Secret 备份。精确边界见 [ADR-0010](../adr/0010-verified-postgresql-backup-and-restore.md)。

M0.5 / M1 已建立首个正式 Docker Compose 开发拓扑：固定 digest 的 Caddy 是唯一宿主 HTTPS 入口，Go server 同源交付 production Web build 与 API，PostgreSQL 只位于内部数据网络；migration、一次性 bootstrap、account-recover、backup 和 restore 继续使用现有显式 CLI，数据库密码通过按 service 挂载的文件 Secret 输入。该拓扑已经从全新命名 volume 验证 PostgreSQL readiness、migration、一次 bootstrap、重复 bootstrap 拒绝、HTTPS login / Session / logout、转发 Header 清洗和非公开应用/数据库端口；它仍不是公网证书、高可用或跨 major 升级方案。Go 业务就绪探针现按 [ADR-0024](../adr/0024-read-only-schema-readiness.md) 只读核对完整 migration history，缺失、漂移或版本不匹配返回不可用。2026-10-18 已验证 migration 017 工件的全新 Compose 装配、Secret 实际挂载、就绪探针、恢复 CLI 与 HTTPS / SSE；旧 016 工件备份在隔离空目标恢复后显式升级亦已验证。网页 setup overlay、Document / 交付全链、生产带流量升级和通用升级中断恢复不由本轮替代，精确范围见[恢复实施记录](../status/reviews/2026-10-18-controlled-account-recovery.md)。后续 migration 018 工件的 Compose HTTPS、owner 交接和旧 017 工件恢复证据见[交接实施记录](../status/reviews/2026-10-18-workspace-owner-handoff.md)。拓扑边界见 [ADR-0016](../adr/0016-minimal-docker-compose-self-hosting.md) 和 [`deploy/README.md`](../../deploy/README.md)。

单宿主停写升级、合法 migration 前缀、提交确认丢失与旧工件空目标恢复已由 [ADR-0043](../adr/0043-single-host-upgrade-failure-recovery.md) 和[运维手册](../../deploy/upgrade-recovery.md) 承接；历史 017→018 Compose 演练与当前 019→020 数据库 / 恢复证据分别记录，独立操作者和生产环境仍另验。恢复后的成员 / 角色是备份快照，开放前须按 ADR-0045 核对人员变化，不以 schema ready 代替授权复核。

### 可移植上下文包

除整库备份外，规划可移植 `.nexus` 导出包，用于项目迁移、归档和离线检查。建议包含：

- 版本化 manifest；
- JSONL 或等价开放格式的结构化对象和 EntityLink；
- Markdown 等可读文档表示；
- 附件、校验和和导入报告；
- 被省略或脱敏内容的明确清单。

导出包默认不包含 Secrets、Token 和不可迁移的授权材料。正式交付前必须通过“导出 → 全新实例导入 → 关系与权限复核”的往返测试。已接受的单 Project 协作首片、历史身份 / 来源映射与目标权限变化见 [ADR-0044](../adr/0044-portable-project-context-package.md)，首片已完成隔离往返与 Web 验证，证据及剩余限制见[实施记录](../status/reviews/2026-10-24-portable-context-package.md)；不替代本节长期范围。

## 安全原则

- 默认拒绝未声明的插件权限；
- Secrets 不通过普通配置 API 返回明文；
- 插件网络访问受声明和管理员批准控制；
- 所有高风险 CI/CD 操作进入审计；
- 私密对象的引用、搜索摘要和通知不得泄漏正文；
- Attention Item、Activity、导出包和 AI 插件必须复用同一对象权限语义；
- 第一阶段优先 TLS、静态加密、RBAC、审计和备份安全，不默认承诺全局端到端加密。

### Project / Channel 发现入口

首页按 [ADR-0025](../adr/0025-project-and-channel-discovery.md) 提供 Workspace 内的 Project 与 Channel 只读发现。服务端在一致的当前权限快照中先过滤后分页，客户端只渲染安全条目并进入既有 canonical 页面；列表不增加角色能力，也不取代最终对象读取时的复权。[ADR-0026](../adr/0026-foundation-configuration-and-membership.md) 已接通 owner 创建 Team / Project、显式初始 admin、Project admin 创建 Channel 与配置普通成员；受限 Channel 管理仍要求明确成员资格。配置 Audit / receipt 随 migration 009 保留，撤权清理下属私密授权，精确重试不复权；Workspace owner 主动交接已按 ADR-0042 接通；Project admin / 私密对象管理权交接及 Workspace 成员生命周期已按 ADR-0045 接通。统一事务准入、会话代次、锁顺序和恢复边界见[核心合同](core-contracts.md#成员准入与管理交接)；它们不增加 owner 对私密内容的访问。

## 当前仓库布局

模块化单体的职责边界应在真实变更中逐步形成：复用稳定身份与权限基础，把业务用例和事务归于对应领域。当前 `internal/goldenpath` 是正式纵向切片的集中实现，不是已经完成所有领域模块拆分；目录调整、API adapter 去重和页面拆分按[工程标准](../development/engineering-standards.md)随相关变更开展，不作为独立大重构前置任务。

当前已经建立根级 `web/` React App、唯一正式 `server/` Go module、受控 `deploy/` Compose 工件、可丢弃的 `experiments/` 和共享 `scripts/`；SDK、插件与公共契约目录只在对应产物真正进入实现时创建：

```text
RadishNexus/
├── web/
├── server/
│   ├── cmd/
│   └── internal/
├── deploy/
├── experiments/
├── scripts/
├── docs/
└── LICENSE
```

未来 SDK 和插件目录必须拥有独立许可证，不能因位于同一仓库而模糊授权边界；`deploy/` 只承载已经冻结且可复验的部署工件，不提前放置高可用、Kubernetes 或公网生产占位结构。
