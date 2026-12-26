# RadishNexus Web

工作台的「我的工单」列出当前 Workspace 内本人负责、项目活跃且可读的 `open` 和 `in-progress` 工单。可重试失败页或从后续页返回首页。开始处理后工单仍在列表，改派给其他人或结单后重读会将其移出。降为只读且仍是负责人时，成员可回查工单，详情标明「当前不可执行」。[ADR-0052](../docs/adr/0052-workspace-my-tickets.md) · [分页恢复验收](../docs/status/reviews/2026-12-10-my-tickets-page-retry.md) · [双角色交接](../docs/status/reviews/2026-12-14-message-recovery-and-handoff.md#双角色工单交接)

`web/` 是 RadishNexus 第一正式产品形态的 React + TypeScript 入口。当前根路径已经建立最小 authenticated Web Shell，消费正式 login / session / logout transport，允许从当前 Session context 选择 Workspace、分页浏览可读 Project 并打开可读 Channel；Deployment、CI Run、Thread、Decision 与 Ticket 的已知 ID 工具保留在次级入口。Deployment / CI Run 页面安全读取 Nexus View，成功 CI Run 可显式记录外部 staging 部署结果；Ticket 可创建 Markdown Document、人工关联软件组件，并通过稳定组件详情反查可读事项；首页还提供 Repository 映射及组件关联。Project 提供工单、决策与文档列表，Document 页面提供编辑与历史恢复；Channel 页面通过类型化 adapter 分页读取 Message、幂等发送并从 Message 发起 Thread；Thread → Proposed Decision → 人工 Accepted Decision → Ticket 继续使用权限过滤后的 canonical Nexus View 和幂等短请求。Workspace owner 可从首页打开责任 Team 目录，active Workspace 成员可从 `/workspaces/{workspace_id}/initiatives` 发现 Initiative 并打开只读详情，owner 的创建、元数据编辑和独立状态流转沿 ADR-0066 复核。原 Decision、CI Run 与 Deployment 代表原型移动到显式 `/prototype/nexus-view`，不参与真实失败 fallback。

## 本地运行

使用 Node 24 LTS 与 npm 11：

```bash
cd web
npm ci
npm run dev
```

从仓库根执行可信检查：

```bash
./scripts/check-web.sh
```

该检查覆盖 Prettier、Oxlint、Vitest + jsdom 状态测试、严格 TypeScript、Vite production build，以及 lockfile 来源、integrity、许可证和 lifecycle script 基线。`npm ci` 默认受 `.npmrc` 约束，不执行依赖 lifecycle scripts。

工作台通过会话和工作区检查后，按路由加载频道详情、协作详情（讨论、决策、工单）和文档详情。详情模块加载或渲染失败时，工作台保留导航并显示「重新加载页面」。该入口重新加载当前地址并再次检查会话和工作区。[详情加载验收](../docs/status/reviews/2026-12-10-project-ticket-page-retry.md#vite-构建与详情加载)

需要人工复核完整 browser → HTTPS → Session → PostgreSQL 链路时，从仓库根显式运行：

```bash
./scripts/run-authenticated-web-browser-fixture.sh
```

该入口会先构建 Web，再启动一次性 PostgreSQL 容器、fixture upstream 与固定 Caddy HTTPS reverse proxy，并输出 origin、当前 Caddy CA、contributor / decider 两个测试账号、canonical Deployment / Channel / Thread path 与 stop 文件。它不会拉取缺失镜像，也不是产品默认账号或常驻开发服务；浏览器必须在连接前精确核对并临时信任本次 CA，不应绕过证书告警。复核结束后创建输出的 stop 文件，fixture 会退出并清理容器、volume 与临时状态；临时导入钥匙串的 CA 仍须由操作者按本次完整指纹删除。

## 当前边界

- Go 服务按当前主体过滤 `NexusViewData` 和列表响应。Web 按返回的条目和能力展示入口，服务端在每次请求时重新判定读写权限。
- `restricted` 条目在类型上不携带 EntityRef、对象类型、关系类型、标题、来源或时间；`hidden` 条目不进入客户端数据。
- 根路径先通过 `GET /api/v1/auth/session` bootstrap；只有稳定 `unauthenticated` 错误进入登录表单，网络、服务和响应契约错误必须显式失败并允许重试。
- 登录使用私有邮箱与密码，展示名独立；凭据只保留在受控表单和当前同源请求体，不写入 URL、浏览器 storage 或自建 Cookie。Session token 只由服务端 `HttpOnly` Cookie 承载；登出从可读 CSRF Cookie 构造正式请求。
- `/account` 展示服务端返回的登录方式，提供 owner 创建邀请与当前用户接受邀请；未登录用户可在首页兑换邀请并创建本地账户。邀请码不写入 URL 或 Web Storage，不自动授予 Project 角色或受限 Channel 成员资格。Radish 登录按 capability 隐藏，真实 provider 当前未装配；精确身份合同见 [ADR-0023](../docs/adr/0023-local-account-and-radish-oidc-login.md)。
- Workspace 选择来自 Session context，但不写入 Session 或授予权限；canonical 业务请求仍按路径 Workspace 重新验证 current membership。
- 首页可浏览 Project 和 Channel。两个列表均可重试失败页，后续页也可返回各自的首页。频道列表恢复期间保留选中的项目，项目失权时清除选择并重读可读项目目录。进入 Project 后可查找工单、按状态筛选决策或翻阅文档列表，进入频道后可分页浏览可读讨论。已有 staging 部署可从环境历史或相应 CI Run 打开。次级 ID 工具支持 `dpl_`、`cir_`、`chn_`、`thr_`、`dec_` 和 `tkt_`。[项目与频道分页恢复验收](../docs/status/reviews/2026-12-10-workspace-discovery-page-retry.md)
- Initiative 列表沿 Workspace active membership 读取并支持分页失败重试，详情在 `401` 时回到认证流程，在 `404` 时清除当前对象。owner 创建、元数据编辑和状态流转均使用同源 Session、CSRF、Origin、`client_operation_id` 与 revision，服务端重新核对 owner 权限。首片没有关系写入、提醒、通用 Timeline 或评论附件，`.nexus` 便携上下文包仍是 Project-scoped 并明确排除 Initiative，正式 HTTPS fixture 双角色验证待补。[ADR-0066](../docs/adr/0066-initiative-minimum-metadata-and-discovery.md) · [Initiative 首片实施与验证](../docs/status/reviews/2026-12-20-initiative-first-slice.md)
- canonical Deployment 页面只调用同源 `/api/v1/workspaces/{workspace_id}/deployments/{deployment_id}/nexus-view`，使用 `credentials: same-origin`、`cache: no-store`、显式公开 DTO 和运行时校验；未知形状不会被当成成功页面。
- canonical Channel 页面用原生 EventSource 调用 ADR-0020 的同源 SSE，并继续用 ADR-0018 的三个短请求读写：先等待 `ready`，再读取 canonical history；history 期间的 `message.created` 先缓冲，完成后按 Message ID 去重合并。发送失败时为未修改正文保留同一 `client_operation_id`，`200` 精确重试不会追加重复 Message。
- 频道历史中可以从原消息「查看讨论」，刷新或重新进入后按当前权限取回标题和详情链接。未创建和当前不可读显示同一空态。频道回复上的「打开所属讨论」直接进入这条回复所在的 Thread；「查看此回复发起的讨论」按需查找以它为来源的另一个 Thread。浏览器从前进后退缓存恢复频道时会重新读取可见历史。[ADR-0060](../docs/adr/0060-message-started-thread-lookup.md)
- 打开频道内的「频道讨论」可按页浏览可读标题并进入讨论。读取失败时可重试本页，后续页也可返回列表首页。讨论列表的恢复只重读讨论，保留消息历史的阅读位置与未发送草稿。每次读取都按当前权限检查源消息与目标讨论。[ADR-0061](../docs/adr/0061-channel-thread-discovery.md)
- Thread 详情的「打开原消息」按来源关系定位频道消息；若原消息是回复，打开其所属讨论并定位到该回复。来源失权后，仍有权限的成员可继续阅读子讨论。[ADR-0062](../docs/adr/0062-thread-source-message-navigation.md)
- 浏览器自动重连沿用原生 `Last-Event-ID`；`resync-required` 关闭旧流、建立新边界并全量重读，断线错误链只允许一次 Session + canonical history 诊断，不做持续轮询。`access-revoked` 或诊断所得 `404` 会清空正文、草稿和 Thread 结果，Session `401` 回到登录态；事件顺序、cursor、空控制数据或 DTO 漂移均 fail closed。
- 频道历史或频道讨论列表返回 `404` 时，页面清除旧内容并提示频道不可访问。在单条回复上查询它发起的讨论时，来源失权的 `404` 会触发频道历史重读，移除失权回复及其链接。Thread 创建只发送 Source Message ref、标题和可见性。
- canonical Thread、Decision 与 Ticket 页面使用 ADR-0019 的同源短请求；Ticket 状态命令按 ADR-0039 增量扩展。Thread 创建 Proposed Decision；Decision 必须由有权主体勾选明确确认后人工 acceptance，接受后才能创建 Ticket；写入发生网络歧义且表单未变化时保留同一 `client_operation_id`。
- 协作页区分来源与后续结果，支持 Thread → Decision → Ticket 的双向 canonical 跳转；readable relation 必须携带 `direction`，Go 与 Web 成套升级和回退，见 [ADR-0022](../docs/adr/0022-transactional-activity-and-incoming-relations.md)。
- 协作 adapter 对 Current、Relations、Timeline、结构化来源、状态与受控时间执行严格运行时校验；restricted evidence 不携带类型、ID、关系名、标题或时间。协作请求的 `401` 回到登录态，后续 `404` 会清除已渲染内容、草稿和成功结果。
- `/prototype/nexus-view` fixture 是明确标注的静态代表数据，不作为 canonical 页面请求失败时的 fallback。
- 公共结构化 ref 只在展示 adapter 中转换为 `entity://type/id`；静态 fixtures 与组件断言也使用同一 canonical 引用格式和正式类型前缀。
- CI Run fixture 与后端安全投影同形，只包含状态、四个受控时间、当前 Component 与唯一 `ci-run.recorded`；不包含 source ID、external run key、delivery receipt、digest、Secret、原始 payload 或外部 URL。
- Deployment fixture 只包含终态、三个受控时间、Environment、来源 CI Run、`deploys` Relation 与唯一 `deployment.recorded`；不包含 authorization、调用 source、Jenkins 来源字段或执行日志，并明确区分“来源构建成功”和“部署失败”。
- 状态检视器只用于人工复核 Deployment 的 succeeded、failed、loading 与 error；Decision 的 empty / restricted 和 CI Run 的安全状态继续由组件测试覆盖。检视器不是未来产品导航。
- Web 按 pathname 打开对应页面。Go server 从显式绝对 `RADISHNEXUS_WEB_ROOT` 同源交付 production build，允许直接访问和刷新的完整路径见[服务端页面清单](../server/README.md#authenticated-web-shell)。缓存和安全 Header 沿用 [ADR-0015](../docs/adr/0015-same-origin-authenticated-web-shell.md)。

## 依赖与许可证

生产依赖只有 React 与 React DOM。构建、测试和格式工具使用 Vite、TypeScript、Oxlint、Vitest、Testing Library、jsdom 与 Prettier；直接依赖采用 MIT，TypeScript 采用 Apache-2.0。完整锁定依赖只允许来自官方 npm registry，必须携带 SHA-512 integrity，并限定在 `scripts/check-dependencies.mjs` 已审阅的 SPDX 许可证集合内；许可证或 lifecycle script 漂移会让检查失败。

## Project / Channel 浏览

首页消费 [ADR-0025](../docs/adr/0025-project-and-channel-discovery.md) 的两个只读 GET 合同。列表每次显示一个查询页，翻页与返回均重新读取，不拼接权限可能过期的旧页。切换 Workspace / Project、主动刷新和窗口重新获得焦点会清理旧内容；请求取消与迟到结果保护避免旧作用域覆盖新页面。归档对象标明可浏览，访问失效清空内容，Session 失效回到登录。没有权限变化实时推送，最终打开频道仍由服务端复权。

`workspace/WorkspaceHome.tsx` 承载首页和次级 ID 工具，`ProjectBrowser.tsx` 承载列表状态，`api.ts` 集中校验安全响应。没有新增浏览器存储、前端权限推断或依赖。基础配置入口按 [ADR-0026](../docs/adr/0026-foundation-configuration-and-membership.md) 开放，所有命令仍由服务端独立重新授权。

## Project 工单浏览

`workspace/ProjectTicketsPage.tsx` 与 `project-tickets-api.ts` 实现 [ADR-0038](../docs/adr/0038-project-ticket-discovery.md)。首页选中 Project 后，“查看项目工单”与文档入口并列，进入 `/workspaces/{workspace_id}/projects/{project_id}/tickets`；列表打开原 Ticket 详情，详情的 Project 区可返回列表首页。直接地址、刷新与登录后恢复原路径已接入正式 Web Shell。

项目名称 / 归档状态复用现有 configuration 读取，与只读工单列表按同一请求代次加载；任一失败、撤权或 Session 失效都清空旧标题与条目，取消和迟到响应不能恢复旧内容。分页 cursor 栈仅在页面内存，刷新、焦点 / 可见性恢复和浏览器后退重读首页。按 ADR-0039 严格接受四状态并统一显示中文标签；空态不推断隐藏对象；列表不提供状态修改和可变排序。筛选现由 ADR-0047 扩展为状态 / 负责人 / 优先级三组单选 AND 条件，默认全部，切换条件清空旧页并回首页。同页刷新 / 恢复保留条件，重挂载或整页重载恢复默认。桌面、手机长标题、键盘与撤权恢复证据见[实施记录](../docs/status/reviews/2026-10-13-project-ticket-discovery.md)。

组合筛选后的列表读取失败，可重试本页或返回当前筛选的首页。两项操作都重新读取项目和工单。项目失权时清除标题与工单链接，恢复访问后从当前筛选的首页读取。[分页恢复与来源回查验收](../docs/status/reviews/2026-12-10-project-ticket-page-retry.md)

项目工单页也可切换到「状态看板」。四列按状态独立翻页，共用负责人、优先级、分类、标签与标题筛选。临时读取失败时可重试该列当前页，后续页也可返回该列首页。恢复只重读这一列，保留其他列的页码和阅读位置。项目失权时清除整张看板。点击标题可进入 Ticket 详情，切换视图或刷新会从首页重新读取，归档项目可浏览历史工单。[看板分页恢复验收](../docs/status/reviews/2026-12-10-ticket-board-column-page-retry.md)

## Project 决策只读发现

`workspace/ProjectDecisionsPage.tsx` 与 `project-decisions-api.ts` 实现 [ADR-0040](../docs/adr/0040-project-decision-discovery.md)。首页 Project 的“查看项目决策”进入 `/workspaces/{workspace_id}/projects/{project_id}/decisions`；列表按 ADR-0048 / 0049 显示问题原文及“待确认 / 已确认 / 已拒绝 / 已被替代”，打开既有 canonical Decision 详情，详情按自身 Project 返回列表首页。支持直接地址、刷新和退出后重新登录恢复。

列表默认展示全部，选择一种状态后从该状态的第一页开始，前后翻页均保留选项。临时读取失败时可重试当前筛选的原页，也可从后续页返回该筛选的首页。项目不可访问时清除标题和决策链接，恢复访问后从当前筛选的首页重读。「刷新决策列表」重读当前筛选的第一页，从详情重新进入列表恢复全部状态。客户端同时校验 ref、状态、问题文本、顺序及分页结构，问题按纯文本显示。接受、拒绝与来源读取沿用详情入口。[ADR-0063](../docs/adr/0063-project-decision-status-filter.md)

Project 名称 / 归档状态与列表共用请求代次，任一失败清空二者。游标栈仅存于页面内存。focus / 可见性恢复、popstate 和 BFCache pageshow 重读首页，pagehide 清理旧内容。401 返回登录，404 清除项目名。桌面、手机、键盘、证据隔离和撤权场景见[原列表验证](../docs/status/reviews/2026-10-18-project-decision-discovery.md)与[状态筛选验证](../docs/status/reviews/2026-11-23-project-decision-status-filter.md)。

工单的 Activity 建单记录可直接打开来源决策。若工单来自消息，只有当前历史中的可读消息与详情返回的消息 ID 相符时，才提供“打开原消息”。频道消息定位到原频道，回复定位到所属讨论。执行讨论的关联与解除记录都可打开当前仍可读的讨论。决策的 Activity 可打开提案的原讨论或替代关系另一端的决策。[活动来源导航验收](../docs/status/reviews/2026-11-29-activity-source-navigation.md)

## Decision 接受与拒绝

`collaboration/DecisionActions.tsx` 在同一详情按服务端 accept / reject 能力显示动作；拒绝需要可公开的理由和明确确认，修改理由或动作即清除旧确认。四状态严格渲染，拒绝保留主体、时间、理由、来源和 Activity，不提供创建 Ticket；accepted 继续按独立 create_ticket 能力显示工单创建。

未确认请求保留在页面内存；网络未知只允许原 payload / operation 重试，刷新 / 焦点复核不能换成另一个决定。409 清理确认并重读，切换对象、撤权和失效 Session 清理旧内容，取消与迟到响应不能恢复旧对象；整页重载不承诺保存未确认请求。原接受请求在来源随后 superseded 后仍按 retry_decision 核验，成功提示“原接受操作已确认，以当前状态为准”。拒绝原始证据见[实施记录](../docs/status/reviews/2026-11-02-decision-rejection.md)。

## Decision 最小替代

`collaboration/DecisionSupersession.tsx` 从新 accepted 详情按 supersede 能力开放入口。同 Project 候选默认展示四种状态，勾选「只看已确认」可按该状态跨页查找。只有另一条 accepted 可选。每次选择都重读旧详情，显示双方结论、理由、来源和当前版本。翻页或切换筛选会清除上次选择及确认。提交绑定双方版本，竞争返回 409 后重读，已被替代的旧结论会提示重新选择。双向 relation 展示理由、操作者与时间，双方 Timeline 分别解释“被替代 / 替代了旧结论”。superseded 保留原接受内容，不允许新接受、拒绝或创建 Ticket。[候选筛选验证](../docs/status/reviews/2026-11-23-supersession-candidate-filter.md)

候选读取失败时可重试本页或从后续页返回当前筛选的首页。恢复会清除旧选择、理由和确认。项目失权时清除候选和决策详情。[替代候选分页恢复验收](../docs/status/reviews/2026-12-10-supersession-candidate-page-retry.md)

未知替代保留原双方、版本、理由和 operation，双方 retry_decision 当前仍有权才允许精确重试；不能因首次动作不再可用而丢弃原请求。`DecisionTicketCreation.tsx` 同样保留未知的原创建请求，按 retry_ticket_creation 核验同一 Ticket。双方读取、取消、撤权与迟到响应保护保持页面内存范围，无新依赖或持久化。完整 Decision DTO 必填 nullable rejection_reason 与 decision_revision；微秒时间比较保留锁内 +1µs 的合法差异。

Go / Web / CLI / schema 024 / Activity 12 / v5 包配套升级；桌面、390px、键盘、真实 409、已提交后丢响应的三类重试、撤权与执行继续的分层证据及焦点 / BFCache 限制见[实施记录](../docs/status/reviews/2026-11-02-decision-supersession.md)。

## Decision 最小人工复核

在 accepted Decision 详情打开「记录人工复核」，可从同项目的可读频道分页选择补充讨论，也可粘贴同源 Thread 链接。两种入口都重读讨论详情后才允许确认，原讨论在选择器中标明且不能重复选择。保存时服务端复查权限。[ADR-0050](../docs/adr/0050-decision-manual-review.md) · [选择器验证](../docs/status/reviews/2026-11-23-decision-review-evidence-picker.md)

从项目频道选择补充讨论时，频道和讨论列表均可重试各自的失败页。草稿可在临时读取失败期间保留，选择补充讨论后仍需核对当前读权并确认保存。 [频道与讨论选择器验收](../docs/status/reviews/2026-12-09-project-thread-picker-page-retry.md)

在 Activity 旁的「复核历史」可逐页往返、重试本页或直接返回最新复核。决策被替代后，复核继续归属旧决策，保留当时的版本。重读时，只要缺少一条所需讨论的读权，依赖该讨论的整条复核就会隐藏。其他可读记录仍可查看。[历史分页验收](../docs/status/reviews/2026-12-06-decision-review-history.md) · [替代后的证据权限](../docs/status/reviews/2026-12-14-decision-review-history.md#按当前证据权限重读)

复核结果未确认时，原页面保留提交内容和操作标识。即使另一名成员已替代该决策，仍有权的提交者也可点「重试原复核」核验原记录。切回页面时，补充讨论读权核对完成前不能重试。若已失权，页面清除待重试操作。若核对后才失权，服务端拒绝重试，页面重读并清除受限历史。恢复读权后可重新查看历史，不会自动提交。[双角色重试验收](../docs/status/reviews/2026-12-14-decision-review-receipt.md#双角色重试)

## Ticket 状态操作

`collaboration/TicketStatusActions.tsx` 在现有详情展示状态、版本和当前允许动作。完成、取消、重新打开二次确认，开始处理与返回待开始使用明确按钮；没有乐观修改。成功后读取完整 Nexus View，409 清理旧确认并重读；网络未知保留原 payload / operation ID，由用户精确重试，不能从当前状态相同推断操作成功。

刷新、focus / 可见性恢复、后退恢复重新检查对象与能力；旧请求被取消，迟到结果不能恢复旧页面。仅内存保留未确认操作，导航到其他作用域或失去权限时清空；无写能力只展示状态历史。列表保持只读，无新依赖。严格 adapter、创建重试、历史与浏览器证据见 [ADR-0039](../docs/adr/0039-ticket-status-transitions.md) 和[实施记录](../docs/status/reviews/2026-10-13-ticket-status-transitions.md)。

## 基础对象与成员配置

`workspace/ConfigurationPanel.tsx` 提供 owner 的 Team / Project 创建、显式初始 admin 确认、Channel 创建；`workspace/TeamDirectory.tsx` 在 Workspace Home 提供 owner 专用的责任 Team 分页目录，显式展开后读取名称和稳定 ID，读取失败可重试当前页或返回首页。`configuration-api.ts` 校验专用响应。成员选择使用稳定 ID 与展示名区分重名，不返回邮箱。界面说明撤权会清除从属私密授权；成员和管理责任操作由下述 ADR-0045 面板承接。

写请求复用现有同源 Session / CSRF；连续点击被阻止，网络或 5xx 模糊失败保留原 operation ID，成功后重新读取当前列表。配置面板和分页在刷新、焦点复核与作用域切换时清理旧数据，取消或忽略迟到结果。普通配置能力由服务端返回，客户端显示不构成授权。首次访问通过 `auth/SetupGate.tsx` 与 `setup-api.ts` 实现 [ADR-0027](../docs/adr/0027-first-visit-administrator-setup.md)：Session 确认未登录后读取初始化状态，required 展示首位管理员表单，complete 进入正式登录，unavailable 提示部署者配置。状态读取失败可重试；提交后清理码与密码，模糊结果必须重新检查状态，不自动重放创建。

## 成员生命周期与管理交接

`workspace/ManagementPanel.tsx` 与严格 `management-api.ts` 实现 [ADR-0045](../docs/adr/0045-membership-lifecycle-and-management-handoff.md)：首页 Workspace 管理、Project 成员，以及 canonical Channel / Thread 的私密成员面板。候选来自当前作用域的服务端分页，显示展示名与稳定 ID，不要求手输用户 ID。提供预览、能力变化说明、确认勾选、增补管理员、角色变更、交接及退出；Workspace owner 可暂停、恢复、移除和签发绑定退出代次的再次加入邀请。本人可分页查看当前可见管理责任。

未知结果在内存保留原请求和 operation ID，支持精确重试及 `/account` 本人结果查询；`not_observed` 不代表回滚。邀请只在首次成功响应显示，重试与结果查询不重放 token。退出成功返回可访问入口；再加入不恢复旧对象权限。Session context 的 `requires_authentication` 只限制对应 Workspace，账户页重新认证可建立新会话。焦点、页面恢复、作用域切换和权限失败清理过期内容；迟到 Session 读取不能覆盖新登录或撤权结果。

管理面板不授予业务写能力：局部 viewer manager 可管理成员，仍不可发送消息或确认 Decision。部分既有业务表单仍允许提交后显示服务端拒绝，不据此声称全部按钮已按写权限隐藏。390px、键盘、双标签冲突、SSE 清屏、退出确认丢失及再次加入的实际证据见[验证记录](../docs/status/reviews/2026-10-24-membership-lifecycle.md)。

## Workspace owner 主动交接

首页 `workspace/OwnerTransferPanel.tsx` 与 `owner-transfer-api.ts` 实现 [ADR-0042](../docs/adr/0042-workspace-owner-handoff.md)。owner 从当前候选中按展示名和稳定 ID 选人，明确确认后提交双方角色代次；近期认证不足提示重新登录。界面说明原有 Project admin 和 Deployment 显式权限保留。普通成员仍可打开本人历史结果查询，不能读取候选或发起新交接。

不确定结果保留原 operation ID 与原请求于页面内存，允许复制 ID、主动查询及原样重试；`not_observed` 不表示回滚。关闭面板保留在途结果，刷新或重登后可粘贴 ID 查询；丢失原请求后不使用当前代次重新构造。粘贴 ID 查询未观察到结果或失败时，在页面内保留未确认 ID 并禁用新交接；清空输入或查询另一笔成功不能解除原操作保护，对应历史成功确认后解除。换账户或 Workspace 清理原操作，不写 Web Storage。

成功、focus、pageshow 与可见性恢复重新读取当前 ownership / Session；迟到 Session 响应不能覆盖新一轮状态。角色变化清理 owner 管理候选、配置和未交付的邀请码；保留仍有权读取的项目。历史结果只描述当时事实，不推断当前 owner。桌面、390px 手机、键盘、同名消歧和响应丢失证据见[实施记录](../docs/status/reviews/2026-10-18-workspace-owner-handoff.md)。

## 共享工作台

已登录页面由 `WorkbenchShell.tsx` 与 `workbench.css` 提供共享布局，采用 Radish 家族暖纸底、灰玉品牌色和墨蓝主操作。桌面侧栏宽 224px；900px 及以下改为顶部导航与原生模态 `dialog` 抽屉，支持 Escape、焦点约束与关闭后焦点返回。导航只使用 Session 中的 Workspace 和现有入口，不推断 Project 名称或权限。

Document 默认集中阅读，标题下保留来源 Ticket 入口。“文档信息”在宽屏展开 288px 侧栏，在 1180px 及以下切换为单栏。“返回阅读”和 Escape 将焦点与滚动位置还给原入口。在“最近活动”选中一条记录，会按当前读权打开该次操作产生的版本，并将焦点移到版本对比标题。例如，“版本 3 · 恢复自版本 1”打开版本 3，与当前正文对照。执行恢复仍需单独确认。[工作台布局](../docs/status/reviews/2026-09-26-workbench-ui.md) · [活动与版本验收](../docs/status/reviews/2026-11-29-document-activity-revision.md)

## 最小 Markdown Document

`document/api.ts` 消费 [ADR-0028](../docs/adr/0028-minimal-markdown-document.md) 的八个操作并严格校验响应。Ticket 提供创建入口，明确提示新文档对 Project 可读成员可见。工作台选中的 Project 与文档详情均提供项目文档列表入口。列表支持前后翻页，读取失败可重试本页，后续页也可直接「返回本层首页」。两项操作均按当前读权重读标题和版本。项目失权时清除文档链接和分页入口。[项目文档列表恢复验收](../docs/status/reviews/2026-12-10-project-document-page-retry.md)

`DocumentPage.tsx` 使用普通 textarea 编辑服务端权威 Markdown，预览复用服务端 parser；`MarkdownView.tsx` 只将封闭节点映射为固定 React 元素，不注入 HTML、不使用第二套 parser，也不渲染图片或嵌入。

草稿只在当前页面内存。显式保存携带基线 revision，发生版本冲突后，有写权的成员可保留草稿，在重读的正文旁手动合并并确认重新应用，再发起新的保存。未保存时离开、刷新及退出均有提示，没有 Enter 保存快捷键。

网络中断或 5xx 导致保存结果未知时，编辑区显示“保存待确认”。编辑框冻结提交时的标题、正文和基线。只要仍有写权，即使切回页面读到其他成员的新版本，原稿也保持不变。页面不会据此提示冲突或自动重发。“重试原操作”复用原输入和 operation ID。恢复回执丢失时，重试也沿用原来的基线、恢复来源和确认标记。[保存回执验收](../docs/status/reviews/2026-12-14-document-save-receipt.md#双角色复验)

保存或恢复已确认后，回执显示该次操作生成的版本。若最新详情读取失败，页面将留存的正文标为“上次读取”，暂停编辑和恢复。可点“读取最新版本”或切回页面重读，无需重发写入。读回的版本号须达到回执版本和本页已读取正文版本中较大的一个，再按最新写权限开放操作。[恢复回执与正文读回验收](../docs/status/reviews/2026-12-14-document-restore-receipt.md#双角色复验)

在“版本历史”中用“更早版本”和“较新版本”翻页，点“版本历史”回到最新一页。读取中断可重试本页，后续页也可直接“返回最新历史”。若正文比已打开的历史首页更新，可点“刷新版本历史”。这些操作只重读历史列表，清除旧对比并保留编辑草稿。[历史分页恢复验收](../docs/status/reviews/2026-12-10-document-history-page-recovery.md)

历史首页比正文更新时，页面提示两个版本号。从历史或最近活动选中具体版本后，页面先读取该版本，再重读当前正文、来源与写权限。重读失败或正文落后于已知版本时不展示对比，也不能恢复。重读成功后如发现编辑基线已过期，保留有写权成员的草稿供手动合并。恢复仍须单独确认，追加为新版本。[工单交接后的版本回查](../docs/status/reviews/2026-12-14-ticket-document-handoff.md#双角色交接)

恢复时若另一名成员已保存新版本，服务端会拒绝旧基线并返回当前版本号。页面保留所选历史版，自动重读正文。读取失败时保留错误信息，将旧正文标为“上次读取版本”，暂停恢复确认。点“读取最新版本”或切回页面可重新读取。读到服务端指出的版本或更新版本且仍有写权后，才能重新对比并确认。取消确认不会发出恢复请求。[并发恢复与来源验收](../docs/status/reviews/2026-12-14-document-restore-conflict.md#双角色复验)

读取失败显式提示，读权失效时清除正文、草稿、预览、历史、来源链接和待重试输入。焦点恢复和主动刷新会重新验证，未接入权限推送或轮询。

首次打开工单和文档时，Web 在详情 GET 中请求文档写权限。只读成员可沿工单关联阅读文档或对比历史版本。活跃项目中有贡献权限的成员可创建、编辑、预览或恢复。焦点恢复或主动重读确认降权时，页面清除草稿、预览和待重试输入，继续展示本次读取的内容。[读取合同](../docs/adr/0065-document-write-capabilities.md)

在工单详情创建或预览设计文档时，403 / 404 会清除表单并触发工单读权复核。成功后重新显示工单及可见关联，本次停留期间关闭文档表单。若创建结果因网络中断或 5xx 未确认，页面保留原输入与操作标识，同一工单重新获得焦点后仍可手动精确重试。确认工单失权或离开该工单时丢弃待重试输入。[工单文档入口验收](../docs/status/reviews/2026-11-29-ticket-document-creation-refusal.md)

首次创建或精确重试确认成功后，“关联对象”自动重读当前页，沿用服务端排序和每页 25 项的分页。当前页已满时，可用“打开设计文档”直接查看新文档，或翻页找到它。关联读取中断时，“重试本页关联”只重试当前页的读取。确认工单失去读权时，页面一并清除工单和创建结果链接。[创建后刷新关联验收](../docs/status/reviews/2026-11-29-ticket-document-relation-refresh.md)

保存、草稿预览或恢复收到 403 时，页面清除草稿、旧正文、历史对比和待重试输入，并自动重读文档。读权仍有效时显示服务端最新正文，本次停留期间可以查看版本历史，编辑和恢复入口收起。重新进入时按最新详情中的写权限展示可用操作。复核遇到网络中断时可以重试读取，确认失去读权时显示“文档不可用”。[写操作被拒后的阅读验收](../docs/status/reviews/2026-11-29-document-write-refusal.md)

安全展示失败时仅提供显式源码查看；源码以 React 文本输出。链接只接受绝对 HTTP(S)，拒绝用户凭据、控制符与反斜杠，外链使用 `noopener noreferrer` 和 `no-referrer`。新功能没有新增 Web 依赖或浏览器持久化。自动化、隔离 Chrome、手机布局和原生 IME 剩余复核范围见[本轮记录](../docs/status/reviews/2026-09-26-markdown-document.md)。

## CI Run 正式读取

`nexus-view/ci-run-api.ts` 校验 [ADR-0029](../docs/adr/0029-session-scoped-ci-run-nexus-view.md) 的字段白名单、终态、受控时间和一致的 Component / Timeline，并消费同源无缓存 GET。`CIRunPage.tsx` 复用已登录工作台与 Nexus View 组件，提供主动重读、失败重试、焦点复权、401 退出与 404 清空；取消或迟到响应不能覆盖更新后的视图。空开始时间显示“未提供”。

正式路径为 `/workspaces/{workspace_id}/ci-runs/{ci_run_id}`。首页次级 ID 工具支持 `cir_`，Deployment 页可跳转来源 CI Run。工作台的组件目录也提供入口：点击组件名，在“组件构建”按运行 ID 分页查阅终态与完成时间。点击某次运行可进入详情，再点组件名返回。页面说明构建成功不代表已经部署，不公开 Jenkins 外部地址；成功构建的显式记录入口见下节，失败 / 取消构建不提供该动作。静态代表数据仍只服务原型和测试。

组件构建列表暂时读取失败时，可重试当前页或从后续页返回首页。工单里的构建选择器共用此行为，读回结果后仍需选择具体运行并确认关联。组件失去读权时，详情和旧构建链接会清除。 [组件构建重试验收](../docs/status/reviews/2026-12-09-component-build-page-retry.md)

## staging 部署结果记录

成功 CI Run 的正式页面提供“记录 staging 部署结果”，用于登记已在外部完成的部署。表单读取当前用户已获授权的 staging 环境，要求选择实际结果、填写外部完成时间并确认摘要；不预选成功，也不复用构建时间作为部署时间。记录成功后进入既有 Deployment 页面。

用“上一页环境”和“下一页环境”逐页查找目标，或点“重新读取环境”回到首页。每次都按当前授权重读目标列表。表单会清除环境选择和确认，保留已填的部署结果与时间。取消后重新打开则从空白表单和环境首页开始。[目标环境分页验收](../docs/status/reviews/2026-12-06-staging-target-back-navigation.md)

读取环境列表暂时失败时，可以保留构建详情和表单草稿，用“重新读取环境”从首页重读。若列表返回 404，页面清除构建摘要、关联工单、已有部署链接和登记表单。重新读取构建并通过当前权限校验后，可从空白登记表单重新开始。 [来源失权与读取重试验收](../docs/status/reviews/2026-12-09-staging-target-source-access.md)

首次提交被明确拒绝后，表单重新读取获授权目标。来源构建仍可读时，保留已填写的结果和时间，要求重新选择环境并确认。若目标读取也返回 404，复用构建详情的失权处理。 [提交恢复验收](../docs/status/reviews/2026-12-09-staging-submission-recovery.md)

若网络或响应异常导致结果未知，表单保留原操作 ID 和请求内容，用户可显式“重试原请求”。本次重试被拒时，先前提交仍可能已写入。刷新或放弃本地重试不会撤销可能已经写入的事实。每次提交时服务端重新校验权限。 [ADR-0031](../docs/adr/0031-session-scoped-staging-deployment-recording.md)

隔离浏览器 fixture 可在仓库根设置 `RADISHNEXUS_BROWSER_STAGING=1` 后运行 `scripts/run-authenticated-web-browser-fixture.sh`：通过正式 service 准备成功 CI Run，跳过预置 Deployment，返回 `ci_run_path` 供页面真实记录验收。需要事先授权启动测试服务；fixture 的 Go 后端与 HTTPS 入口仅绑定 loopback，结束后按 stop 文件清理。

## 组件与环境

首页“组件、环境与代码库”由 `workspace/DeliveryConfigurationPanel.tsx` 承载，使用当前 Workspace 发现既有 Component / Environment，并展示配置详情。owner 使用现有 Team 选择器创建 active Component 或 staging Environment；普通成员不读取 owner 专用目录。对象创建不自动授权任何人。

staging 环境详情可分页查阅已记录的部署及来源构建。遇到临时读取失败可用“重试本页部署历史”保留当前页，后续页也可用“返回本层首页”。每次读取都复核读权，单独撤销记录权仍可查历史。环境失去读权时清除详情和追溯链接。 [环境部署历史验收](../docs/status/reviews/2026-12-09-environment-deployment-history-retry.md)

`EnvironmentAuthorizationEditor.tsx` 使用同 Workspace 成员选择器和最新授权 ID / 状态进行显式授予、撤销与重新授予；给本人授权也必须确认。归档 staging 仅允许撤销，非 staging 只展示已有授权。失权或切换作用域清空管理视图，迟到请求被丢弃。网络结果不明时冻结原 payload / operation ID，用户可精确重试或放弃本地待确认请求后刷新；成功不乐观推断当前权限。合同见 [ADR-0032](../docs/adr/0032-component-environment-configuration-and-authorization.md)。

分页、反馈与基础创建请求复用 `configuration-hooks.ts` / `configuration-ui.tsx`，API 运行时校验集中在 `delivery-configuration-api.ts`。配置样式复用工作台，在手机保持可读并提供键盘确认。未增加依赖、浏览器持久化、完整 Component / Environment Nexus View 或构建来源配置入口；staging 记录仍从成功 CI Run 页面进入。

## Repository 映射与关联

`RepositoryConfigurationPanel.tsx` 在工作区目录提供按名称打开代码库、owner 创建映射，以及在 Component 详情选择仓库并确认关联或解除。目录中的名称和组件上的仓库链接均进入 `/workspaces/{workspace_id}/repositories/{repository_id}`。创建映射成功也进入此页。在“使用此仓库的组件”中可打开组件详情，在“来源构建”中可查看有 checkout 记录的 CI Run。`repository-configuration-api.ts` 严格校验安全 DTO、同源 HTTPS 外链及关系 ID；外链仅在用户点击时打开，使用 `noopener noreferrer` 和 `no-referrer`。

“来源构建”暂时读取失败时可重试当前页，后续页也可主动返回首页。重试按当前权限读取构建及其完整 checkout revision。代码库失去读权后，页面清除详情、构建链接与旧 revision。 [来源构建重试验收](../docs/status/reviews/2026-12-09-repository-build-page-retry.md)

“使用此仓库的组件”也可重试失败页或返回首页，来源构建列表保持自己的当前位置。重新读取后，未发送的解除只能确认当前仍可解除的同一条关联。已发送但结果未知的解除保留原关联 ID 和操作 ID，列表恢复后可显式重试。 [关联组件与解除重试验收](../docs/status/reviews/2026-12-09-repository-components-page-retry.md)

组件详情的“关联代码库”可重试当前页或返回首页，构建与事项保持各自位置。列表重新读回后，owner 可显式重试结果未知的原关联或解除请求。新的解除确认要求当前页仍有同一条可解除关联。组件失去读权后清除详情、关联代码库、构建与事项。 [组件关联代码库验收](../docs/status/reviews/2026-12-09-component-repositories-page-retry.md)

写结果未知时保留原 payload 与 operation，冻结输入供精确重试；焦点刷新不会丢弃待确认关联或把旧解除请求改指新关系。成功后重新读取权威状态。Workspace / 对象切换和失权清理相应状态，迟到响应被丢弃。成员仅共享读取元数据，不获得配置或外部仓库访问权。合同见 [ADR-0033](../docs/adr/0033-repository-mapping-and-component-relations.md)，验证见[实施记录](../docs/status/reviews/2026-10-06-repository-mapping.md)。

## Ticket 与组件关联

`collaboration/TicketComponents.tsx` 在 Ticket 页提供涉及组件、分页候选与人工确认的关联 / 精确解除；`ticket-component-api.ts` 严格校验关系、能力、摘要与原请求结果。关系事件以独立 `relationState` 展示，不借用 Ticket 状态。成功刷新原 Relations 和 Timeline，网络结果未知时保留同一 payload / operation 供显式重试。

工单详情的“涉及组件”可重试失败页或返回首页，关联构建和 Activity 保持各自位置。列表重新确认当前 Project 写权后，可显式重试结果未知的关联或解除。新解除只接受当前页仍可解除的同一关系。 [工单组件验收](../docs/status/reviews/2026-12-09-ticket-components-page-retry.md)

组件地址为 `/workspaces/{workspace_id}/components/{component_id}`，由 `workspace/ComponentPage.tsx` 复用现有配置详情、Repository 关系和反向 Ticket 分页；首页及 Ticket 关系使用稳定链接，反向 Ticket 只显示当前可读项。新关联禁选 retired Component；失去 Project 写权限后关闭表单但保留可读上下文，失去端点读取权则清空。待解除关系独立保留旧 link ID，并在焦点恢复时复核当前 Ticket 能力，不把旧请求改指新一代关系。合同见 [ADR-0034](../docs/adr/0034-ticket-component-relations.md)，自动化与浏览器验收范围见[实施记录](../docs/status/reviews/2026-10-06-ticket-component.md)。

组件详情的“涉及此组件的事项”可按原游标重试失败页，也可返回首页。构建和代码库保持各自位置。新的解除确认要求当前页仍有同一条可解除关联。结果未知的解除保留原关联 ID 和操作 ID。如果该事项已从列表消失，须先核对事项所属 Project 的当前写权才能显式重试。 [组件事项验收](../docs/status/reviews/2026-12-09-component-tickets-page-retry.md)

## CI Run checkout 来源

ADR-0037 A 在正式 CI Run 页面展示未采集、来源不可用、observed 的完整 SHA-1 checkout revision 或无内容受限占位；支持复制完整 OID，点击 Repository 进入 `/workspaces/:workspace/repositories/:repository`，再从权限过滤的来源构建列表返回 CI Run。详情和列表刷新清除旧结果，错误或撤权不保留来源证据。Current、Relations 与 Timeline 使用同一个封闭来源合同，不输出内部 source / binding / receipt。该页面不证明完整构建输入或 Ticket 已交付；真实 Jenkins SCM 采集仍待 B。

## Ticket 最小负责人

详情页支持设置、改派、清空和“由我负责”，并在 Project 工单列表显示同一最小身份摘要。选择提示、确认与待重试操作保留成员稳定 ID，跨页同名成员不会只凭姓名确认。候选分页只向当前有分配能力者开放；终态须先重新打开。未知结果保留原操作，刷新后仍须精确重试，409 清理确认并重读；页面失权后清理候选与待确认操作。成员失权保留责任记录，历史导入身份提示重新分配。字段与版本合同见 [ADR-0046](../docs/adr/0046-ticket-assignee.md)，实际覆盖见[实施记录](../docs/status/reviews/2026-10-28-ticket-assignee.md)。

「加载更多候选成员」失败后，可用「重试加载候选成员」重读原页。成功读到同一成员资格代次的候选时追加条目，保留选择并清除错误提示。资格变化时重读首页并重新选择，失去分配权限时关闭选择器并保留可读负责人。[候选续页恢复验收](../docs/status/reviews/2026-12-10-ticket-assignee-candidate-retry.md)

## Ticket 优先级与项目筛选

详情沿用当前动作生命周期，展示五级优先级并二次确认；409 重读，结果未知仅重试原 payload，终态显示只读值。Project 工单列表展示同一优先级文本，筛选与 cursor 栈只存页面内存；查询由服务端先筛选再分页，绝不对单页做客户端筛选。当前权限、取消请求、迟到响应和恢复清理沿用统一边界。正式合同见 [ADR-0047](../docs/adr/0047-ticket-priority-and-filtering.md)，浏览器与自动化范围见[实施记录](../docs/status/reviews/2026-10-28-ticket-priority.md)。

## Ticket 最小截止日期

在详情选择日期或清除已有日期，确认后更新。结果不确定时可以重试同一操作，成功后重读当前值。日期直接按年月日显示。项目列表、状态看板及「我的工单」展示日期或“未设置”，已完成或取消的工单保留终态日期。 [ADR-0053](../docs/adr/0053-ticket-due-date.md)

## 消息转工单与执行讨论

从 Project 可见消息的「此消息的工单」入口填写标题并确认。工单详情可以直接打开原消息。在工单的「执行讨论」中选择「关联已有讨论」，可从本项目的可读频道选择讨论。页面核对讨论的当前关联能力后才显示确认按钮。归档频道保留已有关系的阅读与解除。Thread 页面仍可回复或选择项目工单，关联在两端按当前权限展示。[ADR-0054](../docs/adr/0054-message-to-ticket-and-execution-discussion.md) · [工单侧验证](../docs/status/reviews/2026-11-23-ticket-discussion-picker.md)

在执行讨论选择器中，频道和讨论可按各自原游标重试，后续页也可返回本层首页。频道失权时退回当前可读的频道目录。选择讨论后核对关联能力，确认后才提交。 [频道与讨论选择器验收](../docs/status/reviews/2026-12-09-project-thread-picker-page-retry.md)

在频道消息或讨论回复下打开「此消息的工单」。读取失败时可选「重试本页工单」按原游标重读，续页还可选「返回工单首页」从头读取。临时失败保留未提交的标题、类型和标签，恢复后按当前能力显示表单。来源失权时清除列表、草稿、确认与建单结果链接，重新核对频道或讨论。工单详情按当前可读范围说明创建来源，受限时只显示通用提示。[原页重试验收](../docs/status/reviews/2026-12-06-message-ticket-retry.md) · [返回首页与来源回查](../docs/status/reviews/2026-12-14-message-recovery-and-handoff.md#消息工单恢复)

在讨论中打开“关联项目工单”，输入部分标题后按 Enter 或点击“查找工单”。可在结果中翻页，清空标题后再次查找可查看全部候选。修改标题或翻页会清除旧选择。选中目标后点击“确认关联工单”，服务端按此时的权限写入关系。[讨论内查找工单验收](../docs/status/reviews/2026-12-06-thread-ticket-title-search.md)

工单候选读取失败时可在当前标题查询中重试原页或返回查询首页。恢复前重读讨论的关联能力，恢复后重新选择并确认。讨论或项目失权时关闭选择器。[工单候选分页恢复验收](../docs/status/reviews/2026-12-10-thread-ticket-picker-page-retry.md)

查看已有的“关联工单”或“执行讨论”时，可点击“上一页关联”逐页返回，也可直接返回关联首页。翻页会关闭选择器和待确认操作。暂时读取失败时，点击面板内的重试按钮可重新读取同一页，各项链接与操作权限随读取结果更新。[双向关联分页验收](../docs/status/reviews/2026-12-06-execution-relation-pages.md)

### 工单分类与项目内查找

消息和 Decision 建单可选择类型与项目标签。工单详情提供分类编辑与历史，项目工单列表和看板共用类型、标签、标题和既有筛选。「我的工单」展示当前分类。Project admin 管理标签目录；归档标签继续显示在已有工单上，也可用来筛选。 [ADR-0055](../docs/adr/0055-ticket-classification-and-project-search.md)

标签选择器读取失败后可重试本页，续页也可直接返回标签首页，两项操作均保留已选标签。建单与编辑的新标签候选只包含活跃项，筛选同时提供归档项。项目失权时清除候选及所在页面的不可读内容。[标签选择器恢复验收](../docs/status/reviews/2026-12-10-ticket-label-picker-page-retry.md)

项目标签管理目录的失败页可重试原页或返回目录首页。目录读取中断时，结果未知的创建、改名或归档仍可用原请求重试。管理权限失效时关闭写入入口和待核验操作，并保留可读标签。[标签管理目录恢复验收](../docs/status/reviews/2026-12-10-ticket-label-directory-page-retry.md)

### 工单与构建的可追溯关联

工单详情从 Component 选择具体 Jenkins 终态构建，支持明确关联、解除及分页查看历史。在“关联构建”里翻页会取消待确认的选择。要解除关联，须在当前页选中构建并点击“确认解除构建”。若已提交而未收到回执，重试按钮显示原动作和完整 CI Run ID。翻页后仍可核对目标，再显式重试。读取工单或其构建关联历史时若失去工单读权，页面会清除工单详情及历史，关闭重试入口。[ADR-0056](../docs/adr/0056-ticket-ci-run-traceability.md) · [构建解除确认验收](../docs/status/reviews/2026-12-06-ticket-build-unlink-page-change.md) · [构建重试目标验收](../docs/status/reviews/2026-12-06-ticket-build-retry-target.md)

“关联构建”主列表可按原游标重试失败页，后续页也可返回首页。涉及组件和 Activity 保持各自位置。读取失败期间收起写入口。列表读回且当前 Project 仍有写权时，可按原关联 ID 和操作 ID 显式重试已发送的解除。 [工单关联构建验收](../docs/status/reviews/2026-12-09-ticket-builds-page-retry.md)

打开“选择构建”后，候选组件目录可重试失败页或从后续页返回首页。目录恢复后，仍须依次选择组件、选择具体 CI Run，再确认关联。工作区资格失效时，目录读取会触发工单详情和选择器的清理。 [构建选择器组件目录验收](../docs/status/reviews/2026-12-09-ticket-build-picker-component-page-retry.md)

从“确认关联构建”返回时，重新读取已选组件的候选构建原页和工单当前关联页。候选读取失败可重试同一页。仅失去 Project 写权时关闭选择器和确认，同时保留可读关联。原组件不可读时可从重新读取的目录选其他组件。准备改选后仍需确认具体构建。 [构建确认返回验收](../docs/status/reviews/2026-12-09-ticket-build-confirmation-return.md)

在 CI Run 的“关联工单”中，标题打开工单详情，旁边的“项目 … 的工单”显示所属项目 ID，打开该项目的工单列表。不同项目的同名工单可按此标识区分。CI Run 页也提供已有 staging 部署记录的链接。[跨项目导航验收](../docs/status/reviews/2026-12-06-ci-run-ticket-project-navigation.md)

工单的“构建关联历史”可重试当前失败页或返回首页。关联构建、涉及组件和 Activity 保持各自位置。历史在每条动作下方显示完整关联 ID，可跨页核对同一关系的建立和解除，并用新关联 ID 区分重新关联。仅失去 Project 写权时仍可查阅历史，失去工单读权时清除详情与列表。 [关联历史原页重试验收](../docs/status/reviews/2026-12-09-ticket-build-history-page-retry.md) · [关联历史跨页核对验收](../docs/status/reviews/2026-12-06-ticket-build-link-history.md)

构建详情中的“关联工单”和“已记录的 staging 部署”各自保存阅读位置。暂时读取失败时，可重试该列表当前页，也可从后续页返回本层首页。重试会按当前权限筛选工单。这两个列表读到来源构建不可访问时，页面清除构建详情、两个列表和部署登记入口。[构建反向追溯验收](../docs/status/reviews/2026-12-06-ci-run-trace-page-retry.md)

在工作区首页展开“组件、环境与代码库”，选择 Environment 并点击 staging 环境名，进入 `/workspaces/{workspace_id}/environments/{environment_id}`。这里可以按完成时间翻页、打开部署或来源构建。在 Deployment 详情点击环境名可回到同一地址；直接访问、刷新和在新标签页中打开均按当前读权读取首页。[ADR-0064](../docs/adr/0064-staging-environment-deployment-history.md)

### 从原讨论追踪交付

Thread 的“执行与交付”列出当前可读的工单及其来源。展开工单查阅构建，再展开构建查看已有 staging 记录，各层可独立翻页，链接打开原对象。某层读取失败时，可重试该层当前页，在后续页也可选“返回本层首页”。点击“重新读取执行与交付”从工单首页重新核对整条路径。若关联在重试前已解除，页面清除失效的子列表并重读父层。[ADR-0057](../docs/adr/0057-thread-delivery-trace.md) · [分层原页重试验收](../docs/status/reviews/2026-12-06-thread-delivery-page-retry.md)

### 协作 Nexus View 关系分页

Thread、Decision 和 Ticket 的「来源与后续结果」保留原始来源及直接替代关系。派生 Decision、实施 Ticket 或工单关联的文档和组件各从当前页读取。关联后续页读取失败时可重试原页或直接返回首页，游标失效时自动从第一页核对。普通读取失败保留详情和可用操作，当前对象失权时清除详情和关联。[ADR-0058](../docs/adr/0058-nexus-view-relation-pagination.md) · [分页恢复与来源回查](../docs/status/reviews/2026-12-10-nexus-relation-page-retry.md)

### 工单 Activity 历史分页

Ticket 详情的 Activity 区默认显示最新 25 条可读事件。「查看更早的历史」和「较新一页」用于逐页往返。较早页可直接「返回最新历史」，读取失败时也提供这个入口和原页重试。每次都按当前读权重新请求目标页。游标失效时从首页重读一次，切换工单或失权会清除旧结果。[ADR-0059](../docs/adr/0059-ticket-activity-pagination.md) · [失败页恢复验收](../docs/status/reviews/2026-12-10-ticket-activity-page-retry.md)
