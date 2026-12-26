# ADR-0066：Initiative 最小元数据与 Workspace 发现

状态：已接受；首片已实施，正式 HTTPS fixture 验证待补

日期：2026-12-20

## 背景

路线图 M1 要求 Team、Initiative 和 Component 的最小元数据。当前仓库只注册了 `initiative / ini_` 稳定引用，尚无 Initiative 表、服务、HTTP 合同或 Web 入口。领域模型已经冻结标题、摘要、目标结果、负责人、责任 Team、状态、健康度和时间字段，但没有定义 Workspace 读取范围、写入资格、幂等命令或分页发现。

Initiative 表达跨 Project、Component、Ticket、Document 和 Decision 的阶段目标。它不能退化为 Project 的别名，也不能借 EntityLink 自动继承权限。首片需要先建立独立的 Workspace 作用域和状态不变量，再接入跨对象关系。

## 决定

### 首片目标

首片形成一个可验证的 Initiative 最小纵向切片，包含以下内容：

- Workspace 作用域的 Initiative 持久化对象。
- owner 创建和管理 Initiative 的正式入口。
- active Workspace 成员分页发现可读 Initiative，并打开详情查看只读摘要。
- `title`、`summary`、`desired_outcome`、`owner_user_id`、`owner_team_id`、`status`、`health`、`start_at`、`target_at` 和 `completed_at` 的严格校验。
- `active`、`completed`、`canceled` 的状态不变量和不可逆终态。

周期更新、过期提醒、Attention Item、通用 Timeline、评论、附件和多人协作不属于本首片。

### 权限边界

- 读取需要当前 Workspace 的 active membership。列表和详情只返回当前成员有权读取的 Initiative 摘要。
- 创建、编辑元数据和状态变更需要当前 Workspace owner。Project admin、责任 Team、Initiative owner 字段、EntityLink 或旧操作回执都不授予写权。
- 读取 DTO 不返回 Workspace 成员目录、邮箱、授权明细或隐藏关系。`owner_team_id` 作为责任归属的安全元数据返回，不开放 `/teams` 目录，也不授予任何 Project、Component 或 Environment 权限。
- 失去 Workspace membership 时，列表、详情和后续写入均按当前权限重新判断。关系或缓存不得扩大既有可发现性。

### 最小字段与状态

字段及枚举沿[领域模型](../domain-model.md#initiative)：

| 字段 | 首片合同 |
| --- | --- |
| `title` | 必填、用户可见标题 |
| `summary` | 可选背景摘要 |
| `desired_outcome` | 可选，进入 `active` 前必填 |
| `owner_user_id` | 必须是同 Workspace active 用户；进入 `active` 前必填 |
| `owner_team_id` | 必须是同 Workspace 已存在责任 Team；进入 `active` 前必填 |
| `status` | `proposed / planned / active / completed / canceled` |
| `health` | `on-track / at-risk / off-track / unknown` |
| `start_at` | 可选时间 |
| `target_at` | 可选目标完成时间 |
| `completed_at` | 仅 `completed` 允许非空，进入 `completed` 时必填 |

`completed` 和 `canceled` 是终态。`active` 不能缺少 `desired_outcome`、`owner_user_id` 或 `owner_team_id`。状态变化必须在同一事务中核对当前版本，不能用旧页面状态覆盖新状态。

### Web 入口与传输

首片冻结以下正式入口：

- `GET /api/v1/workspaces/{workspace_id}/initiatives`，接受 `limit / after`，按稳定 Initiative ID 排序并在权限过滤后分页。
- `GET /api/v1/workspaces/{workspace_id}/initiatives/{initiative_id}`，返回当前摘要和当前可执行能力。
- owner 写入口使用独立短请求、同源 Session、精确 Origin、double-submit CSRF 和 `client_operation_id`。创建、元数据编辑和状态变更各自绑定命令 payload、当前版本与不可变 receipt。
- Web 提供 `/workspaces/{workspace_id}/initiatives` 列表和 `/workspaces/{workspace_id}/initiatives/{initiative_id}` 详情。分页失败可重试原页或返回列表首页，401 清理页面，404 清理当前对象。

HTTP DTO 不返回数据库行、membership、receipt、事件、Outbox 或内部审计字段。未知结果保留原输入和 operation ID，精确重试先核对当前 owner 权限与原 payload，不以当前状态相同推断操作成功。

### 关系与历史边界

首片创建和读取不新增 Initiative 与 Project、Component、Ticket、Document 或 Decision 的关系写入口。后续关系统一使用 EntityLink，分别核对两端当前权限，不能复制对象 ID 数组，也不能从关系反推读取或写入资格。

创建、编辑和状态变化应产生事务内 Audit、领域事件、Outbox 和可重建 Activity。首片使用 PostgreSQL 备份恢复纳入 `radishnexus.initiatives` 及其事件所需的关联记录。现有 `.nexus` 结构化上下文包仍是 Project-scoped profile，首片明确排除 Workspace-scoped Initiative，不伪造 Project 归属，也不声称便携包覆盖该对象。后续若扩展 profile，必须另立迁移与导入导出合同，并验证权限重算。首片不提供独立的 Initiative Timeline 页面，Activity 读取沿后续对象合同另行冻结。

## 替代方案

### 只向 owner 暴露 Initiative

可以减少读取合同，但无法支持成员从 Workspace 发现阶段目标，也不符合“成员通过可访问对象列表独立完成操作”的产品原则。

### 让 Project admin 继承 Initiative 写权

这会把独立的跨 Project 目标重新绑定到 Project 权限，扩大现有 admin 权限，不采用。

### 先实现提醒和周期更新

提醒、过期和 Attention Item 需要事件保留、行动完成语义和独立使用证据。先实现它们会把 M6 候选混入 M1 元数据切片，不采用。

## 后果

正面影响：

- Initiative 具备独立的 Workspace 读取和 owner 写入边界。
- Web 可以先验证目标发现、状态不变量和失败恢复，再接入跨对象关系。
- 责任 Team 只表达归属，不成为权限继承或隐藏目录旁路。

成本与限制：

- 需要新增 schema、Go service/store、HTTP handler、Web API / 页面、备份恢复和分层回归。
- 在 EntityLink 首片完成前，Initiative 只能作为独立阶段目标查看，不能从 Project 或 Component 反向发现。
- ADR 仍为提议状态。实现前需复核状态命令和 DTO 中责任 Team 的展示。`.nexus` 上下文包的首片排除边界已冻结，后续扩展需单独变更版本策略。

## 迁移与验证

实施批次必须至少包含：

1. forward-only migration、索引、状态约束、版本字段和实体注册。
2. Go application service、PostgreSQL store、当前权限检查、事务内 receipt / Audit / Outbox / Activity。
3. 列表、详情、创建、编辑和状态变更 HTTP 合同，以及严格 JSON / cursor / CSRF / Origin 测试。
4. Web 列表、详情、owner 写入口、分页失败恢复、401 / 404 清理和未知结果精确重试。
5. 备份恢复、结构化上下文包或明确的首片排除证据，不能把新增表留在恢复盲区。
6. `./scripts/check-server.sh`、PostgreSQL 集成测试、`./scripts/check-web.sh`、`./scripts/check-repo.sh`，并在正式 HTTPS fixture 上完成至少一个 owner 与一个 active member 的入口验证。

本 ADR 不授权 push、PR、部署或真人持续使用。合入前仍需按当前仓库治理确认提交范围。
