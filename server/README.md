# RadishNexus Go Server

这是 RadishNexus 唯一的正式 Go 服务 module。当前纵向切片包含：

- 标准库 HTTP 存活检查与只读 migration history 就绪检查；
- 基于原生 `pgx/v5`、连续编号与 SHA-256 漂移检测的显式 PostgreSQL migration；
- Channel / Message / messaging-origin Thread 的正式 schema、权限和幂等 application service；
- 权限过滤、稳定 keyset 分页的 Project / Channel 发现和 canonical Channel Message application query；
- Thread → Decision、Decision 或 Message → Ticket 的幂等 application service 与 immutable command receipt；
- 受控 Jenkins HMAC delivery → 完成态 CI Run 的 HTTP adapter、application service 与有限重试发送命令；
- 独立 Jenkins 快照持久发送 worker、重启预算、精确恢复与双边确认后的显式 payload 清理；
- 显式授权用户记录终态 staging Deployment 的 application service、Session 目标查询 / 写入与精确重试 receipt；
- Project 角色、restricted Thread 和关系投影权限；
- 与业务状态同事务写入的不可变领域事件与 Outbox 投递状态；
- 正式 Component、CI Run 与不可变 inbound delivery receipt schema；
- 正式 Environment、环境级部署授权与不可变 Deployment schema；
- 在业务事务内正常更新、并可从领域事件原子重建的 Activity projection version 17；
- 为 Thread、Decision、Ticket、Document、CI Run 和 Deployment 返回 Current、Relations 和 Timeline 的权限过滤 Nexus View query；
- 一次性本地管理员 bootstrap、Argon2id credential、账号锁定、opaque Session、CSRF digest 与当前 Workspace membership resolver；
- 把已验证 Session 用户转换为 application `Principal` 的认证 adapter；
- Secure `__Host-` Cookie、精确 HTTPS Origin / Host、可信代理、客户端 IP 登录限流、request ID 与版本化安全错误对象；
- Session 作用域的 Deployment / CI Run Nexus View 公共只读 handler 与显式安全 DTO；
- Session 作用域的 Channel Message 历史、幂等发送和 Message → Thread 公共 handler；
- Session 作用域的单进程 Message SSE、当前权限回放和有界资源控制；
- Session 作用域的 Thread / Decision / Ticket Nexus View、人工 acceptance 与幂等写入 handler；
- 同源 authenticated Web Shell、显式 production build root、页面 allowlist 与安全静态资源缓存；
- 可选文件 Secret 覆盖数据库 URL 密码的公共 runtime config；
- Ticket 来源的最小 Markdown Document、Project 发现、不可变版本、显式保存 / 恢复与安全展示投影；
- Repository 映射与 Component 人工关系、Ticket 与 Component 人工关系、精确解除和按当前权限过滤的双向分页；
- PostgreSQL 17 同 major 的版本化备份、全新空目标恢复、migration 校验与 Activity 重建命令；备份清单包含 Initiative 及其审计和命令回执表。

公共 transport 已开放 `/api/v1/auth/sessions` 与 `/api/v1/auth/session` 的 login / resolve / logout 闭环、Deployment / CI Run Nexus View 读取、staging 目标查询与显式记录、Document 创建 / 读取 / 保存 / 恢复、单 Channel Message 历史 / 发送 / Message → Thread、单进程 Message SSE、Thread → Decision → Ticket 协作短请求、Ticket 状态 / 负责人 / 优先级动作与 Project 工单筛选、Repository 配置 / 组件关系与 Ticket / Component 人工关联，以及 Initiative 的 Workspace 列表、详情、owner 创建、元数据编辑和独立状态流转；同一个 Go server 从显式 Web build root 交付 authenticated shell 和已注册页面。认证入口要求精确 HTTPS public origin、精确 Host、显式可信代理链、客户端 IP 限流、受控 JSON、Secure Cookie 和 CSRF，不接受可信用户 Header、insecure Cookie 或 credentialed CORS。Jenkins 核心同样不读取请求或验证签名；只有完成来源认证、重放校验和字段映射的调用方才能构造 `VerifiedJenkinsDelivery`。inbound、collaboration 和 Initiative command receipt 只保存规范化 SHA-256 和最终引用，不保存 Secret、原始 webhook body 或业务正文。Initiative 正式 HTTPS fixture 双角色验证待补。

Channel / Message migration 006 固化 Channel membership、Message 不可变和幂等唯一范围、同 Channel reply、messaging-origin Thread 的 `origin_channel_id` 与唯一 `started-from` Message 来源；创建 Message 或 Thread 时，业务事实、安全最小化事件与 `realtime-dispatcher` Outbox 在同一事务提交。canonical query 返回最新一页并按 `(created_at, message_id)` 以 exclusive keyset 向更旧内容翻页，先过滤当前不可读 Thread 回复，且不返回 `client_operation_id`。短请求用版本 1 opaque cursor 封装 keyset；正式 SSE 另用绑定当前进程 generation 与 Channel scope 的有界 opaque cursor，只缓存 Message ID，并在每次发送和 heartbeat 重新验证 Session、Workspace、Channel 与 Thread 权限。两种 cursor 都不是授权能力，SSE 丢失或重启必须回到 canonical history。

collaboration migration 007 以 `(workspace, actor, command, target, client_operation_id)` 固化 Proposed Decision、Decision acceptance 与 Ticket 创建的幂等范围。首次命令在同一事务写入 immutable receipt、业务状态、关系、事件和 Outbox；相同 canonical payload 返回原结果，变化重放冲突。每次 retry 仍重新授权，receipt 不进入领域事件、Activity、普通 DTO 或客户端可见状态，但属于必须备份恢复的权威事实。

协作 Nexus View 的 readable relation 明确 `direction: outgoing | incoming`，支持 Thread 发现后续 Decision、Decision 发现后续 Ticket；不可读反向目标完全隐藏，原 evidence 占位不带方向。旧详情继续提供完整关系，新 Web 通过精简详情和独立关系页读取。 [反向关系](../docs/adr/0022-transactional-activity-and-incoming-relations.md) · [核心关系分页](../docs/adr/0058-nexus-view-relation-pagination.md)

Activity 17 投影覆盖 Decision 的提案、接受、拒绝、替代及复核，也覆盖工单状态、负责人、优先级、截止日期、执行讨论、分类及构建关联。正常写入在同一事务投影，并将对应 `activity-projector` delivery 标记完成。命令成功返回后可重新读取，投影错误会回滚整单。显式重建先锁定投影表，再读取源事件和导入历史快照。Nexus View 按当前权限解析投影目标，复核历史和工单构建关联历史经专用入口按当前权限过滤。 [投影实现](internal/goldenpath/postgres/activity.go) · [复核合同](../docs/adr/0050-decision-manual-review.md)

CI Run 的 M0 用户读取由所属 Component 控制：同一 Workspace 的活跃成员可读，非成员、暂停成员和跨 Workspace 主体得到 not-found；owner Team 和 Jenkins source 都不授予读取权。CI Run Current 返回 status、受控时间、当前 Component 与按当前 Repository 权限过滤的 checkout 摘要，Timeline 隐藏 plugin/source ID，并且不返回 external run key、receipt、digest、Secret、原始 payload 或外部 URL。该 query 已按 ADR-0029 接入 Session 作用域的正式 HTTP DTO 与 Web 页面。

staging Deployment 只记录外部已经完成的终态事实，不执行部署。目标必须是 active staging Environment，来源必须是 succeeded CI Run，调用者必须是 active Workspace 用户并持有该 Environment 的显式授权；Project 角色、owner Team 和 CI source 不隐式授予部署能力。Deployment、`deploys` 关系、`deployment.recorded` 和 Outbox 同事务提交。

Deployment 的 M0 读取与写授权分离：同一 Workspace 的 active 成员只有同时能读取目标 Environment 与来源 CI Run 时才可读取；非成员、暂停成员和跨 Workspace 主体得到 not-found，Environment 归档不隐藏既有历史。Current 只返回终态、受控时间、Environment 与来源 CI Run；Relations 和 Timeline 复用当前权限，不返回 authorization ID、调用 source、Jenkins receipt、digest、Secret、原始 payload 或外部 URL。该 query 已通过独立公共 DTO 开放为第一个只读业务端点；环境授权管理入口已按 ADR-0032 接通；production、审批、回滚和执行引擎仍未建立。

本地认证以规范化私有邮箱、Argon2id verifier、5 次失败后 15 分钟账号锁定和 24 小时绝对有效的服务端 Session 为基线。数据库只保存 Session / CSRF token 的 SHA-256 digest；Session 不固定 Workspace，业务调用必须以当前 active membership、生命周期代次与 Session 有效起点解析 `VerifiedUser`，业务事务继续复查 Session 撤销和到期。登录 transport 另按客户端 IP 每分钟限制 5 次尝试、每进程最多并发 4 个密码校验并有界跟踪 4096 个客户端；多副本或公网部署仍必须在 reverse proxy / gateway 增加全局限流。成员准入使用一次性邀请；OIDC 状态与外部绑定事务已实现，真实 provider adapter 按当前计划延后，Radish 登录保持关闭。密码重置与 MFA 尚未建立。不可读资源由 application service 返回 `not found`，Deployment handler 还会把不可用 membership 收敛为同形 `not_found`。

## 存活与业务就绪

`GET /health/live` 返回 `204`，不访问数据库。`GET /health/ready` 在 2 秒请求预算内读取 `public.radishnexus_schema_migrations`，要求序号连续且数量、名称、SHA-256 checksum 与当前二进制内嵌 migration 完全一致；匹配返回 `204`，数据库不可达、查询超时、历史表缺失、待迁移、漂移或更新版本均返回 `503` 和通用 `not ready`，不公开数据库错误或 migration 明细。响应使用 `Cache-Control: no-store`，每次请求重新读取数据库。

检查只查询历史，不创建表、不 bootstrap、不执行 migration 或修复。当前没有跨 schema 版本兼容窗口；升级仍须显式运行匹配的 `nexus-migrate`，完成后探针自然恢复。成功仅证明检查时的历史匹配，不证明账户已初始化、手工 DDL 未改变 schema、业务全流程可用或并发升级已受锁保护；升级窗口和生产编排仍独立治理。完整边界见 [ADR-0024](../docs/adr/0024-read-only-schema-readiness.md)。

## 本地检查

从仓库根运行：

```text
./scripts/check-server.sh
./scripts/check-server-postgres.sh
```

## 数据库迁移

迁移不会在服务启动时隐式执行。进入 `server/`、设置 `DATABASE_URL` 后显式运行：

```text
go run ./cmd/nexus-migrate
```

runner 使用 session advisory lock 防止并发执行，每个 migration 单独事务提交，并拒绝已应用文件发生漂移。它只支持向前迁移；当前已建立 PostgreSQL 17 同 major 的最小恢复，跨版本生产升级仍需补齐失败中断、forward repair、兼容窗口和恢复限制。

直接运行仍可把完整连接串放在 `DATABASE_URL`。受控部署也可以让 `DATABASE_URL` 只包含 PostgreSQL 用户、地址和数据库名，再用绝对路径 `RADISHNEXUS_DATABASE_PASSWORD_FILE` 输入单行密码；所有 server、migration、bootstrap、account-recover、backup 和 restore 入口复用同一解析逻辑。两处同时提供密码、相对路径、空值、多行或读取失败都会显式拒绝，错误不会回显 Secret。正式 Compose 用法见 [`deploy/README.md`](../deploy/README.md)。

## 首次本地管理员

先显式完成 migration，再选择下文 CLI bootstrap 或 [网页首次初始化](../deploy/README.md#网页首次初始化准备)，两者共享一次性数据库边界。采用 CLI 时：命令通过 `--credentials-stdin` 从标准输入读取严格 JSON `{email, password}`；邮箱和密码均不进入命令参数、环境变量、日志或 shell history。以下命令在 `server/` 执行，Python 只负责从终端无回显读取并正确编码 JSON：

```text
python3 -c 'import getpass,json; print(json.dumps({"email":getpass.getpass("Email: "),"password":getpass.getpass("Password: ")}))' | \
  go run ./cmd/nexus-bootstrap \
    --display-name "First Admin" \
    --workspace-name "First Workspace" \
    --credentials-stdin
```

密码必须为 15–128 个 Unicode 字符且最多 1024 bytes。命令通过 PostgreSQL transaction advisory lock 保证只有一个调用成功，创建 user、独立账户状态、本地密码凭证、Workspace 和 `owner` membership；`user_accounts` 已有任何账户时失败，不提供覆盖或默认密码。成功输出只包含稳定 user / Workspace ID，不输出邮箱、密码或 Session。bootstrap 不创建 Session，完成后通过正式登录入口建立会话；也不创建 Team、Project 或 Channel。

密码 verifier 属于受保护的权威恢复数据，会进入 PostgreSQL 运维备份；`user_sessions` 只备份 schema、不备份数据，恢复后所有旧 Session 与 CSRF token 失效。该边界不授权 `.nexus` 可移植导出携带 credential。

## 本地账户受控恢复

[ADR-0041](../docs/adr/0041-controlled-local-account-recovery.md) 的 `nexus-account-recover` 是显式部署运维命令，常驻 server 不装配恢复 HTTP / Web 路由。仅支持已有 active 账户及 active、已映射邮箱的本地凭证；disabled、OIDC-only、legacy 未映射、目标不存在或预期邮箱 / 密码版本不一致均拒绝。暂时锁定可在成功恢复时解除。操作者须拥有目标实例运维授权，独立核实账户归属，确认影响同一 user 的所有 Workspace；产品 owner 身份本身不提供这个权限。

先部署匹配当前 migrations（含 017 恢复审计）的服务与 operations 工件，显式迁移，再按 `inspect → apply → status` 使用。三个子命令均要求 `--request-stdin`，最多 8 KiB 的单个 UTF-8 JSON object；未知 / 重复字段、null、尾随 JSON、错误类型、未配对 surrogate 和不规范标识均拒绝。不得把邮箱或密码放进 shell 参数、环境变量、普通文件、历史或日志。Compose 的无回显操作示例见[部署说明](../deploy/README.md#本地账户受控恢复)。

| 命令 | JSON 字段 | 返回 |
| --- | --- | --- |
| `inspect --request-stdin` | `email` | `user_id`、两个 status、固定六位微秒 UTC `password_changed_at`、`eligible` |
| `apply --request-stdin` | `user_id`、`expected_email`、原样的 `expected_password_changed_at`、预先生成并保存的 UUID v4 `operation_id`、`operator_ref`、`reason_code=lost_local_password`、`new_password`、`confirmed=true` | 确认提交后返回 `result=applied`、user / operation / audit ID、新密码版本 |
| `status --request-stdin` | `user_id`、`operation_id` | 历史成功记录的同一安全形状，或 `result=not_observed`；不验证密码、不创建 Session |

`operator_ref` 仅允许 1–64 个 ASCII 字母、数字、点、下划线或连字符，指向受控运维记录，不是自由说明或经过 Nexus 认证的人员证明。密码复用当前 15–128 Unicode code point / 1024 bytes 上限与 Argon2id；拒绝当前密码复用，保留输入原文，损坏 verifier / 随机源失败关闭。总预算两分钟，事务锁等待最多五秒，不自动重试或 migrate。

实现先在事务外校验旧 verifier 并计算新 hash，再按账户 → 凭证锁序复核同一邮箱、状态、版本和 hash；使用数据库时间单调更新凭证，清临时失败状态，撤销全账户所有非 revoked Session，同时插入不可变 operator 审计。身份、成员、私密授权、外部绑定、邀请及业务事实保持不变。失败登录计数同时匹配校验时的 hash 与版本，防止旧请求污染新凭证。既有 Session / CSRF 在下一次认证时失效，SSE 按发送和 heartbeat 复核关闭；已通过认证的在途操作不保证瞬间取消，需要完全静止时先摘流并等待应用退出。

恢复成功记录属于 `identity_audit` 权威备份数据，旧审计保留 user actor。相同 operation_id 再次 apply 一律 `operation_already_recorded`；冲突需要重新核对，不能换 ID 盲目覆盖。COMMIT 确认丢失或成功后 stdout 失败返回非零 `result_unconfirmed`，保留原 ID 查询 status。`applied` 只证明历史操作；`not_observed` 不能排除在途提交。待原进程结束并诊断后，只能先以原 ID / 原版本处理重试。其他错误仅输出固定分类，DB cause 保留在内部，不回显 SQL Detail、连接串或输入。

恢复后备份保留新密码和审计，Session / 邀请 / OIDC 事务数据仍不恢复。恢复前的旧备份可能带回旧密码且没有新操作记录；必须用匹配旧工件恢复到隔离空目标，再显式升级、重新核验并用新 operation_id 恢复账户，完成正式登录验证后才开放。不要原地降级或把原实例的 status 当成备份副本真相。验收与未覆盖边界见[实施记录](../docs/status/reviews/2026-10-18-controlled-account-recovery.md)。

## Jenkins 来源接入

默认关闭，通过 `RADISHNEXUS_JENKINS_SOURCES_FILE` 显式启用受控来源；文件 Secret、来源绑定、HMAC / 重放、终态映射和有限重试发送工具的使用见 [Jenkins 接入说明](jenkins.md)。ADR-0037 A 增加 migration 015、sources / payload v2、不可变绑定与 built-from、schema 2 CI 事件和 Activity 6；未新增依赖。旧 v1 摘要与重试保持兼容，持久 collector / worker 仍只处理 v1，真实 checkout 采集 B 暂缓。既有 v1 终态接入已通过自动化与真实 Jenkins 三态隔离联调，见[联调记录](../docs/status/reviews/2026-09-26-real-jenkins-lab.md)；v2 checkout 目前仅有合成签名输入、真实数据库和浏览器的[接收与发现证据](../docs/status/reviews/2026-10-13-checkout-provenance.md)，不代表真实 SCM 采集；已落盘快照的持久发送 worker 已按 ADR-0035 A 实现，使用见 [worker 说明](jenkins-worker.md)。独立 [controller collector](../experiments/jenkins-collector/README.md) 和双边显式清理已有代码与离线故障证据，真实持续采集、挂载 / 重启验收与普通成员独立配置仍未完成。

`./scripts/check-server.sh` 覆盖 Go race / vet 与模块一致性，不执行 Groovy 编译或真实 Jenkins。collector 检查与跨语言导出验证按其说明单独运行；`TestCollectorWorkerContract` 未设置 `RADISHNEXUS_COLLECTOR_CONTRACT` 时跳过，Linux 专属 CLI 用例也不能从 macOS 测试通过推导。各类证据见[当日收尾记录](../docs/status/reviews/2026-10-09-daily-closeout.md)。

## 公共认证入口

server 要求以下部署配置。对新实例先显式完成 migration，再选择 CLI bootstrap 后登录，或启动已配置初始化码的服务并在网页创建首位管理员；采用网页路径时不预先运行 CLI bootstrap：

```text
DATABASE_URL=...
RADISHNEXUS_PUBLIC_ORIGIN=https://nexus.example.com
RADISHNEXUS_TRUSTED_PROXY_CIDRS=127.0.0.1/32
RADISHNEXUS_HTTP_ADDR=127.0.0.1:8080
RADISHNEXUS_WEB_ROOT=/srv/radishnexus/web
```

`RADISHNEXUS_PUBLIC_ORIGIN` 必须是浏览器实际访问的精确 HTTPS origin；`RADISHNEXUS_TRUSTED_PROXY_CIDRS` 只列出直接连接 server 的 TLS reverse proxy 地址，不能为了方便信任用户网络。proxy 必须覆盖公网传入的 `X-Forwarded-Proto` / `X-Forwarded-For`、保留原始 `Host`，并向 server 提供单值 `X-Forwarded-Proto: https` 和完整客户端链。server 不提供 HTTP Cookie fallback。

`RADISHNEXUS_WEB_ROOT` 必须是 `npm run build` 产出的 Vite `dist` 绝对目录；server 不隐式构建前端、不依赖工作目录，也不会在 build 缺失时退回 fixture。reverse proxy 应把页面、静态资源和 `/api/v1` 全部转发到这个 server，保持唯一 HTTPS origin。

基础 Session 路由为：

- `POST /api/v1/auth/sessions`：JSON `email` / `password`，成功返回 `201`、Session context 和两个 Secure Cookie；
- `GET /api/v1/auth/session`：用 Session cookie 返回当前 user、active Workspace membership 与绝对过期时间；
- `DELETE /api/v1/auth/session`：要求精确 `Origin`、CSRF cookie 与 `X-CSRF-Token`，成功撤销 Session、清除 Cookie 并返回 `204`。

登录 JSON 最大 4096 bytes，不接受未知字段；所有认证响应均 `no-store`，错误使用带 server-generated `request_id` 的稳定 JSON envelope。进程内 IP 限流不替代 reverse proxy 的全局限流、TLS、Header 清洗和安全日志责任。完整边界见 [ADR-0013](../docs/adr/0013-public-authentication-transport.md)。

## 账户升级与成员准入

migration 008 分离 `user_accounts`、`local_credentials` 与 `external_identities`。既有本地密码 verifier 和 `users.id` 保留，旧 `login_name` 仅保留为私有 `legacy_login_name`，新协议不再接受它。升级吊销旧 Session；部署必须同步更新 Go、Web 和 schema。

升级前先用旧版本工具生成受控备份，并准备所有仍需本地登录的 `user_id -> email` 映射。迁移后，在私有文件中准备 JSON 数组，例如 `[{"user_id":"usr_existing","email":"admin@example.test"}]`，通过标准输入执行：

```text
go run ./cmd/nexus-identity-migrate --mapping-stdin < /path/to/private-identity-email-mapping.json
```

命令只处理尚未映射的旧凭证；重复邮箱、重复用户、无效邮箱或未知 / 已映射用户使整批回滚。它不重置密码、不激活禁用账户、不改变业务关联，不在成功或失败输出中打印邮箱。妥善删除不再需要的私有输入材料，不将其提交或放入可移植导出。

新成员由 owner 在 `/account` 创建邀请码，24 小时内单次兑换为 `member`；兑换时重查创建者当前 active 账户、owner membership 和邀请绑定的 role_revision 与 lifecycle_revision，旧任期邀请不会因重新接任而复活。已有账户应先登录再接受邀请；未登录创建账户时，重复邮箱只返回冲突，不把请求登录为已有用户。无公开注册或自动授予 Project / Environment 权限。

本地账户与邀请入口为 `GET /api/v1/auth/methods`、`GET /api/v1/auth/account`、`POST /api/v1/workspaces/{workspace_id}/invitations` 与 `POST /api/v1/auth/invitations/accept`；精确合同见 [ADR-0023](../docs/adr/0023-local-account-and-radish-oidc-login.md)。当前装配只开放本地方式，`methods` 的 `radish` 为 `false`；真实 OIDC provider 与 Radish 联调属于未来规划，当前不新增相关依赖；测试 provider 只验证内部事务边界。

## Workspace owner 主动交接

[ADR-0042](../docs/adr/0042-workspace-owner-handoff.md) 在 `/api/v1/workspaces/{workspace_id}` 下提供：

| 接口 | 合同 |
| --- | --- |
| `GET /ownership` | 当前本人角色、十进制字符串代次、owner 能力与近期认证状态 |
| `GET /owner-transfer-candidates` | owner 读取同工作区 active member 的稳定 ID、展示名与代次；默认 25、最大 50，cursor 绑定 Workspace / actor / kind |
| `POST /owner-transfers` | 严格 8 KiB JSON：`client_operation_id`、`target_user_id`、双方 `expected_*_role_revision`、`confirmed=true` |
| `GET /owner-transfers/{client_operation_id}` | 当前有效成员查询本人的 `applied` 历史事实或 `not_observed` |

首次写入要求最近 10 分钟内认证的有效 owner Session，双方有效且代次匹配；在锁内原子交换 owner / member，递增代次并追加配置 Audit / receipt。不是通用角色编辑器；Project / Channel / Thread 与 Deployment 显式权限保持。完整 JSON、错误和不可发现性规则见 ADR。

成功降级者仍可用原请求精确重试或查询自己的最小历史结果；其他配置命令不享有此例外。相同操作 ID 换目标或版本返回冲突。`503 result_unconfirmed`、网络中断或其他 5xx 后查询原 ID；`not_observed` 不能证明回滚，也不能排除在途提交。历史结果不代表现在角色，须重新读取 ownership / Session。

migration 018 与 Go / Web 配套升级，旧 schema readiness 不通过。角色与代次、审计和 receipt 纳入权威备份，Session / 邀请 / OIDC 事务不恢复。旧备份可能带回交接前 owner，恢复后必须重新核对管理责任，不自动重放交接。实现与并发 / 恢复证据见[记录](../docs/status/reviews/2026-10-18-workspace-owner-handoff.md)。

## Authenticated Web Shell

正式 Web 页面为：

- `/`：Session 检查、首次访问管理员初始化、邮箱登录、邀请兑换、Workspace 选择、Project / Channel 浏览、基础对象与首批成员配置、Workspace owner 主动交接及本人操作查询、Component / Environment 配置与环境授权、次级已知 ID 入口和 logout；
- `/account`：当前账户登录方式、owner 创建邀请码、当前用户接受邀请；
- `/workspaces/{workspace_id}/repositories/{repository_id}` 打开代码库映射，可查看关联组件和有 checkout 记录的来源构建。
- `/workspaces/{workspace_id}/components/{component_id}` 打开组件，可查阅关联代码库、可读工单和组件的构建列表。
- `/workspaces/{workspace_id}/ci-runs/{ci_run_id}` 显示构建终态和完成活动，可返回所属组件，有 checkout 记录时可打开来源代码库。
- `/workspaces/{workspace_id}/environments/{environment_id}` 打开 staging 环境，按完成时间分页查阅可读部署及来源构建。
- `/workspaces/{workspace_id}/deployments/{deployment_id}` 显示部署终态，可打开来源构建或返回目标 staging 环境。
- `/workspaces/{workspace_id}/channels/{channel_id}`：先验证 Session，再分页读取 Message、幂等发送并从 Message 发起 Thread；
- `/workspaces/{workspace_id}/threads/{thread_id}`：读取 Thread Nexus View 并创建 Proposed Decision；
- `/workspaces/{workspace_id}/decisions/{decision_id}`：读取 Decision Nexus View，执行明确人工 acceptance，并在接受后创建 Ticket；
- `/workspaces/{workspace_id}/tickets/{ticket_id}` 显示工单、关联对象和分页历史。建单活动可打开当前可读的来源决策或原消息。
- `/workspaces/{workspace_id}/documents/{document_id}`：文档阅读、编辑、预览、保存与历史恢复；
- `/workspaces/{workspace_id}/projects/{project_id}/documents`：当前 Project 可读文档分页列表；
- `/workspaces/{workspace_id}/projects/{project_id}/tickets`：当前 Project 可读工单分页列表；
- `/workspaces/{workspace_id}/my-tickets`：当前 Workspace 分配给自己的待处理工单；
- `/workspaces/{workspace_id}/projects/{project_id}/decisions`：当前 Project 可读决策分页列表；
- `/prototype/nexus-view`：与真实入口隔离的静态代表状态检视器。

只有上述 HTML 路径和 build 的 `/assets/` 文件会由 Web handler 交付；未知路径返回 `404`。HTML 使用 `no-cache`，哈希资源使用长期 immutable cache，认证和业务 API 继续 `no-store`。完整 same-origin、CSP、启动失败、Session bootstrap 和 fixture 边界见 [ADR-0015](../docs/adr/0015-same-origin-authenticated-web-shell.md)。

## Deployment Nexus View 读取

Deployment Nexus View 只读路由为：

- `GET /api/v1/workspaces/{workspace_id}/deployments/{deployment_id}/nexus-view`：用 Session cookie 在路径 Workspace 中重新验证 active membership，转换为 application `Principal` 后读取权限过滤的 Deployment Current、Relations 和 Timeline。

成功响应使用显式 `data` envelope、结构化 `{type, id}` ref、nullable `started_at` 与安全可见实体，不直接序列化内部 `goldenpath.NexusView`。无 membership、跨 Workspace、未知或不可读对象保持不可发现；所有结果使用 `Cache-Control: private, no-store` 和 `Vary: Cookie`。完整公共 DTO、错误、缓存和 Web 消费边界见 [ADR-0014](../docs/adr/0014-session-scoped-deployment-nexus-view-transport.md)。

## Project / Channel 发现

`GET /api/v1/workspaces/{workspace_id}/projects` 和 `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/channels` 返回当前可读条目的 `ref / title / status`，以及 nullable `next_cursor`。只接受 `limit`（默认 25、最大 50）和作用域绑定的 opaque `after`；按稳定 ID 升序，在权限过滤后分页，不返回总数或隐藏条目。

每次查询复核 active Workspace membership；restricted Project 和 Channel 需要对应显式成员关系，owner / admin 不穿透。归档对象仍可读；无权限与不存在使用同形 `404`，Session 失效为 `401`，响应 `private, no-store`、`Vary: Cookie`。完整协议、分页变化与升级边界见 [ADR-0025](../docs/adr/0025-project-and-channel-discovery.md)。

## Project 工单只读发现

[ADR-0038](../docs/adr/0038-project-ticket-discovery.md) 增加 `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/tickets`，复用 `DiscoveryService`、repeatable-read 查询与同源 Session 边界。按 Ticket 的 governing Project 当前权限发现，来源 Thread 权限不决定 Ticket 可读性；restricted Project 不允许 owner 绕过 membership，归档仍可读。

响应为 `data.items[{ref,title,status,assignee,priority}] / next_cursor`，其中负责人摘要按 ADR-0046 返回 null 或最小身份；接受 ADR-0039 的四状态，不展开来源或返回总数。接受 `limit`（默认 25、最大 50）、`after` 及 ADR-0047 的 `status / assignee / priority` 三组单选 AND 条件；Ticket v2 cursor 绑定操作者、作用域与规范筛选，旧 Ticket cursor 明确失效。稳定 Ticket ID 升序、排他边界；不与 Component 反向列表共享 cursor。非法状态或数据拒绝整页，不静默筛除。不可读为 404、失效 Session 为 401，所有响应沿用 `private, no-store` 与 `Vary: Cookie`。原发现切片复用既有索引；负责人摘要由 migration 021 配套补充，原查询与验收证据见[实施记录](../docs/status/reviews/2026-10-13-project-ticket-discovery.md)。

## Workspace 我的工单

`GET /api/v1/workspaces/{workspace_id}/my-tickets` 分页读取当前 Workspace 中分配给登录用户、属于活跃可读 Project 的待处理工单。响应展示工单标题、状态、优先级和所属 Project，接受 `limit / after`。筛选、游标和兼容约定见 [ADR-0052](../docs/adr/0052-workspace-my-tickets.md#http-合同)。

## Project 决策只读发现

[ADR-0040](../docs/adr/0040-project-decision-discovery.md) 增加 `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/decisions`。复用 `DiscoveryService`、同源 Session 与 repeatable-read 事务；按 governing Project 当前权限读取，与 evidence Thread / origin Channel 的可读性独立。active Workspace 成员可读 workspace 可见项目，restricted Project 必须有当前 membership，owner 不穿透；归档仍可读。

响应为 `data.items[{ref,title,status}] / next_cursor`，title 保留 question 原文。查询接受 `limit`（默认 25、最大 50）、`after` 和可选的单一 `status`（`proposed / accepted / rejected / superseded`）。每页按当前状态筛选，再按稳定 ID 升序取数，游标边界排他。省略筛选沿用原 v1 游标。指定筛选时，游标同时绑定 Workspace、Project、列表类型和状态，混用返回 400。待返回页的状态、ref、问题或顺序违反合同时整页失败。401 / 404、错误 envelope、`private, no-store` 与 `Vary: Cookie` 沿用发现合同。[ADR-0063](../docs/adr/0063-project-decision-status-filter.md)

独立查询测量支持本片不新增索引或 migration，无依赖和写入协议变化；规模、权限与浏览器证据见[实施记录](../docs/status/reviews/2026-10-18-project-decision-discovery.md)。

## Channel Message 短请求

当前公共消息路由为：

- `GET /api/v1/workspaces/{workspace_id}/channels/{channel_id}/messages`：读取 canonical history，`limit` 缺省 `50`、范围 `1..100`，可用版本化 opaque `before` cursor 向更旧消息翻页；
- `POST /api/v1/workspaces/{workspace_id}/channels/{channel_id}/messages`：用 `client_operation_id`、`body` 和可选 `thread_id` 创建 Message，首次返回 `201`，完全相同重试返回 `200`，变化重放返回 `409`；
- `GET /api/v1/workspaces/{workspace_id}/channels/{channel_id}/messages/{message_id}/threads` 按当前读权返回这条消息发起的讨论。源消息可读且没有可打开的讨论时返回 `{"data":{"thread":null}}`。源消息不可读或不在路径内时返回 `404`。[ADR-0060](../docs/adr/0060-message-started-thread-lookup.md)
- `GET /api/v1/workspaces/{workspace_id}/channels/{channel_id}/threads` 在频道内按当前源消息和目标 Thread 的双端读权分页，默认 25 条。私密回复还要检查所属讨论，翻页失去频道访问权返回 `404`。[ADR-0061](../docs/adr/0061-channel-thread-discovery.md)
- `POST /api/v1/workspaces/{workspace_id}/channels/{channel_id}/messages/{message_id}/threads`：用 `title` 和 `project / restricted` visibility 从路径 Channel 内的 Source Message 创建 Thread。

上述读写均通过当前 Session 与 Workspace / Channel / Thread 权限；两个 POST 还同时要求精确 `Origin`、CSRF Cookie / Header 一致和数据库 CSRF digest。成功与错误统一使用 `Cache-Control: private, no-store` 和 `Vary: Cookie`；显式 DTO 不返回 `client_operation_id`、membership、事件或内部 keyset。完整 cursor、JSON 上限、状态码、最小化和跨 Channel 来源边界见 [ADR-0018](../docs/adr/0018-session-scoped-channel-message-transport.md)。

同源 Web Shell 已把这些短请求接入 canonical Channel 页面。浏览器会在模糊发送失败后为未变化正文保留同一幂等键；Session 失效回到登录态，后续 `404` 清除已显示正文。production Web handler 只额外开放精确 Channel 页面路径，不把未知嵌套路由变成任意 SPA fallback。

## Channel Message 实时增量

正式单进程实时路由为：

- `GET /api/v1/workspaces/{workspace_id}/channels/{channel_id}/events`：通过 `text/event-stream` 返回 `ready`、权限过滤后的 `message.created`，以及无业务数据的 `resync-required` / `access-revoked`。

入口复用同一 Session、Host、可信代理和当前 Workspace / Channel 权限，不接受 query 或身份 Header。`Last-Event-ID` 只在当前 process generation 与最近 1024 个 Message ID 窗口内恢复；过期、跨进程、跨 Channel、未来或非规范 cursor 都要求 canonical resync。hub 不缓存正文或权限结果，逐事件加载 canonical Message projection，restricted Thread reply 对无权订阅者保持不可见。

唯一 `http.Server` 的普通请求仍保留 15 秒 `WriteTimeout`；只有已认证且授权的 SSE 响应用 `ResponseController` 清除该全局 deadline，每次 write / flush 另有 5 秒上限并每 15 秒 heartbeat 复权。资源上限为每进程 256、每用户 4、每 Channel 64；shutdown 先唤醒并关闭 hub。固定 Caddy Compose 门禁已证明连接保持打开时 `ready` 与 `message.created` 会及时 flush。完整合同见 [ADR-0020](../docs/adr/0020-session-scoped-single-process-message-realtime.md)。canonical Channel Web 已接入严格客户端状态机：先建立 `ready` 边界，再读取 canonical history，并对期间增量去重合并；写入仍使用既有短请求。

## Thread、Decision 与 Ticket 协作短请求

当前公共协作路由为：

- `GET /api/v1/workspaces/{workspace_id}/threads/{thread_id}/nexus-view`；
- `POST /api/v1/workspaces/{workspace_id}/threads/{thread_id}/decisions`；
- `GET /api/v1/workspaces/{workspace_id}/decisions/{decision_id}/nexus-view`；
- `POST /api/v1/workspaces/{workspace_id}/decisions/{decision_id}/acceptance`；
- `POST /api/v1/workspaces/{workspace_id}/decisions/{decision_id}/tickets`；
- `GET /api/v1/workspaces/{workspace_id}/tickets/{ticket_id}/nexus-view`。

首批三个 GET 每次重新检查当前 Workspace、Project、Channel 与 restricted Thread 权限；首批三个 POST 还要求精确 Origin、double-submit + 存储态 CSRF，后续 rejection / supersession 复用相同边界。写请求携带 printable ASCII `client_operation_id`；首次 Decision / Ticket 创建返回 `201`，精确重试返回 `200`，变化重放返回 `409`。acceptance 只允许 decider / admin、要求当前可读全部 evidence 和显式 `confirmed=true`，首次与精确重试均返回 `200`。

Thread DTO 只通过结构化 ref 返回 origin Channel 和 `started-from` Message，不返回 Message 正文；Decision restricted evidence 只形成无类型、ID、关系名、标题和时间的占位；Ticket 通过 `implements` 保留 Source Decision。所有响应均为 `private, no-store`，不返回 receipt、digest、operation ID、角色、membership、事件或 Outbox。完整边界见 [ADR-0019](../docs/adr/0019-session-scoped-thread-decision-ticket-transport.md)。同源 Web Shell 已接入三个 canonical 页面与对应写动作；production Web handler 只开放精确协作路径，未知或多余嵌套路由继续 `404`。

## Decision 最小拒绝

[ADR-0048](../docs/adr/0048-decision-lifecycle-and-rejection.md)增加 `POST /api/v1/workspaces/{workspace_id}/decisions/{decision_id}/rejection`，严格必填 client_operation_id、rejection_reason、confirmed=true；理由 trim 后保存为纯文本，原始值上限 32 KiB、body 64 KiB。当前 active Project 的 decider / admin 且全部 evidence 可读才可拒绝；accepted 不能拒绝，rejected 不重新打开或修改理由，不影响已有 Ticket / Document。

接受 / 拒绝共用授权、Decision 排他锁和原子 receipt / 事件 / Outbox / Activity。旧 acceptance body / digest 保留，精确重试先复核当前权限；新提案返回 proposed，提案重试返回同一 Decision 的真实当前状态。新决定时间在锁内取数据库时间，旧事件和时间不重写。

ADR-0048 引入必填 nullable rejection_reason 和三状态；schema 1 decision.rejected 只含 status、无 subject、只投影到 Decision，理由不进入事件。该切片的原始验证见[实施记录](../docs/status/reviews/2026-11-02-decision-rejection.md)，当前完整 DTO、版本及兼容增量以下节为准。

## Decision 最小替代

[ADR-0049](../docs/adr/0049-decision-supersession.md) 增加 `POST /api/v1/workspaces/{workspace_id}/decisions/{old_decision_id}/supersession`。严格六字段：client_operation_id、replacement_decision_id、base_decision_revision、base_replacement_revision、supersession_reason、confirmed=true；body 64 KiB，理由按 Go TrimSpace 规范化，原始与规范值均不超过 32 KiB、有效 Unicode 且无 NUL。双方必须为同 Project 的不同 accepted Decision，当前 active decider / admin 且双方全部 evidence 可读；按 ID 排序锁住双方，单链无分叉、无环，不允许撤销或改写。

完整 Decision DTO 包含必填 decision_revision 和 proposed / accepted / rejected / superseded。proposed 为 1、接受 / 拒绝为 2，替代双方各 +1；原接受内容、deciders 与 decided_at 保留。Nexus View 六能力为 accept / reject / create_ticket / supersede / retry_decision / retry_ticket_creation，后两项只服务页面内已有的未知原请求。原 acceptance body / digest 不变，精确重试可返回当前 superseded；原 Ticket 创建 receipt 先于新请求 accepted 资格检查，已有 Ticket / Document 独立维护。

200 替代响应只返回原操作的双方 ref、relation ref、规范理由、双方前后版本和时间，不冒充当前快照。原子写入旧状态、双方版本、不可变 link / metadata、receipt、单条 schema 1 decision.superseded、Outbox 和双方 Activity；理由只在双方均可读的 relation 返回，不复制到事件。正常投影、导入和重建复用相同分支。

migration 024 / Activity 12 / 默认 v5 包须与 Go / Web / CLI 配套停写升级；严格读取 v1～v4，旧版本与 Link 理由在内部转换，不改源 digest。023 备份须以匹配工件恢复全新空目标，再显式迁移。原生 / 导入继续替代、整库恢复与 CLI 验证见[实施记录](../docs/status/reviews/2026-11-02-decision-supersession.md)。

## Decision 最小人工复核

`GET /api/v1/workspaces/{workspace_id}/decisions/{decision_id}/reviews` 返回按当前证据权限过滤的历史和 `next_after`。同一路径的 `POST` 记录人工复核，首次成功返回 201，精确重试返回 200。接受版本、补充 Thread、说明、结论和显式确认按严格合同校验。人工复核首次交付采用 schema 025、Activity 13 和 v6，上线时须配套 Go、Web 与 CLI。 [ADR-0050](../docs/adr/0050-decision-manual-review.md)

## Ticket 最小负责人

[ADR-0046](../docs/adr/0046-ticket-assignee.md) 由 `TicketAssignmentService` 承载 Ticket 作用域的读取、候选分页和显式写入。详情支持设置、改派、清空、由我负责及原操作重试；Project 列表显示相同摘要。仅 open / in-progress 接受新分配，关闭工单保留责任；成员暂停、退出或失权显示不可执行，不自动清空或授予权限。

migration 021 与 Activity v9 配套部署；负责人字段和不可变历史随备份恢复。当前源码默认导出 `project-collaboration-v9`，严格读取 v1～v8；历史身份不绑定登录账户。接口字段、并发代次和精确重试见 ADR，验收范围见[本轮记录](../docs/status/reviews/2026-10-28-ticket-assignee.md)。

## Ticket 最小状态流转

[ADR-0039](../docs/adr/0039-ticket-status-transitions.md) 由 `TicketStatusService` 与独立 HTTP handler 承载 `POST /api/v1/workspaces/{workspace_id}/tickets/{ticket_id}/status-transitions`。严格 JSON 只接受 `client_operation_id / base_status_revision / to_status / confirmed=true`，上限 8 KiB；复用 Session、Host、Origin、CSRF 与 no-store 边界。仅当前 active Workspace 与 active Project 的 contributor / decider / admin 可写，不依赖来源私密 Thread 授权。

新状态命令与精确重试均返回 200 的 `data{ticket,applied:true,applied_status,applied_status_revision}`，表示原操作已应用，不是当前快照；旧 receipt 不覆盖后续状态。新请求版本不符、同状态、非法边或版本上限返回 409。Ticket Nexus View 新增必填 `current.status_revision` 与仅 Ticket 使用的 `data.capabilities.change_status`；详情、Project 列表、Component 反向列表接受四状态，未知值失败。创建 201 固定 open / 1，200 重试返回当前值。

migration 016 只为合法旧 open 基线建立版本 1，不虚构事件；异常非 open 基线拒绝升级。状态 / 时间 / 版本、receipt、事件、Outbox 与 Activity 7 同事务；历史事件与 receipt 随权威备份保存，空目标恢复后显式重建。上线需要停写、升级前备份和 Go / schema / Web 配套更新，并让浏览器重新加载；迁移后不能直接回退旧二进制，应恢复升级前备份到新目标或独立 forward repair。不要在运行中的静态入口快照下替换构建资源；发布完整构建后重启应用。验收范围见[实施记录](../docs/status/reviews/2026-10-13-ticket-status-transitions.md)。

## 基础配置与成员管理

[ADR-0026](../docs/adr/0026-foundation-configuration-and-membership.md) 给出专用 API 路由、严格字段、角色与成员边界。migration 009 新增不可变配置 Audit / receipt，纳入备份与恢复；业务对象仍沿用既有表。`ConfigurationService` 负责规范化命令，PostgreSQL 事务重新验证当前权限并按 Project 串行配置；撤权清理下属显式授权，旧 receipt 不重新授予权限。Project / Channel 创建事件与 Activity 同事务更新，成员明细不进入普通读取。

首次初始化可使用上文 `nexus-bootstrap`，或按 [ADR-0027](../docs/adr/0027-first-visit-administrator-setup.md) 配置 `RADISHNEXUS_SETUP_CODE_FILE`，通过 `GET /api/v1/setup` 和 `POST /api/v1/setup` 完成网页初始化。均创建 Workspace owner，复用唯一 bootstrap 事务锁，不建立全局超级权限或默认业务对象。Secret 文件须为绝对路径，保存 32 随机字节的 43 字符 base64url 编码；启动读取失败或格式错误直接失败。未配置且无账户时返回 unavailable，已有账户始终 complete。readiness 错误不能当作空实例；POST 同源、限流、4 KiB 严格正文，成功后由用户正式登录。

## 成员生命周期与管理交接

[ADR-0045](../docs/adr/0045-membership-lifecycle-and-management-handoff.md) 与 migration 020 增加 `ManagementService`、专用 HTTP handler 和 Workspace 事务准入。Workspace owner 可暂停 / 恢复 / 移除成员、签发绑定本人及退出代次的再邀请；Project admin 与可读私密对象的局部 manager 可管理本作用域成员和交接责任。没有 Workspace owner 对私密内容的绕过。

路由基于 `/api/v1/workspaces/{workspace_id}`，Workspace 使用 `/management`，Project / Channel / Thread 分别使用 `/{collection}/{id}/management`；每个作用域提供 `members / candidates / audit` GET，以及动作的 `/{action}/preview` 和 `/{action}` POST。Workspace 另有本人 `responsibilities` GET。精确动作、必填 JSON、计划字段和枚举见 [ADR 路由附表](../docs/adr/0045-membership-lifecycle-and-management-handoff.md#已实现的路由与严格-dto)。原成员 PUT / DELETE 返回 410，避免旧无确认写路径绕开新合同；对象创建与原只读合同保留。

apply 只接受已确认 proposal、UUID operation ID 与计划摘要；等待后重新核对所有可见代次与管理责任，变更、Deployment 撤销、Audit / receipt 同事务提交。503 未确认时用原 operation 查询 `/api/v1/auth/management-results/{workspace_id}/{client_operation_id}`；本人退出后可凭有效全局 Session 查询固定历史摘要。邀请明文仅首次返回，查询与重试不重放 token。

暂停保留尚存协作授权，正式退出清空对象授权，二者均撤销 Deployment 授权；恢复及再加入要求重新认证。本 Workspace 的旧 Session 永久失效，其他 Workspace 继续可用；Session context 标记 `requires_authentication`，不伪造全账户退出。普通业务共享、权限写入排他 Workspace 协调，schema 锁在前，5 秒锁等待；SSE 每次输出与 15 秒 heartbeat 复权。

`./scripts/check-server-membership.sh` 运行隔离 PostgreSQL 专项；`--browser-review` 构建并冻结对应 Web 产物，启动本轮回环 HTTPS fixture，使用状态文件中的完成标记结束并自动清理。只使用已安装镜像 / 依赖，不操作真实数据或系统信任。正式验证记录见[实施记录](../docs/status/reviews/2026-10-24-membership-lifecycle.md)。

## Project 上下文包

[ADR-0044](../docs/adr/0044-portable-project-context-package.md) 的 migration 019、`internal/contextpackage`、`goldenpath.ContextService` 与受认证 HTTP 入口提供单 Project 协作导出 / 空业务实例导入。`go build ./cmd/nexus-context` 构建独立 CLI，使用 HTTPS Session 和私有凭据文件，不读取数据库 DSN；操作、协议路由和限制见[迁移手册](../deploy/context-package.md)。该 CLI 当前面向 macOS / Linux，不包含在 Compose operations 工件中。

历史身份不可登录，初始 Project restricted 并仅授予导入负责人；真实导入操作与源事实分开保存。来源 API 先验证当前对象读取权限，Web 仅展示安全导入标识。当前默认导出 v9，严格读取 v1～v8。Activity 17 支持权威协作历史的重建，导入历史、映射和审计随整库备份保存。具体取回范围见迁移手册。 [v9 格式与恢复](../deploy/context-package.md) · [首片隔离验收](../docs/status/reviews/2026-10-24-portable-context-package.md) · [v5 替代历史证据](../docs/status/reviews/2026-11-02-decision-supersession.md) · [v6 复核往返与恢复证据](../docs/status/reviews/2026-11-08-decision-manual-review.md)

## 最小备份与恢复

当前备份是 PostgreSQL 17 同 major 的整库运维工件，不是 `.nexus` 开放导出格式。工件目录包含 `manifest.json` 和 custom-format `database.dump`；源库必须完整匹配当前 migrations，所有非系统 relation 必须已经由当前二进制分类。`activity_items` 只保留 schema，不备份投影数据；恢复成功后命令从不可变领域事件重建 Activity。

进入 `server/` 并设置 `DATABASE_URL` 后，备份到一个尚不存在的新目录：

```text
go run ./cmd/nexus-backup --output /path/to/new-backup-directory
```

恢复到一个全新的空 PostgreSQL 17 数据库：

```text
go run ./cmd/nexus-restore --input /path/to/completed-backup-directory
```

两个命令默认从 `PATH` 查找 PostgreSQL 17 的 `pg_dump` 和 `pg_restore`。受控环境可以用 `RADISHNEXUS_PG_DUMP` 与 `RADISHNEXUS_PG_RESTORE` 指定固定绝对路径。连接密码只通过 `DATABASE_URL` 和子进程环境传递；不要把真实 DSN 写入命令参数、日志或仓库文件。

当前 M0 工具桥接只接受显式 `sslmode=disable` 的本地或受控私有连接；TLS 配置会直接失败，因为 `pgx` TLS config 不能被安全近似成 libpq 的 `verify-ca / verify-full` 参数。不要为了使用备份命令而关闭远程数据库原有 TLS 要求；远程 TLS 工具连接需要后续独立冻结。

恢复命令拒绝非空目标，不执行 `--clean`、DROP 或自动覆盖；它以单事务恢复 archive，再显式运行正式 migration 并重建 Activity。manifest checksum、dump SHA-256、PostgreSQL major、migration history、表分类或恢复 TOC 不符合当前合同都会在可能时于目标写入前失败。失败目标不得原地清理后冒充恢复成功，应丢弃并重新创建全新数据库。

双实例往返验证从仓库根运行：

```text
./scripts/check-server-backup-restore.sh
```

该脚本使用两个独立的固定 PostgreSQL 17 容器，验证包含 Channel、Message、messaging-origin Thread 和 collaboration command receipt 的完整 Golden Path fixture、恢复前后所有纳入表、Activity 重建，以及 manifest 漂移、dump 损坏和非空目标失败路径；不会隐式拉取缺失镜像。

## 最小 Markdown Document

[ADR-0028](../docs/adr/0028-minimal-markdown-document.md) 的正式实现由 `goldenpath/DocumentService`、PostgreSQL store 和 `httptransport/DocumentHandler` 承载。migration 010 注册 Document / Ticket `relates-to`，新增 `documents` 与不可变 `document_revisions`，扩展既有协作 receipt 的 `result_revision`。两表与 receipt 都属于备份权威事实。Document 切片引入 Activity projection 版本 2，文档事件可从领域事件全量重建。升级需要显式迁移并配套更新 Go / Web，无跨 schema 兼容窗口。[当前投影版本](internal/goldenpath/query.go)

所有端点在 `/api/v1/workspaces/{workspace_id}` 下，要求当前 Session 与 Workspace membership；POST 另要求同源 CSRF。查询返回 `private, no-store`，不能通过引用授予权限。

工单和文档的详情 GET 支持可选参数 `capabilities=document`。工单响应增加 `data.capabilities.create_document`，文档响应增加 `data.capabilities.write_document`。两者均使用读取当前对象时的 Project 授权，省略参数沿用原响应结构。[ADR-0065](../docs/adr/0065-document-write-capabilities.md)

| 方法与路径 | 用途 |
| --- | --- |
| `POST /tickets/{ticket_id}/documents` | 从当前可读 Ticket 创建 Project 可见文档、首版和来源关系 |
| `GET /projects/{project_id}/documents` | 当前权限过滤的文档分页 |
| `POST /projects/{project_id}/document-preview` | 当前写权限下解析草稿，不持久化 |
| `GET /documents/{document_id}/nexus-view` | 当前版本、权限过滤关系与正常 Activity |
| `POST /documents/{document_id}/revisions` | 指定 `base_revision` 显式保存 |
| `GET /documents/{document_id}/revisions` | 分页读取版本元数据 |
| `GET /documents/{document_id}/revisions/{revision}` | 在当前权限下读取指定历史版本 |
| `POST /documents/{document_id}/restorations` | 明确确认并指定当前基线，将历史内容追加为新版本 |

POST 精确字段、确认及重试语义按 ADR。相同 operation ID / canonical payload 返回原 `applied_revision`，即使当前版本已前进；不同 payload 冲突，重试仍重新授权。归档 Project 可读不可写。Project 权限锁在 Document 锁之前获取，保存与归档 / 撤权串行检查；新命令版本落后返回 `409` 与 `current_revision`。版本、来源、receipt、事件、Outbox 和 Activity 同事务提交，投影失败全部回滚。

`internal/markdown` 只用固定 `goldmark v1.8.6` 解析。原文只统一 CRLF / CR 为 LF，拒绝无效 UTF-8、未配对 JSON surrogate、NUL、超限文本与未知 format。256 KiB 正文、2 MiB JSON、20,000 投影节点与 32 层深度之外，parser hook 调用也受 20,000 次预算限制，防止深嵌套和分隔符输入在投影前消耗过量资源；超出返回固定诊断。基础 CommonMark 映射为封闭 `nexus-markdown-view-v1` 节点，图片 / HTML / 不安全 URL 拒绝保存；不启用 GFM、嵌入或 HTML renderer。历史解析失败明确返回诊断与保留源码，不能恢复为新版本。许可证见 [第三方声明](THIRD_PARTY_NOTICES.md)，本轮验证和局限见[实施记录](../docs/status/reviews/2026-09-26-markdown-document.md)。

## CI Run Nexus View 读取

[ADR-0029](../docs/adr/0029-session-scoped-ci-run-nexus-view.md) 开放 `GET /api/v1/workspaces/{workspace_id}/ci-runs/{ci_run_id}/nexus-view`，复用现有 Session、当前 Workspace membership、Component 授权和事务内 `GetNexusView`。仅允许 GET；响应与错误使用 `private, no-store`、`Vary: Cookie`。合法 Session 下不可发现对象及撤权统一 404。

公开 DTO 仅包含 CI Run ref、终态、四个受控时间、当前 Component、空 Relations 和唯一 `ci-run.recorded`；actor 只含 `kind: plugin`。`started_at` 可空；Activity 发生时间为构建完成时间，接收记录时间单独展示。来源 ID、external run key、receipt、digest、Secret、Jenkins URL 与内部投影字段不输出。字段、引用、时间或事件漂移显式失败。

该读取入口不改变 `VerifiedJenkinsDelivery` 的可信边界。Jenkins 来源认证与受控终态接收由 ADR-0030 的独立 adapter 提供，默认关闭；构建完成不会自动创建 Deployment，人工记录走下节独立权限与确认入口。读取切片原始验证范围见[实施记录](../docs/status/reviews/2026-09-26-jenkins-next-slice.md)。

## staging Deployment 显式记录

[ADR-0031](../docs/adr/0031-session-scoped-staging-deployment-recording.md) 将现有 `RecordStagingDeployment` 接到正式 Session 入口：

- `GET /api/v1/workspaces/{workspace_id}/ci-runs/{ci_run_id}/staging-targets`：当前已授权的 active staging 环境，按 ID 分页，`limit` 默认 25 / 最大 50，`after` 与 `next_cursor` 使用带 Workspace / CI Run 作用域的游标。
- `POST /api/v1/workspaces/{workspace_id}/ci-runs/{ci_run_id}/staging-deployments`：8 KiB 严格 JSON，字段为 `client_operation_id`、`environment_id`、终态 `status`、nullable `started_at`、`completed_at` 和必须为 true 的 `confirmed`。时间为 UTC RFC3339，最多毫秒精度，完成时间不能晚于接收时刻加 300 秒。

写入要求 Session、精确 Origin / HTTPS、CSRF、当前 Workspace membership、来源 / 目标读取资格和独立 active 环境授权。首次 `201`，同一操作者 / 来源 / 操作 ID 的精确重试 `200`，返回 `data.deployment` EntityRef 与 `data.duplicate`。撤权或归档后不能通过旧操作 ID 重放；历史读取保持原权限。不同操作 / 用户再次记录同一 Environment / CI Run 仍为 `409`。

migration 011 扩展既有协作 receipt 的 CHECK，保留 revision 合同。receipt、Deployment、`deploys`、领域事件、Outbox 和 Activity 同事务提交。显式迁移后才能使用匹配版本服务；不通过删除 migration history 回退。备份保留 receipt，恢复后精确重试返回原 Deployment。

本入口记录外部已结束事实，不执行部署、调用 Jenkins、读取 Secrets 或授予环境权限。Environment / Component 配置与独立环境授权管理见下节。


## Component / Environment 配置与环境授权

[ADR-0032](../docs/adr/0032-component-environment-configuration-and-authorization.md) 扩展既有 `ConfigurationService`、配置 Audit / receipt 与 Session 路由。active Workspace owner 可创建 active Component 和 active staging Environment；所有 active Workspace 成员可分页发现既有对象与读取配置。创建只表达责任 Team，不自动赋予部署记录权，也不生成 Repository / CI source / 交付关系。

公共路径统一以 `/api/v1/workspaces/{workspace_id}` 为前缀：`GET / POST /components`、`GET / POST /environments`、各对象的 `GET /configuration`；owner 通过环境的 `GET /deployment-authorizations` 和 `GET / PUT / DELETE /deployment-authorizations/{user_id}` 管理授权。严格字段、分页、状态码和 DTO 以 ADR 为准。PUT / DELETE 必填 `expected_authorization` 与显式确认；成功只表示原请求已经处理，客户端须重新读取当前状态。

migration 012 保留 revoked 授权，重新授予追加新 ID 与 generation，并保持每个环境 / 用户至多一条 active 记录。历史 Deployment 始终关联原授权；旧授予或撤销 receipt 不重新改变权限。事务按账户、membership、Environment、授权记录的顺序加锁；Deployment 同步重查账户状态。撤销允许清理 archived staging 与失效成员，production 不开放管理写入。

创建对象、Audit、receipt、领域事件、Outbox 和 Activity 同事务提交，授权只进入窄 Audit。此切片将 Activity projection 从 2 升至 3，新增 `component.created` / `environment.created`。migration 将既有 v2 投影标为 v3，重建与恢复只依据实际记录的领域事件。全代次授权、成功 Audit / receipt 与旧 Deployment 引用属于既有备份权威表。升级必须显式迁移，旧二进制拒绝新 schema，不能删历史授权降级。


## Repository 映射与 Component 关联

[ADR-0033](../docs/adr/0033-repository-mapping-and-component-relations.md) 沿用 `ConfigurationService` 与 `ConfigurationHandler`。Workspace owner 创建不可变映射，成员共享读取元数据；owner 明确关联 active Component，或按精确 link ID 解除既有关系。多对多 `source-repository` 保留来源、active 唯一与 removed 历史，重新关联生成新 ID。旧 receipt 返回原处理结果后，客户端必须刷新当前关系。

Session API 位于 `/api/v1/workspaces/{workspace_id}`：

- `GET /repositories`、`POST /repositories`、`GET /repositories/{repository_id}/configuration`；
- `GET /repositories/{repository_id}/components`；
- `GET /components/{component_id}/repositories`、`POST /components/{component_id}/repositories`；
- `DELETE /components/{component_id}/repository-links/{link_id}`。

请求复用严格 JSON、CSRF、当前权限与绑定作用域游标；失去可发现性返回 404，缺 owner 写权限为 403，身份 / active 关系 / receipt 冲突为 409。provider origin 与浏览 URL 使用同一规范化规则，拒绝凭据、query、fragment、歧义路径和非 HTTPS；服务端不访问 URL。共享 DTO 不包含 Audit、receipt 或 Secret。

migration 013 新增 `repositories`、关系来源和唯一性约束、Audit / receipt 白名单及 provenance 校验；旧命令摘要保持不变。Activity v4 同事务记录创建、关联与解除，Repository 表纳入权威备份。升级须配套 Go / Web；只读 readiness 拒绝旧二进制 / schema 不匹配。验收覆盖 012 升级、并发撤权、事务故障、重建与全新目标恢复，具体见[实施记录](../docs/status/reviews/2026-10-06-repository-mapping.md)。

## Ticket 与 Component 人工关联

[ADR-0034](../docs/adr/0034-ticket-component-relations.md) 由独立 `TicketComponentService` 复用 EntityLink、协作 receipt、事件与 Outbox。Ticket 所属 active Project 的 contributor / decider / admin 可关联或精确解除；Workspace owner 不绕过 Project。新关联拒绝 retired Component，解除允许所有生命周期；原请求重试重新检查当前权限，不能复活旧关系或解除重连后的新关系。

Session API 位于 `/api/v1/workspaces/{workspace_id}`：

- `GET /tickets/{ticket_id}/components` 与 `POST /tickets/{ticket_id}/components`；
- `DELETE /tickets/{ticket_id}/component-links/{link_id}`；
- `GET /components/{component_id}/tickets`。

写入要求 `client_operation_id` 与 `confirmed=true`，关联另带 `component_id`；严格 JSON 上限 8 KiB。返回 `{link_id,applied:true}`，首次关联 201、重试及解除 200。关系列表默认 25、最大 50，按目标 ID 排序，反向先过滤当前不可读 Ticket，再占页配额和生成作用域游标；不返回隐藏目标或总数。Ticket 列表返回 `capabilities.can_link`，各项包含 `can_unlink`。

migration 014 增加 `ticket --affects--> component`、来源约束、active 唯一 / 反向索引与精确协作 receipt 来源校验。Activity v5 只把两类关系事件投影到 Ticket，字段为 `relation_state`，不改 Ticket `status`、来源 Decision 或更新时间。关系、receipt、事件、Outbox、Activity 同事务；恢复权威表后显式重建投影。Go / schema / Web 配套升级，旧二进制 readiness 拒绝新 schema。自动化与浏览器证据边界见[实施记录](../docs/status/reviews/2026-10-06-ticket-component.md)。


## Ticket 最小优先级与筛选

[ADR-0047](../docs/adr/0047-ticket-priority-and-filtering.md) 定义固定五级优先级，旧行和新工单为 unset / 1。`GET / POST /api/v1/workspaces/{workspace_id}/tickets/{ticket_id}/priority` 使用独立优先级版本与状态版本，沿用当前 Project 写权和精确 receipt；终态须先重新打开。migration 022 / Activity 10 / v3 包与 Go、Web、CLI 成套停写升级，旧工件不接受新 schema。旧 021 备份须用匹配工件恢复空目标后显式迁移。字段、严格查询与分页语义以 ADR 为准，验证见[实施记录](../docs/status/reviews/2026-10-28-ticket-priority.md)。


## Ticket 最小截止日期

[ADR-0053](../docs/adr/0053-ticket-due-date.md) 使用 `GET / POST /api/v1/workspaces/{workspace_id}/tickets/{ticket_id}/due-date` 读取与写入可空日历日期。Project 工单、个人工单与 Ticket Nexus View 的 GET 使用 `include=due_date` 明确请求新增展示形状。migration 026、Activity 14 与 Project 上下文包 v7 配套交付。 [上下文迁移手册](../deploy/context-package.md#ticket-截止日期与-v7)


## 消息转工单与执行讨论

消息建单、来源定位、讨论回复与双向分页沿 [ADR-0054](../docs/adr/0054-message-to-ticket-and-execution-discussion.md) 的 Session API。配套 migration 027、Activity 15、上下文包 v8。使用本地 schema 026 工件复验备份后显式升级时，可从仓库根执行 `RADISHNEXUS_EXECUTION_LEGACY_REF=be1670c ./scripts/check-server-backup-restore.sh`。

### 工单分类与项目内查找

[ADR-0055](../docs/adr/0055-ticket-classification-and-project-search.md) 增加工单分类、项目标签目录以及类型、全匹配标签和字面标题筛选。分类写入与建单支持原操作重试。028、Activity 16、Web 和 v9 上下文包配套交付。本地验证 027 匹配工件的备份和恢复后升级可执行 `RADISHNEXUS_CLASSIFICATION_LEGACY_REF=85b0e52 ./scripts/check-server-backup-restore.sh`。

### 工单与构建的可追溯关联

[ADR-0056](../docs/adr/0056-ticket-ci-run-traceability.md) 增加 Ticket 与 Jenkins CI Run 的人工关联、解除与专用历史，CI Run 可分页反查当前可读 Ticket 和已有 staging 记录。029 与 Activity 17 配套。单 Project 取回沿 v9 的协作范围。可用 `RADISHNEXUS_CI_RUN_TRACE_LEGACY_REF=ad50ff1 ./scripts/check-server-backup-restore.sh` 验证本地 028 匹配工件恢复后升级。

Session 只读 `GET /api/v1/workspaces/{workspace_id}/environments/{environment_id}/deployments` 读取 staging 环境已记录的部署。默认 25 条，最多 50 条，先按完成时间倒序，同一时间按 ID 升序。每页复核环境和来源构建的读权。[ADR-0064](../docs/adr/0064-staging-environment-deployment-history.md)

### 从原讨论追踪交付

Thread 使用 `GET /api/v1/workspaces/{workspace_id}/threads/{thread_id}/delivery-tickets`，并在该路径下按工单分页读取 `/{ticket_id}/ci-runs`，按构建分页读取 `/{ticket_id}/ci-runs/{ci_run_id}/deployments`。每次读取在同一快照中复核当前 Session、Thread、工单来源和完整父级路径。失效路径返回 404。三页均只接受 `limit`、`after` 并使用 `private, no-store`。首次交付采用 schema 029、Activity 17 和单 Project v9。 [ADR-0057](../docs/adr/0057-thread-delivery-trace.md)

### 协作 Nexus View 关系分页

Thread、Decision 和 Ticket 的原 `nexus-view` 继续返回完整关系。通过 `relations=summary` 可独立精简关系并保留创建来源、直接替代关系和现有操作能力，再通过同一路径下的 `/relations` 读取关系页。分页使用 `limit` 和 `after`，可见边界失效返回 409。服务端每页重新校验 Session 和对象权限。 [ADR-0058](../docs/adr/0058-nexus-view-relation-pagination.md)

schema 030 安装入向关系部分索引。复验 029 备份由匹配工件恢复到空目标并显式升级，可运行 `RADISHNEXUS_NEXUS_RELATIONS_LEGACY_REF=93c7095 ./scripts/check-server-backup-restore.sh`。 [升降级流程与证据](../docs/status/reviews/2026-11-15-nexus-view-relation-pagination.md#schema-030-升级与恢复)

### 工单 Activity 历史分页

Ticket 详情支持 `timeline=separate`，响应省略 `timeline` 并跳过全量历史查询。使用同一详情路径下的 `GET /timeline` 分页读历史，支持原有 `include` 组合、`limit` 和 `after`。默认 25 条，最多 50 条，按最近可读事件排序。 [ADR-0059](../docs/adr/0059-ticket-activity-pagination.md)
