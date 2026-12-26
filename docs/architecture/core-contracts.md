---
maintenance: normative
---

# 核心实体、授权与事件契约

状态：M0 契约基线，已由 ADR-0002 接受

基线日期为 2026-10-24。后续变更按各节引用的 ADR 执行。

[ADR-0032](../adr/0032-component-environment-configuration-and-authorization.md) 冻结 Component / Environment 创建、发现与 owner 环境授权管理：同环境 / 用户至多一条 active 授权，重新授予追加不可变代次，历史 Deployment 保留原授权 ID。命令沿用配置 receipt / Audit 与严格 Session 边界，expected ID / 状态防止旧页面覆盖；Component / Environment 创建事件同事务投影到主要对象，授权明细不进入普通 Activity。

[ADR-0033](../adr/0033-repository-mapping-and-component-relations.md) 冻结 Repository 最小映射与 Component 关联：Workspace owner 写入、active 成员共享读取；`source-repository` 为有人工来源的多对多关系，解除精确指向 link ID，重新关联生成新 ID。三类命令复用配置 Audit / receipt，重试前重新检查当前账户、成员资格和两端权限，旧 receipt 不复活或移除后续关系。migration 013 扩展实体注册、约束和权威备份；无 provider 网络调用或 Secret。

[ADR-0037](../adr/0037-ci-run-repository-checkout-provenance.md) 增加来源配置 / payload v2 与 migration 015。按 `effective_from_build` 严格划分旧 v1 与新 v2，v1 canonical digest 字节不变；首条 v2 的不可变 binding、CI Run、receipt、observed 的 built-from、schema 2 `ci-run.recorded`、Outbox 和 Activity 6 原子提交。Git OID 仅在关系 metadata；事件保存状态 / 原因、需重新授权的 Repository subject 与 nullable link ID。其他事件仍只接受既有 schema，恢复与正常写入共用投影器。

CI Run 公共 Current 的 `checkout` 是封闭联合：readable 的 not_collected、observed（Repository + revision）、unavailable（Repository + 受控 reason），或只有 visibility 的 restricted。Relations / Timeline 必须与之保持一致。`GET /api/v1/workspaces/{workspace_id}/repositories/{repository_id}/ci-runs` 按同源 Session 和当前对象权限返回稳定 ID 分页，不输出隐藏数量；cursor 绑定 Workspace / Repository。客户端与服务端同步升级。

Project 工单列表按 `governing_project_id` 和当前 Project 权限读取。首版返回 `ref / title / status`。当前列表同时展示负责人、优先级和显式请求的截止日期及分类。四状态沿详情校验，异常状态拒绝整页。稳定 ID 游标绑定 Workspace、操作者、Project、列表种类和规范筛选，每页重新检查权限。 [工单发现](../adr/0038-project-ticket-discovery.md) · [负责人](../adr/0046-ticket-assignee.md) · [优先级与筛选](../adr/0047-ticket-priority-and-filtering.md) · [截止日期](../adr/0053-ticket-due-date.md) · [分类与查找](../adr/0055-ticket-classification-and-project-search.md)

[ADR-0039](../adr/0039-ticket-status-transitions.md) 增加唯一 `ticket.status.change` 命令与 migration 016。Ticket 独立 `status_revision` 防止并发覆盖和重新打开后的旧请求；先按当前账户 / Workspace / Project 重新授权，再匹配 receipt，最后检查新转换。receipt 返回原 applied 状态与版本，Nexus View 同事务读取 Current 和 `capabilities.change_status`；客户端成功后重新读取当前事实。状态、receipt、schema 1 `ticket.status-changed`、Outbox 与 Activity 7 原子提交。新事件无 subject，只投影到 Ticket 并记录四个前后状态 / 版本字段；旧创建仍为 open，组件事件仍为 relation_state。创建首次 201 为 open / 1，200 精确重试返回原 Ticket 的真实当前状态 / 版本。Go、schema、Web 必须配套升级；旧非 open 基线拒绝迁移，备份恢复保留状态版本与 receipt 后显式重建投影。


## 目的

[ADR-0034](../adr/0034-ticket-component-relations.md) 增加 Ticket → Component 的人工 `affects`，复用协作 receipt；Ticket governing Project 的当前权限决定写入，反向列表先授权再分页。migration 014 的关系、receipt、事件、Outbox 与 Activity 同事务，两个关系事件只投影到 Ticket，安全事实为 `relation_state`，受控 subject 为 Component；旧来源和 Ticket 状态不变。

本文件定义 Golden Path 开始实现前必须共享的最小技术契约：稳定实体引用如何表示和解析，跨对象关系如何复用原对象权限，领域事件如何进入 Transactional Outbox，以及 Activity 如何从权威事实投影并在读取时过滤。

业务字段与状态含义以[领域模型](../domain-model.md)为准；总体模块和部署方向以[总体架构](overview.md)为准。本文件不选择 Go Web 框架、数据库访问库、HTTP 路由、ID 生成库或前端状态管理方案。

## 适用范围

初始 M0 冻结 Project、Initiative、Component、Decision、Environment 和 EntityLink 的引用能力，并用 Thread、Ticket、CI Run 和 Deployment 验证接口是否足以承载 [Golden Path](../golden-path.md)。ADR-0004 随首个正式纵向切片继续冻结了 Thread 与 Ticket 的类型前缀、最小字段和授权上下文；ADR-0006 冻结 CI Run 的类型前缀、最小来源字段和完成事实；ADR-0009 冻结显式 staging Deployment、环境级授权和原子关系边界；ADR-0017 冻结 Channel / Message 的最小身份、Message → Thread 来源和单进程实时实验语义；ADR-0018 冻结 Session 作用域的 canonical history、Message 写入与 Message → Thread 公共短请求；ADR-0019 冻结同一 Session 边界下的 Thread / Decision / Ticket Nexus View、人工确认与用户命令幂等 receipt。

M0 不支持：

- 跨 Workspace 引用；
- 插件自定义核心实体类型；
- 通过一个通用 Entity API 修改任意模块对象；
- 把 EntityLink、Activity 或事件 payload 当成目标对象副本；
- 跨实例在线解析 `entity://` URI。

## 稳定身份与引用

### 基本类型

```text
EntityType   由平台注册的、带版本治理的类型名
EntityID     当前实例内、类型内唯一、不透明、不可复用的稳定 ID
EntityRef    (type, id)
ActorRef     (kind, id?)，kind 为 user / system / plugin / import
```

M0 首批冻结以下类型名与 ID 前缀：

| EntityType | ID 前缀 | 说明 |
| --- | --- | --- |
| `project` | `prj_` | 协作与默认权限边界 |
| `initiative` | `ini_` | 有结束条件的阶段目标 |
| `component` | `cmp_` | 长期软件资产 |
| `repository` | `rep_` | Workspace 内外部 Git 代码库映射 |
| `decision` | `dec_` | 可确认、拒绝和替代的决策 |
| `environment` | `env_` | 稳定部署目标 |
| `entity-link` | `lnk_` | 带来源的跨对象关系 |
| `channel` | `chn_` | Project 内的持续协作空间 |
| `message` | `msg_` | 不可变原始讨论记录 |
| `thread` | `thr_` | 作为讨论证据的 Thread |
| `ticket` | `tkt_` | 可执行工作对象 |
| `document` | `doc_` | Project 内有不可变 Markdown 版本的文档 |
| `ci-run` | `cir_` | 一次构建或流水线运行 |
| `deployment` | `dpl_` | 一次显式记录的部署终态事实 |

Document 的 `document / doc_` 已按 [ADR-0028](../adr/0028-minimal-markdown-document.md) 进入 Go 注册表与 migration 010，Ticket → Document 的 `relates-to` 保留来源并按当前 Project 权限提供双向读取。Repository 的 `repository / rep_` 已按 ADR-0033 进入同一注册表与 migration 013；其余类型随各自字段契约冻结。前缀用于校验和诊断，不携带权限、Workspace、创建时间或存储位置。Thread 与 Ticket 的首批字段和权限上下文由 [ADR-0004](../adr/0004-project-scoped-collaboration-permissions.md) 冻结；CI Run 的来源和幂等边界由 [ADR-0006](../adr/0006-verified-jenkins-delivery-and-ci-run.md) 冻结；Deployment 由 [ADR-0009](../adr/0009-explicit-staging-deployment.md) 冻结；Channel、Message 与 messaging-origin Thread 由 [ADR-0017](../adr/0017-channel-message-boundary-and-single-process-realtime.md) 冻结；Thread → Decision → Ticket 的 Session transport 与命令 receipt 由 [ADR-0019](../adr/0019-session-scoped-thread-decision-ticket-transport.md) 冻结。

### 结构化表示

内部接口、事件和 HTTP 契约优先使用结构化引用：

```json
{
  "type": "decision",
  "id": "dec_01K4EXAMPLE"
}
```

文本、导出和调试场景可以使用等价 URI：

```text
entity://decision/dec_01K4EXAMPLE
```

规范形式满足以下条件：

- `type` 使用注册表中的小写 ASCII 名称；多个单词使用连字符；
- `id` 是不透明 ASCII 字符串，不允许 `/`、查询参数或片段；
- 输入不是规范形式时直接拒绝，不做可能改变身份的大小写或 Unicode 归一化；
- `workspace_id` 不编码进 EntityRef，而是作为每次解析的独立可信上下文；
- EntityRef 只在当前实例的数据边界内可解析，不是公共互联网 URI。

### 生命周期

- 对象创建后 `id` 不变且不复用；名称、key、slug、URL 和外部系统映射变化不影响身份。
- 同一实例的备份恢复保留 Workspace ID、EntityID、EntityLink 和事件 ID。
- 合并导入不得假定两个实例的同值 ID 表示同一对象；冲突必须产生显式映射和导入证据。
- 归档对象仍可解析，并按当前权限显示其历史状态；已删除或不可访问对象不能通过引用泄漏旧标题或摘要。
- 数据库主键可以与 EntityID 相同或分离，但数据库表名、分区和行号不得进入公共引用。

### 类型注册与解析

每个 EntityType 必须注册：

- 类型名和允许的 ID 前缀；
- 所属领域模块；
- 读取授权所需的最小属性加载器；
- 安全展示信息加载器；
- 可作为 EntityLink 起点或终点的关系规则；
- 进入 Nexus View 和 Activity 的投影规则。

注册表只统一解析，不提供通用写接口。创建、修改和状态转换仍由原领域模块验证业务不变量。未注册类型、前缀不匹配、Workspace 不匹配和不允许的关系方向必须失败，不能降级成普通 URL 或无类型 metadata。

## Initiative 的工作区归属与命令

[ADR-0066](../adr/0066-initiative-minimum-metadata-and-discovery.md) 将 Initiative 归入 Workspace。active 成员可分页读取，游标按 `ini_` 校验。仅 Workspace owner 可写。元数据编辑与状态流转各自核对 `base_revision`，编辑须保留状态和完成时间。精确重试先核对当前权限，再返回原生效版本及当前对象。

迁移 031 建表，[032](../../server/db/migrations/032_initiative_event_workspace.sql) 补齐事件约束所需的 Workspace 解析。跨工作区和缺失目标仍被拒绝。整库恢复包含目标、命令回执与可重建的 Activity。当前未开放 Initiative 关系写入，单 Project 上下文包也不包含该对象。

## 项目发现与短标识

在 `/api/v1/workspaces/{workspace_id}` 下，`GET /projects?include=key` 在每个项目条目顶层返回 `key`。省略参数时保留原来的 `ref`、`title` 和 `status`。Channel 目录不接受此参数。决策列表从单独获准读取的项目配置展示短标识。页面定位、授权和游标仍按稳定 ID 处理。[项目发现](../adr/0067-project-discovery-key.md) · [决策列表](../adr/0068-project-decision-heading.md)

仅 [我的工单](../adr/0069-my-ticket-project-key.md) 接受 `project_key` 选项。单个 `include` 参数可从 `due_date,classification,project_key` 按原顺序选取非空子集。请求短标识时在 `project.id` 与 `project.name` 旁返回 `project.key`。Project 工单列表不接受 `project_key`。返回字段的选择不改变排序、分页或权限。

## Ticket 负责人合同

[ADR-0046](../adr/0046-ticket-assignee.md) 增加 migration 021、独立 `assignment_revision`、`ticket.assignee.set` receipt 和 `ticket.assignee-changed` schema 1。`GET / POST /api/v1/workspaces/{workspace_id}/tickets/{ticket_id}/assignee` 与 `/assignee/candidates` 复用当前 Workspace / Project 准入、严格 JSON、CSRF 和 no-store；候选 cursor 绑定操作者、Workspace 与 Ticket。Project Ticket 发现行增加必填可空 `assignee`，与详情使用相同资格谓词。旧创建与状态响应不承担分配响应职责。

新动作绑定两个 Ticket 版本及目标 lifecycle / Project management 代次；清空明确传 null 与目标代次字符串 `"0"`。精确重试重查操作者当前写权后只返回原事实，后续终态和目标失权不重演旧分配。真实变更与事件、receipt、Outbox、Activity 原子提交。原始事件只保存前后身份与相邻版本，时间线仅位于 Ticket。成员失权保留记录与历史，不授予任何权限。负责人切片首次采用 Activity 9 与 v2 包。 · [上下文迁移手册](../../deploy/context-package.md)

## Ticket 优先级与筛选合同

[ADR-0047](../adr/0047-ticket-priority-and-filtering.md) 增加 migration 022、独立 `priority_revision`、`ticket.priority.set` receipt 和 `ticket.priority-changed` schema 1。优先级 GET / POST 复用当前准入、写权、严格 JSON、CSRF 与 no-store；POST 绑定优先级和状态版本，原子写入事件 / receipt / Outbox / Activity 10，精确重试只确认原 applied 事实。事件 `priority` 四字段保存前后枚举与相邻版本；详情、列表和导出均严格校验枚举。

Project 工单列表增加必填 `priority`，支持 `status / assignee / priority` 三组单选 AND 条件，先 SQL 筛选再按 ID 升序分页。Ticket 专用 v2 cursor 绑定 Workspace、Project、操作者及规范筛选；旧 Ticket cursor 失效，其它 discovery cursor 保持原合同。cursor 不能代替当前授权，跨页不是冻结快照。Go / Web / CLI / schema 与 v3 包配套升级，严格读取旧 v1 / v2，不降级丢失历史。

Workspace「我的工单」按当前 Session 的用户和 Project 可读权限筛选活跃项目中的待处理工单，再按稳定 ID 分页。游标绑定 Workspace、操作者和列表类型。项目状态看板按四种状态分别调用 Project 工单列表，沿用各自游标与既有筛选合同。 [我的工单合同](../adr/0052-workspace-my-tickets.md) · [看板实现](../../web/README.md#project-工单浏览)

## Ticket 截止日期合同

[ADR-0053](../adr/0053-ticket-due-date.md) 通过 migration 026 增加 PostgreSQL `DATE` 与独立 `due_date_revision`。详情 GET / POST 复用 Session、当前 Project 准入和写权，使用公历 `YYYY-MM-DD` 或显式 `null`。POST 比较日期和状态版本，在 Ticket 锁内提交 `ticket.due-date.set` receipt、`ticket.due-date-changed` schema 1、Outbox 和 Activity 14。精确重试检查当前写权后核验原回执。

Project 与「我的工单」列表只在 `include=due_date` 时返回必填可空字段。Ticket Nexus View 使用同一参数加入当前权限可见的变更历史。Go / Web / CLI 配套交付，v7 包承载当前日期和连续历史，v1～v6 按原 profile 校验后归一化为空 / 1。 [上下文迁移手册](../../deploy/context-package.md)

## 消息来源与工单执行讨论

[ADR-0054](../adr/0054-message-to-ticket-and-execution-discussion.md) 增加 `Ticket --started-from--> Message` 和 `Ticket --relates-to--> Thread`。原 Decision 来源采用 `ticket.created` schema 1，Message 来源采用 schema 2。创建、关联和解除各有独立 receipt，写入关联、事件、Outbox 和 Activity 同事务提交。两端权限决定关联读取和讨论历史可见性。migration 027、Activity 15 和 v8 单 Project 包配套交付。 [上下文迁移手册](../../deploy/context-package.md#消息转工单与执行讨论)

Ticket 详情的 `source_message` 有三种返回形式。字段省略表示工单来自已接受的 Decision，有值时可沿消息定位信息回查，显式 `null` 表示来源受限。受限时 Web 只提示当前无权查看来源，隐藏来源类型与跳转入口。[服务端响应](../../server/internal/platform/httptransport/collaboration.go) · [来源摘要验收](../status/reviews/2026-12-14-message-recovery-and-handoff.md#消息工单恢复)

## Decision 最小拒绝

[ADR-0048](../adr/0048-decision-lifecycle-and-rejection.md)增加唯一 decision.reject 命令与 migration 023，复用现有 rejection_reason；接受 / 拒绝先按当前账户、Workspace、Project 与全部 evidence 重新授权，再以同一 Decision 排他锁和 proposed 状态裁决。该切片无内容修改、重开或回转，旧接受 body / canonical digest / receipt 不变；提案精确重试返回同一 Decision 的真实当前状态。决定时间在锁内取数据库时间并严格递增，原状态、receipt、schema 1 decision.rejected、Outbox 与 Activity 11 原子提交。

ADR-0048 引入 nullable rejection_reason、三状态和 v4 拒绝历史；拒绝事件只含 status，无 subject，只投影到 Decision，理由按 Decision 当前权限读取。后续的[替代](#decision-最小替代)增加第四种状态，[人工复核](#decision-最小人工复核)独立追加评估历史。

## Decision 最小替代

[ADR-0049](../adr/0049-decision-supersession.md) 增加 migration 024 和唯一 `decision.supersede` 命令。`POST /api/v1/workspaces/{workspace_id}/decisions/{old_decision_id}/supersession` 严格绑定 operation、新 Decision、双方 base revision、理由和明确确认。同 Workspace / Project 的两个 accepted Decision 通过当前决策权与双方全部 evidence 权限后，按 ID 升序锁住双方；新 → 旧建立不可变 active supersedes，旧变 superseded、新保持 accepted，双方 decision_revision 各 +1。每个端点至多一个前驱 / 后继，不分叉、成环、移除或改写。

proposed / accepted / rejected 初始版本分别为 1 / 2 / 2；参与替代后 accepted 为 3，superseded 为 3 或 4。原接受字段与 decided_at 不改，updated_at 由替代历史解释。理由权威存于 EntityLink 严格 metadata，双方可读才展示；不进入事件。旧状态、双方版本、link / metadata、receipt、单条 schema 1 decision.superseded、Outbox 与双方 Activity 12 原子提交。事件 primary 为旧 Decision，显式投影双方各自版本和另一端 subject，不向其它邻居传播。

ADR-0049 增加必填的 `decision_revision` 和第四种状态 `superseded`。结合 ADR-0050，当前 [DecisionCapabilities](../../server/internal/goldenpath/query.go) 包含 `accept`、`reject`、`create_ticket`、`supersede`、`review`、`retry_decision` 和 `retry_ticket_creation`。首次操作资格和原请求重试权限分别判断。原接受请求重试可返回当前的 `superseded` 状态。建单在核对当前贡献权限后检查原回执，只有新请求才要求来源仍为 `accepted`。已有工单保留原来源，建单与替代的事实时间在决策锁内确定。

ADR-0049 的 v5 包保留版本、关系理由、双对象历史和创建时有效的 Ticket 来源，严格读取旧 v1～v4，原 digest 不变；历史导入不伪造原生 receipt 或 Outbox。Go / Web / CLI / schema 024 / Activity 12 配套停写升级，旧 023 备份只能使用匹配工件恢复空目标后再显式迁移。验证与限制见[实施记录](../status/reviews/2026-11-02-decision-supersession.md)。


## Decision 最小人工复核

`decision.review` 在原 Decision 锁内绑定 accepted 版本和全部当前可读证据，并原子提交 receipt、不可变 `decision.reviewed`、Outbox 与 Activity 13。复核追加历史，原状态、版本与 `updated_at` 维持原值。复核详情通过独立权限过滤分页读取，普通 Timeline 继续承载原有历史。v6 在事件重放中验证复核时点和证据闭包，导入保留原时间和历史身份。 [ADR-0050](../adr/0050-decision-manual-review.md)

`review` 允许针对当前已接受结论发起复核。决策被替代后，`review` 为 `false`。当 `retry_decision` 仍为 `true` 时，原提交者可请求核验原复核。写入和精确重试都要核对当前决策权、原讨论及请求携带的补充讨论读权，核对通过才读取回执。重试返回复核时的事件与版本。历史读取按每条复核所需的全部证据过滤，失权记录不占分页名额。[能力计算](../../server/internal/goldenpath/postgres/nexus_view.go) · [复核读写](../../server/internal/goldenpath/postgres/decision_review.go)

## 授权解析

### 统一入口

服务端所有引用消费者都调用同一授权决策入口，至少传入：

```text
principal
workspace_id
entity_ref
capability
request_context
```

`capability` 是对象模块声明的具体能力，例如 `discover`、`read`、`link-from`、`link-to` 或 `decision.accept`。UI 是否展示按钮不参与授权结论。

授权解析可以在受信服务端读取做决策所需的最小权限属性，但在 `read` 通过前不能加载或返回目标标题、摘要、参与者、正文、外部 URL 等展示内容。

### 投影结果

关系、Nexus View 和 Activity 使用三种结果：

| 结果 | 使用条件 | 可返回内容 |
| --- | --- | --- |
| `visible` | 当前主体可以读取关系和目标 | 经过目标模块安全展示器生成的字段 |
| `restricted` | 当前对象允许显示存在一条不可展开的受限关系 | 仅固定文案和 `restricted: true` |
| `hidden` | 关系本身不可发现，或上下文不允许占位 | 完全省略 |

默认受限占位符不得包含目标 EntityRef、类型、标题、摘要、参与者、时间、来源系统或外部 URL，也不能区分“无权访问”“已删除”和“暂不可用”。关系类型只有在原对象模块明确证明不会泄漏敏感语义时才可以显示；默认不显示。

搜索、通知、全局 Activity、Attention Item、导出和 AI 上下文没有一个用户正在读取的安全来源对象，因此对不可读目标使用 `hidden`，不能用受限占位符扩大可发现范围。

### Component 与 CI Run 的 M0 读取

- Component 当前没有 restricted 可见性或对象成员字段；同一 Workspace 的活跃成员可以读取，非成员、暂停成员和跨 Workspace 主体不可发现。
- CI Run 的读取能力来自其稳定 `component_id` 归属；只有当前主体能读取 Component 时才可以读取 CI Run。owner Team 只表达责任，EntityLink、Project 和 Jenkins source 都不授予该读取能力。
- CI Run Current 只投影 status、开始/完成/记录/更新时间和经当前权限解析的 Component；不返回 source ID、external run key、delivery receipt、digest、Secret、原始 payload 或未经治理的外部 URL。
- `ci-run.recorded` Timeline 可以显示通用 `plugin` actor kind，但在来源展示协议冻结前隐藏 plugin/source ID。精确边界见 [ADR-0007](../adr/0007-component-scoped-ci-run-read.md)。

### Environment 与 staging Deployment 的 M0 写入

- Environment 是 Workspace 级稳定部署目标；classification 创建后不可修改。owner Team 表示责任，不授予部署能力。
- staging Deployment 只由明确用户的独立 command 记录。调用者必须是 active Workspace 成员，并持有目标 Environment 的 active 显式授权；Project 角色、Component、EntityLink、CI source 或 plugin actor 均不授予该能力。
- 目标必须是 active staging Environment，来源必须是 succeeded CI Run。CI Run 写入路径不调用 Deployment，production 也不能通过改名或普通参数进入该 command。
- Deployment 是不可变终态事实，同一 Environment 与 CI Run 组合唯一；它保留 authorization、actor、source 和时间，但不冒充外部执行日志或通用 Audit。
- 成功命令原子写入 Deployment、receipt、asserted user `deploys` 关系、`deployment.recorded`、Outbox 和 Activity。事件只保留 status、Environment 与 CI Run 引用。首次与精确重试都复核当前读取和环境写授权，receipt 不授予能力；同一 Environment / CI Run 的不同操作仍冲突。初始领域边界见 [ADR-0009](../adr/0009-explicit-staging-deployment.md)，公共入口和重试扩展以 [ADR-0031](../adr/0031-session-scoped-staging-deployment-recording.md) 为准。

### Environment 与 Deployment 的 M0 读取

- Environment 当前没有 restricted 可见性或对象成员字段；同一 Workspace 的 active 成员可以读取，非成员、暂停成员和跨 Workspace 主体不可发现。归档不会隐藏已有 Deployment 历史。
- Deployment 只有在当前主体同时能读取目标 Environment 与来源 CI Run 时才可读取；环境级部署授权只控制写命令，不控制历史发现。
- staging 环境详情按完成时间从新到旧列出已有部署，包含已归档的 staging 环境。每页在当前读权下先过滤，再返回可读部署的终态、完成时间与来源 CI Run 引用。生产环境不提供这个列表。[ADR-0064](../adr/0064-staging-environment-deployment-history.md)
- Deployment Current 只返回终态、started / completed / recorded 时间、Environment 和来源 CI Run；Relations 与 Timeline 再次复用当前权限，不返回 authorization、调用 source、Jenkins receipt、digest、Secret、原始 payload 或外部 URL。
- 不可读 Deployment 统一返回 not-found；未来 Environment 或 CI Run 权限收紧后，不能返回残缺 Current 暗示其存在。精确边界见 [ADR-0011](../adr/0011-workspace-scoped-deployment-read.md)。

### EntityLink 写入

创建 EntityLink 必须同时满足：

1. 调用主体可以读取起点和终点，或拥有对应模块显式授予的受控引用能力；
2. 分别通过 `link-from` 和 `link-to`；
3. 关系注册表允许该类型方向和 `relation_type`；
4. 插件 scope、导入权限或系统规则允许声明对应 `origin` 与 `assertion`；
5. 操作写入审计，并与 EntityLink 及领域事件保持事务一致。

能够读取起点不自动获得终点的 `read` 或 `link-to`。插件也不能以 `derived` 为名绕过两端权限、Workspace 或关系类型校验。

### 不存在与无权限

直接解析未知或不可发现 EntityRef 时，外部 API 默认返回不可区分的“未找到”结果。只有用户已获准读取来源对象，并且来源模块明确允许显示受限关系时，才返回上述通用占位符。

权限缓存必须至少按 Workspace、主体和能力隔离。成员、角色、对象可见性、关系任一端权限或插件 scope 变化后，相关缓存、搜索、通知和 Activity 投影必须失效或在读取时重新判定。

## 领域事件 envelope

### 规范结构

```json
{
  "event_id": "evt_01K4EXAMPLE",
  "event_type": "decision.accepted",
  "schema_version": 1,
  "workspace_id": "wrk_01K4EXAMPLE",
  "actor": {
    "kind": "user",
    "id": "usr_01K4EXAMPLE"
  },
  "source": {
    "kind": "web",
    "id": null
  },
  "primary_entity": {
    "type": "decision",
    "id": "dec_01K4EXAMPLE"
  },
  "project_ref": {
    "type": "project",
    "id": "prj_01K4EXAMPLE"
  },
  "correlation_id": "cor_01K4EXAMPLE",
  "causation_id": "evt_01K4PREVIOUS",
  "occurred_at": "2026-08-28T08:00:00.000Z",
  "payload": {}
}
```

字段规则：

- `event_id` 全实例唯一、不可变，是消费者幂等键；
- `event_type` 使用 `<domain>.<past-tense-fact>`，版本只放在 `schema_version`；
- `workspace_id` 必填，事件中的所有 EntityRef 必须属于该 Workspace；
- `actor` 表示授权并导致变化的主体，`source` 表示 `web / api / plugin / system / import` 等入口，两者不能互相替代；
- `primary_entity` 是变化的主要业务对象，不表示事件只能投影到一个对象；
- `project_ref` 只在存在真实 Project 上下文时填写，不作为权限继承依据；
- 根操作创建新的 `correlation_id` 且不填写 `causation_id`；后续事件沿用 correlation 并指向直接原因事件；
- `occurred_at` 使用 UTC 和固定精度，表示权威业务变化发生时间；
- `payload` 由 `event_type + schema_version` 定义，只包含重建投影所需的最小事实。

通用 envelope 和 payload 都禁止写入 Secret、Token、完整消息正文、完整文档、未脱敏外部响应或仅为 UI 方便而复制的标题快照。消费者需要展示内容时，通过 EntityRef 和当前主体权限读取原对象。

### 事务与 Outbox

一次成功业务变化必须在同一 PostgreSQL 事务内写入：

1. 权威业务状态；
2. 不可变领域事件事实；
3. 需要异步消费时的 Outbox 投递意图。

领域事件事实与投递状态在逻辑上分离：事件内容不可修改，投递尝试、租约、下次重试时间和死信状态可以变化。物理实现可以是一张表或多张表，但不能因清理已投递 Outbox 而失去 Activity 重建和备份恢复所需的事件事实。

外部网络调用不得发生在业务数据库事务中。消费者按 `event_id` 幂等处理；重复、乱序和进程崩溃后的再次投递都属于正常输入。M0 仍以业务表保存当前状态，不采用 Event Sourcing。

外部 Webhook 的 delivery ID 是来源作用域内接收命令的幂等身份；只有首次有效处理才创建 CI Run 和领域事件。它不能替代平台 `event_id`，也不能直接成为 EntityID。同一 Workspace、source 与 delivery ID 的 payload digest 必须一致；不一致时 fail closed，不能覆盖 receipt 或把冲突伪装成成功重复。已验证 Jenkins delivery 的精确事务与停止线见 ADR-0006。

### 导入历史与外部副作用

[ADR-0044](../adr/0044-portable-project-context-package.md) 将导入事实封装为 `context.history-recorded` schema 1：actor 是本次真实导入负责人，source 为 import 批次，发生时间为本次接纳时间；原事件类型、作者、发生时间、事实及因果关系保存在受约束、不可变的历史来源中。目标 ID 全部映射，原 client operation / receipt 不进入目标幂等空间。导入 receipt 绑定包摘要、目标身份、操作者、operation 与权限计划。

导入历史不写历史 Outbox，数据库禁止为这些事件添加投递；不会重新发通知、调用 provider 或执行历史命令。Activity projection 从 8 起在同事务导入和全量重建时读取来源事实（当前 12 同时支持负责人、优先级、Decision 拒绝与替代历史），并保留 `imported` 标识；原始作者 / 时间只用于历史解释。所有来源、时间线和关系读取继续验证当前对象权限。正常 web 事件与 receipt 保持既有约束，不以导入例外伪造原生动作。

## Activity 投影

### 职责

Activity 解释“发生了什么”，不接受普通业务写入，也不反向驱动 Decision、Ticket、CI Run 或 Deployment 状态。投影器只消费显式允许的领域事件类型，并为相关实体生成时间线项。

最小投影字段：

```text
workspace_id
target_ref
event_id
activity_type
actor_ref
occurred_at
subject_refs
projection_version
safe_facts
```

`safe_facts` 只能保存事件中允许长期保留的非敏感事实，例如状态从 `proposed` 变为 `accepted`；不得保存目标标题、消息正文、Secret、插件原始响应或预先展开的权限敏感摘要。

### 可重建与幂等

- 投影唯一键至少包含 `projection_version + event_id + target_ref`；重复消费不得生成重复时间线项。
- 重建读取保留的领域事件事实和必要的权威历史记录，不读取旧 Activity 作为来源。
- 投影版本变化时写入新版本或原子替换完整目标范围，不能向用户暴露半新半旧时间线。
- 删除 Activity 缓存不影响业务事实、审计或 Outbox 投递状态。
- 备份必须覆盖业务状态、稳定 ID、EntityLink、重建所需事件事实和审计；恢复后重新投影应得到等价关系与时间线。

### 读取过滤

查询时间线时先确认 `target_ref` 可读，再对每个 `subject_ref` 使用当前权限重新判定。权限已撤销时，旧投影中的引用不能继续暴露缓存标题或摘要。对象页可以按授权解析规则显示通用受限占位符；全局 Activity、通知、搜索和导出则隐藏不可读项或敏感关联。

Ticket 通用历史支持独立分页，每页在同一快照内核验工单和 subject。不可读的执行讨论整条省略，再按时间和事件 ID 倒序取页。构建关联沿专用历史读取。[Ticket 历史分页](../adr/0059-ticket-activity-pagination.md)

### 正常更新与协作对象反向发现

[ADR-0022](../adr/0022-transactional-activity-and-incoming-relations.md) 将首批五类 Activity 事件接入同一业务事务；投影完成与业务提交一致，失败整单回滚。显式重建先取得投影表写入排他锁，再读取新的源事件快照，保留完整版本并避免覆盖并发提交。投影版本 5 时，事件映射已覆盖 `document.created` 与 `document.revised`，以及 ADR-0032 的 `component.created` / `environment.created`；恢复历史通过 revised 事件记录来源版本。ADR-0033 增加 `repository.created`、`component.repository-linked` 与 `component.repository-unlinked`；创建投影到 Repository，关系事件的主要对象为 Component，Activity 只投影状态与受控对象引用，精确 link ID 保存在源事件中，不复制外部 URL / 身份。ADR-0034 增加 `ticket.component-linked` 与 `ticket.component-unlinked`，只投影到 Ticket，使用 `relation_state` 和受控 Component subject，不扩散到共享组件时间线。授权管理明细只进入配置 Audit，不进入普通 Activity。旧数据仍由显式重建补齐，不随启动自动执行。

当前投影版本为 17。工单截止日期、执行讨论、分类和构建关联分别保留其权威事件与回执。普通 Timeline 按各对象合同过滤事件和 subject。Decision 复核及工单的构建关联历史分别使用专用入口。投影默认面向事件主要对象，Decision 替代显式投影到双方。 [截止日期](../adr/0053-ticket-due-date.md) · [执行讨论](../adr/0054-message-to-ticket-and-execution-discussion.md) · [分类](../adr/0055-ticket-classification-and-project-search.md) · [构建关联](../adr/0056-ticket-ci-run-traceability.md)

Thread ← Decision、Decision ← Ticket 从同一权威 EntityLink 反向读取。可读关系明确标注 `direction`。不可读反向目标完全隐藏，既有受限 evidence 占位省略方向与目标信息。旧详情返回完整关系。新 Web 使用精简详情保留来源和直接替代关系，再按 `(created_at, link_id)` 读取可增长的关联。入向页使用 schema 030 的部分索引。原讨论的交付查询逐跳检查当前可达性，沿独立入口读取。 [反向关系](../adr/0022-transactional-activity-and-incoming-relations.md) · [核心关系分页](../adr/0058-nexus-view-relation-pagination.md) · [原讨论的交付追溯](../adr/0057-thread-delivery-trace.md)

## Outbox、Activity 与 Audit 分工

| 记录 | 主要用途 | 是否权威业务状态 | 是否可重建 | 主要读取者 |
| --- | --- | --- | --- | --- |
| 业务记录 | 保存对象当前状态与领域历史 | 是 | 否 | 原领域模块 |
| 领域事件事实 | 描述已发生的业务变化 | 对变化事实权威 | 否；由业务事务原子产生 | 投影器和受控消费者 |
| Outbox 投递状态 | 可靠异步交付和失败恢复 | 否 | 可从待投递事件重新建立 | 后台任务与运维 |
| Activity | 用户可见、权限过滤的时间线 | 否 | 是 | 产品 UI 和 API |
| Audit | 安全操作、授权判断和高风险证据 | 对审计证据权威 | 否；按审计策略保留 | 管理员和安全流程 |

一项操作可以同时产生领域事件、Activity 和 Audit，但它们的 payload、保留周期和读取权限分别定义，不能通过复制同一 JSON 假装职责相同。

## 最小 Document 合同

[ADR-0028](../adr/0028-minimal-markdown-document.md) 冻结 Project 作用域 Document、不可变 Markdown revision、base revision 冲突、恢复追加、单一服务端安全解析、Ticket 来源关系以及新增 HTTP 面。版本是文档内编号，不是独立 EntityRef；正文中的引用不自动建立关系或授予权限。写入复用既有 collaboration receipt 范围。`applied_revision` 标识原操作产生的修订，随后单独读取当前正文。另一成员继续保存后，精确重试仍返回原版本。恢复请求受基线和来源版本共同约束，改变其中任一项都不能复用原操作标识。[恢复重试回归](../../server/internal/goldenpath/postgres/document_integration_test.go)

Ticket 和 Document 详情 GET 可选 `capabilities=document`。服务端在同一读取事务内核验对象读权，并按 Project 状态与当前成员角色分别返回 `data.capabilities.create_document` 或 `data.capabilities.write_document`。省略参数时沿用原响应。写命令执行时重新核验权限、版本与幂等条件。[ADR-0065](../adr/0065-document-write-capabilities.md)

Document / revision、关系、receipt、领域事件和必要 Outbox 纳入权威恢复范围；展示树可重建，Activity 仍从事件重建。Go / SQL 注册表、resolver、版本 2 projector、Session HTTP 与 Web adapter 已按该合同接通；精确字段和事件以 ADR 为准，实际验收范围见[实施记录](../status/reviews/2026-09-26-markdown-document.md)。

## 基础配置命令

[ADR-0026](../adr/0026-foundation-configuration-and-membership.md) 冻结 Team / Project / Channel 创建及首批普通成员管理。配置命令复用当前用户、Workspace、Project 和窄权限语义，明确初始 admin 与频道成员；引用、Workspace owner 或重放 receipt 均不提供额外权限。

配置状态、不可变 Audit 与 receipt 在同一事务提交；Project / Channel 创建同时生成最小事件、Outbox 和 Activity。成员变更明细、初始授权与撤权清理只进入受控 Audit，不进入普通 Activity 或 DTO。成员写入使用预期状态检测并发变化，精确重试仅确认原操作已处理，前端随后读取当前状态。新表属于必须保留的权威备份数据，Session 和一次性邀请仍按既有恢复边界处理。

## 成员准入与管理交接

[ADR-0045](../adr/0045-membership-lifecycle-and-management-handoff.md) 与 migration 020 扩展成员生命周期、Project 管理员和 restricted Channel / Thread 局部 manager。管理动作先预览当前可见事实和代次，再凭明确确认与原计划摘要提交；apply 在事务中重新判定。普通成员增补、管理责任交接、退出清理使用同一组作用域约束，不把 Workspace owner、Project admin 或局部 manager 变成内容超级权限。精确字段和合法动作以 ADR 附表为准。

Session adapter 产生携带 `MembershipRevision` 和 `SessionID` 的受验证主体，浏览器不能提交或选择准入代次。业务事务经 `workspaceauth` 先取得 schema 共享锁，再取得 Workspace 协调锁，最后复查账户、Session、membership 与对象权限；配置与成员写取排他协调，普通业务取共享协调。锁等待预算 5 秒；schema migration 排在 Workspace 锁之前。已持授权事务可以先结束，停权提交后迟到旧代次不能继续。SSE 每批短事务复权，空闲 heartbeat 保持 15 秒边界，不在长连接上持锁。

暂停 / 退出递增生命周期并更新本 Workspace 的会话有效起点；恢复不让旧 Session 复活。协作授权保留或清除、Deployment 撤销、受控成功 Audit / receipt 同事务提交，不新增管理 Activity / Outbox。操作结果查询只以当前全局 Session 返回本人固定历史摘要，正式退出后仍可确认已提交事实，不恢复 Workspace 读取。管理审计在当前管理权和对象读取权过滤后分页，不返回隐藏总数。

权威备份保存成员状态、代次、局部管理角色及 Audit / receipt；Session 和未兑换邀请仍排除。019 与 020 不滚动兼容，须停写升级；旧备份先以匹配旧工件恢复空目标，再显式迁移。该成员管理切片未改变 `.nexus` profile；当前格式由 ADR-0047 承接，仍不传递源 ACL；导入目标负责人取得初始管理责任，历史作者保持不可激活。

## Canonical Message query

正式 application query 以 Channel 和当前用户 `Principal` 为作用域，直接读取权威 Message 表。它不是 Activity、实时 replay 或搜索投影：

- 每页先按当前 Workspace、Project 与 Channel 权限判定；归档 Channel 保留历史读取，权限撤销或跨 Workspace 查询保持不可发现；
- root Message 在 Channel 可读时返回；带 `thread_id` 的回复还必须通过该 Thread 的当前读取权限，不可读回复在应用分页前直接隐藏，不形成占位或数量侧信道；
- 稳定总序为 `(created_at, message_id)`；首次读取选择最新一页，页内按时间正序返回，向前翻页使用最旧一项的 exclusive `before` keyset，Message ID 负责同一时间戳的确定性决胜；
- application page size 必须在 `1..100`，只有确实存在更旧的可读 Message 时才返回 older boundary；客户端在实时恢复或重新进入 Channel 时重新读取最新页；
- 可读 Message DTO 只包含稳定 ID、Channel、可选 Thread、作者、原始正文与服务端创建时间，不返回 `client_operation_id`、事件、Outbox 或内部实时 cursor；
- application boundary 的时间与 Message ID 只是内部查询结构。正式 HTTP transport 已按 ADR-0018 将其编码为不透明、版本化的 cursor，并继续重新授权；cursor 本身不授予读取权，也不是数据库 offset、快照令牌或实时 replay cursor。

## Golden Path 契约走查

本节描述目标契约与已落地切片的衔接，不表示全部消费者和用户入口已经完成。当前实现与缺口以[当前状态](../status/current.md)为准；正常更新和首批双向发现已按 ADR-0022 接通，浏览器验收与完整场景成熟度仍分别记录。

1. 用户在 Project Channel 发送不可变 Message；重复 `client_operation_id` 与同正文只返回既有 Message，不同正文冲突。正式 application service 已将 Message、`message.created` 与 Outbox 原子提交，事件和 Activity 不复制正文。
2. 用户从 Message 发起 Thread；正式 application service 已将 Thread、`started-from` EntityLink、`thread.started` 与 Outbox 原子写入，并同时通过当前 Channel、Project 与 Thread 权限，不让引用扩大可见性。
3. 用户从私密 Thread 创建 Proposed Decision。Decision、用户命令 receipt 与 `derived-from` EntityLink 在同一事务写入；该关系是 `asserted + user`，因为 `derived-from` 是业务语义，不代表自动推导。相同 target 与 operation ID 的相同 canonical payload 返回原 Decision，payload 变化冲突。
4. Decision 草案必须保留 evidence 引用。当前正式写入产生 `decision.proposed`，在同事务投影到 Decision；Thread 通过 incoming Relations 发现该 Decision。`entity-link.created` 与向 Thread Timeline 投影后续事件仍未落地，扩展时另行冻结事件、correlation 与目标投影合同，不为反向读取复制关系事实。
5. 有确认权限且能读取全部 evidence 的人通过显式确认接受 Decision，产生 `decision.accepted`。Project 管理角色不自动穿透 restricted Thread；系统生成内容只能保留为草案，不能作为 actor 完成接受。精确 retry 仍重新检查当前 evidence 权限，receipt 不授予能力。
6. 从 Decision 创建 Ticket 时，Ticket、用户命令 receipt 与 `implements` 关系保留创建来源。成员打开 Decision 时，失去读权的证据 Thread 显示为通用受限占位。另行关联的执行讨论遵循双端读权，失权后整条关系从工单的讨论列表中隐藏，对应的讨论关联事件也从 Ticket Activity 中省略。[决策发现与证据读权](../adr/0040-project-decision-discovery.md) · [工单执行讨论](../adr/0054-message-to-ticket-and-execution-discussion.md)
7. Jenkins 重复发送同一 delivery 时只产生一个 CI Run；相同幂等键的 digest 变化直接冲突。正式核心只接收已经完成来源验证与字段映射的 delivery，并把 receipt、CI Run、`ci-run.recorded` 和 Outbox 原子提交；[ADR-0030](../adr/0030-authenticated-jenkins-delivery-adapter.md) 的 adapter 负责受控来源、签名 / 重放、有限重试与脱敏运行记录，不阻塞聊天和 Decision 写入；持久采集与通用安全 Audit 仍未完成。
8. 构建成功只更新 CI Run。只有 active 用户持有目标 Environment 的显式授权后，才能按 [ADR-0031](../adr/0031-session-scoped-staging-deployment-recording.md) 通过独立 Session command 原子记录 staging Deployment、receipt、`deploys` 关系、`deployment.recorded`、Outbox 和 Activity；精确重试复核当前读取与写授权后返回原结果，该 command 不执行外部部署。
9. 备份恢复保留所有稳定 ID、关系来源、事件 correlation 和审计；Activity 可以重新投影且不产生重复项。

## M0 验证清单

M0 实验与正式纵向切片累计必须证明：

- 重命名 Project 或 Component 后旧 EntityRef 仍可解析；
- 不同 Workspace 的两端不能创建 EntityLink；
- 公开 Ticket 关联私密 Thread 时不泄漏 Thread 的类型、ID、标题、摘要和参与者；
- 重复或并发 Message command 不产生重复 Message；相同幂等键的正文变化必须冲突；
- 重复 Thread → Decision、Decision acceptance 与 Decision → Ticket 用户命令只产生一组权威结果、事件和关系；相同幂等范围的 payload 变化必须冲突，权限撤销后精确重试也不能依赖 receipt 取回结果；
- 实时连接断线可在有界窗口内补发；游标过期或进程变化时要求 canonical 重同步；
- Channel 权限撤销后空闲实时订阅也会关闭，且不再发送 Message 正文；
- 权限撤销后 Nexus View、Activity、搜索和通知不继续返回缓存内容；
- 重复事件和重复 Jenkins delivery 不产生重复 EntityLink、CI Run 或 Activity；
- Activity 清空并重建后，顺序、来源和目标关系与重建前等价；
- 清理已完成的投递状态不会破坏事件事实、备份或 Activity 重建；
- CI Run 成功不会自动产生 Deployment；
- 无授权用户、非 staging Environment 和非成功 CI Run 不能产生 Deployment；事件或关系失败时整单回滚。

## 后续仍需决定

- EntityID 的具体生成算法，以及其余尚未冻结的类型前缀；Document 前缀、业务合同、正式注册与存储已按 ADR-0028 落地；
- 后续对象的 PostgreSQL 表、约束、索引，以及事件事实和投递状态的保留与演进策略；
- 关系类型注册表的完整方向、基数和 metadata schema；
- Team 角色继承、对象分享、跨 Project 转换和管理员 break-glass 策略；
- 领域事件保留、压缩和 projection version 迁移策略；
- Activity 异步消费的实际触发条件、对象 Timeline 分页和跨对象分发，以及首批协作对象之外的关系分页；
- 其余公共 HTTP / OpenAPI 契约和并发控制字段；canonical Message 列表 opaque cursor 已由 ADR-0018 冻结，ADR-0020 的进程内实时 cursor 不是公共列表游标，不能互换；
- 消息、事件、receipt、Audit 与导出分别需要的保留、归档、受控脱敏和删除标记；在独立合同冻结前不修改现有不可变约束或清理权威数据。

这些事项必须通过后续纵向切片验证，不能由 Web 框架或 ORM 默认行为替项目作出决定。
