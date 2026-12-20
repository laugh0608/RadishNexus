# RadishNexus 当前状态

2026-12-20，沿双角色交接顺位补齐指派回执丢失后的交错重试回归。PostgreSQL 真实命令覆盖另一成员改派或清空负责人，确认原回执只返回首次事实，当前负责人、版本、Activity、Outbox 和「我的工单」均不漂移。Web hook 另覆盖当前页面保留另一成员改派后的负责人。此前目标测试的 403 已定位为宿主机与 PostgreSQL 时钟边界造成的 Session fixture 误判，并修正为读取 PostgreSQL `clock_timestamp()` 创建测试 Session。随后将其余 6 处 PostgreSQL HTTP 集成夹具统一到同一数据库时钟，防止成员生命周期场景再次出现同类抖动。继续沿越权展示优先级修复 Repository 详情在 401 重验证时残留旧字段的问题，已在会话失效回调前清除名称和外部地址。随后横向收口成员管理、管理权交接和项目配置详情在 401 失败时的旧状态残留，回调前清除成员、候选、操作结果和配置对象。按同一原则继续修复负责人操作和 staging 登记在 401 写入失败时残留候选、当前负责人、目标环境和冻结请求的问题。随后完成共享分页、项目发现、我的工单、交付对象详情、环境授权、配置写操作、成员操作回执和账户入口的 401 失效清理，回调前清除受保护页面、候选成员、账户资料、邀请码、邀请令牌和不应跨会话保留的重试状态。最后补齐 Channel 在已显示历史后由翻页、发送或讨论请求触发 401 的清理，并将 Collaboration 页面及其执行子组件的失效回调统一到同一清理边界，回调前清除历史、对象、草稿、讨论和重试状态。随后审计 CI Run 追踪子面板，补齐其 401 回调前清除构建详情、关联列表和 staging 表单的边界。再以两个独立 Chrome 进程和两个合成账号完成正式 HTTPS 复核，证明一方 Session 失效时旧消息、草稿、Thread 对象和提案草稿均被清除，另一方会话保持独立，并确认两个账号都能读取 CI Run 详情。[Session 失效状态清理](reviews/2026-12-20-session-expiry-cleanup.md)。`e49d796`、`c1add1b`、`53607b7`、`f0a8aa2`、`b77770e`、`f4b5ac0`、`a83b956`、`ba6b784`、`64002be`、`9b4d76d`、`53413bd`、`a920ba2`、`4ee0260`、`d0a65a6` 与 `f7db09b` 均已本地提交，真人持续使用仍未验收。

2026-12-14，消息工单分页恢复已收尾。两名合成成员通过正式 Web 从讨论、决策和指派走到修订设计文档、结单，再从项目文档回查原讨论。决策被替代后，原执行依据和复核版本保留。文档保存、恢复和决策复核的原请求均已分场景验证重试与撤权。[当日提交与验收](reviews/2026-12-14-daily-closeout.md#提交回顾) · [验证范围与待观察项](reviews/2026-12-14-daily-closeout.md#验证范围与待观察项)

2026-12-10，工作台的项目与频道列表、频道讨论、项目决策和工单、状态看板及「我的工单」都可重试失败页，后续页也可返回各自的首页。合成账号验证了恢复后按当前权限打开对象、从工单回查来源决策和原讨论，以及失权后清除不可访问内容。[当日提交与技术验收](reviews/2026-12-10-daily-closeout.md#提交回顾)

同日，协作关系、工单 Activity、替代与负责人候选、标签选择与管理、讨论内工单查找，以及文档列表与版本历史均补齐各自的恢复入口。频道、协作和文档详情按路由加载，生产构建的主 JS 降至 476.69 kB，低于 Vite 默认告警阈值。[分页与分包验收](reviews/2026-12-10-daily-closeout.md#验证范围)

2026-12-09，组件、代码库、工单及 staging 环境详情的相关列表可各自重试失败页。工单可从关联构建确认返回原候选页，按当前权限改选并重新确认。执行讨论与决策复核共用的选择器分开恢复频道和讨论页，频道失权后返回可读频道目录。

登记外部 staging 结果时，来源构建失权会清除详情和表单。首次提交被拒后按当前权限重读目标，来源仍可读时保留结果和时间供重新确认。若保存结果未知，可显式重试原请求并取回同一笔已登记的 Deployment。 [当日提交与验收](reviews/2026-12-09-daily-closeout.md)

2026-12-06，成员可从讨论按标题找到项目工单，沿工单活动回查决策复核，也可从讨论逐层追到构建和已有 staging 部署。关联读回失败可在对应列表重试，构建关联回执丢失后可核对原动作与目标再重试。登记外部部署结果时，成员可逐页返回并按当前授权重选环境。[12 月 6 日提交与逐项验收](reviews/2026-12-06-daily-closeout.md)

2026-11-29，成员可从 staging 环境查已有部署，从组件和代码库查来源构建，也可从工单、决策和文档的活动回到可读来源或对应版本。文档写入口按当前权限展示。[当日回顾](reviews/2026-11-29-daily-closeout.md)

2026-11-23 的九笔功能提交已完成。成员可以分页查阅工单 Activity，在频道、讨论与原消息之间导航，按状态查找项目决策和替代候选，并从项目频道选择讨论作为复核证据或工单执行讨论。合成账号已从原讨论追溯到工单、构建和已有 staging 部署。[当日提交与技术验证](reviews/2026-11-23-daily-closeout.md)

2026-11-15 完成工单截止日期、消息转工单与执行讨论、工单分类与项目内查找的开发和技术验证。工单与构建的可追溯关联已按 ADR-0056 接入。同日完成固定候选的本机 Web 协作技术验收及试用观察准备检查。[11 月 15 日提交回顾](reviews/2026-11-15-daily-closeout.md)

整体目标与阶段范围见[路线图](../roadmap.md)，能力归属与任务 / 验收来源见[专题地图](../topics.md)。完整历史流水保留于[原状态快照](history/planning-structure-2026-11-01.md)，不恢复旧运行授权。

2026-11-14 已停用 Pencil。现有工作台稿与 PNG 随评审留档，后续代表设计见[视觉方向](../design/visual-direction.md)。

## 已确认待实施的客户端方向

2026-10-12 已确认[客户端连接规划](../architecture/client-server-connection-plan.md)与 [ADR-0036](../adr/0036-official-client-instance-connection.md)：同一官方安装包运行时选择官方端点或用户自部署后端，无需重新编译。本轮仅更新文档；官方端点与 Flutter 选择能力尚未交付，当前 Web Golden Path / M1 和已有停止线继续有效。

## 当前阶段

M0.5 Golden Path / M1 Web 平台基础纵向原型。正式 Go、PostgreSQL 和 React Web 已建立若干真实业务切片；完整 Golden Path、普通成员独立操作及真实团队持续使用尚未整体验收。Decision 最小拒绝已按 [ADR-0048](../adr/0048-decision-lifecycle-and-rejection.md)实施并通过定向数据库、迁移 / 备份和正式 Web 验收；[ADR-0049 最小替代](../adr/0049-decision-supersession.md)已确认并实施，同 Project 单链、双方版本、原操作重试、双对象 Activity 与 v5 历史已有分层证据。人工复核已接通 Go、PostgreSQL 与 Web，并通过正式 HTTPS Chrome 验收。 [ADR-0050](../adr/0050-decision-manual-review.md)

当前以 **Web 功能开发** 为主。固定候选 `1036b21` 已在本机 OrbStack 合成环境通过有限 Web 协作技术验收，涵盖正式 Chrome 协作、恢复及单 Project 取回。合成账号预演和 T04 技术证据复核作为后续迭代的技术基线。开发批次由 Agent 自行验证。书面授权专业复核挂起，授权未签发，试用保持关闭。完整 Golden Path、M1、M4 和生产准备分别沿原门槛判断。 [候选实测和预演](reviews/2026-11-10-web-candidate-1036b21.md#2026-11-15-合成账号预演) · [路线图](../roadmap.md#推进原则)

## 完成线与成熟度

| 能力主线 | 当前基线与未关闭范围 | 正式来源 |
| --- | --- | --- |
| 身份与管理 | 本地账户、邀请、初始化、恢复、owner / 成员管理交接已有技术证据；真实 OIDC / Radish 联调与团队持续使用仍未验收 | [身份专题](../topics.md#identity) |
| 沟通与决策 | 可从频道发现讨论、回查原消息，在项目内按状态查找决策。支持提案、接受、拒绝、单链替代和人工复核。替代保留原执行依据，复核按当前证据权限逐条显示。回执丢失后可在原页面手动核验原复核 | [沟通与决策专题](../topics.md#communication-decisions) |
| 工单与上下文 | 支持从决策或消息建单，按读权展示创建来源。项目列表、看板、「我的工单」及消息关联工单可恢复失败页。负责人、状态、优先级、截止日期和分类已接入。工单可关联讨论与 CI Run，从原讨论可逐层追溯已有构建和 staging 部署 | [工单与上下文专题](../topics.md#tickets-context) |
| 文档协作 | 列表和历史支持分页恢复，历史与活动可打开版本对比。保存冲突保留草稿，恢复冲突保留所选来源。写入已确认但正文未读回时，标明上次读取版本，暂停编辑和恢复。原生中文 IME 与持续使用仍待验收 | [文档专题](../topics.md#documents) |
| 交付集成 | 终态接收、持久发送、checkout 接收和显式 staging 记录已有技术证据。可从组件或代码库打开构建，从 staging 环境按页查部署及来源构建。ADR-0035 B / 0037 B 真实采集与整链验收暂缓 | [交付专题](../topics.md#delivery-integration) |
| 运行与产品交付 | Web、自部署、升级恢复、单 Project 上下文包及补验已有指定环境证据；U27、生产容量、更广迁移、有效试用授权与独立持续使用未闭合 | [运行交付专题](../topics.md#product-delivery) |

内部契约、正式入口 / 浏览器、普通用户独立操作与持续使用分别判断。原逐切片矩阵保留于[历史快照](history/planning-structure-2026-11-01.md#完成线与成熟度)，原验收记录仍限定其版本、环境及范围。

## 已确认缺口

9 月 5 日的原始发现保留在[审阅记录](reviews/2026-09-05-project-review.md)。9 月 10 日已按 [ADR-0022](../adr/0022-transactional-activity-and-incoming-relations.md) 接通正常 Activity 更新及 Thread ← Decision、Decision ← Ticket 的反向发现；正式命令后的 HTTP 读取、撤权、失败回滚和重建并发已通过真实 PostgreSQL 测试，不在正常更新验收中手工重建。本轮 Chrome 浏览器已验证提案、接受、创建 Ticket、刷新后双向跳转与撤权清空，证据见[本轮记录](reviews/2026-09-10-activity-relations.md)。

当前剩余缺口：

1. **升级运维**：只读 schema readiness 已按 [ADR-0024](../adr/0024-read-only-schema-readiness.md) 完成；单机停机升级失败恢复已按 [ADR-0043](../adr/0043-single-host-upgrade-failure-recovery.md) 实施手册与隔离演练，故障与浏览器证据见[记录](reviews/2026-10-24-upgrade-failure-recovery.md)；独立操作者复验已按所有者要求暂缓，跨 schema 兼容窗口与生产编排仍待建立。
2. **使用入口**：首页已可直接浏览可读 Project / Channel；Team / Project / Channel 创建与首批成员配置已接通；部署后首次访问创建管理员已接通；Workspace owner 主动交接已接通，Project admin / 私密对象管理权交接与成员生命周期已接通；其他对象列表仍缺。Document 的原生 IME 复核和真实外部交付链仍独立推进。
3. **关系与时间线范围**：Thread、Decision 和 Ticket 已接入关系分页与 schema 030 入向索引。Ticket Activity 已按 ADR-0059 分页。其他 Nexus View 的时间线仍沿各自读取合同。Repository / Component 配置、Ticket / Component 和 Ticket / CI Run 已有专用双向分页。Timeline 默认沿事件主要对象投影，替代命令显式投影双方 Decision。Thread 的“执行与交付”支持从三类来源找到工单，再逐级读取关联构建与已有 staging 部署。 [ADR-0057 技术验收](reviews/2026-11-15-thread-delivery-trace.md)
4. **证据边界**：自动化、真实数据库与本轮浏览器验收证明讨论到执行的局部闭环；Document 的剩余人工复核、真实交付链、完整 Golden Path 和真实团队持续使用仍分别验收。

## 近期执行顺序

2026-11-23，所有者确认继续按整体路线图推进 Web 功能。各批次按功能风险使用自动化脚本、合成账号及浏览器操作验证。11 月 10 日的原顺位和证据边界见[收口记录](reviews/2026-11-10-planning-closeout.md)。

### 接下来的事项

**继续沿正式 Web 入口推进协作。** 分页恢复专项已结束。优先处理越权展示、草稿丢失、重复写入或阻断主流程的实际故障。其余列表体验修正随对应页面改动一起处理。[消息工单恢复](reviews/2026-12-14-message-recovery-and-handoff.md#消息工单恢复)

**沿用「我的工单」承接指派。** 合成成员主动进入个人列表时能找到待办、回查来源并结单。改派、降权和撤权后按当前权限重读，未发现需要新增指派提醒才能完成的步骤。暂不扩展提醒种类。若出现漏接、重复或过期待办，先定位到具体交接步骤，再按[指派行动项](../topics.md#assignment-attention)评审。[双角色工单交接](reviews/2026-12-14-message-recovery-and-handoff.md#双角色工单交接)

**指派回执交错验证已完成。** PostgreSQL、Web 自动化和两个隔离浏览器上下文的正式入口证据已覆盖另一成员改派或清空负责人、原操作精确重试、当前负责人重读和副作用计数。真人持续使用和独立操作者观察仍按原停止线单独判断。

**下一步继续沿正式 Web 入口处理实际阻断。** 优先级仍是越权展示、草稿丢失、重复写入或阻断主流程的真实问题。本批已用两个独立 Chrome 进程完成 Session 失效自动化复核。若没有新的故障证据，不横向扩展提醒、通用 Timeline、完整聊天或生产容量；真人持续使用仍保持独立停止线，不改变当前阶段退出线。

<a id="resume-conditions"></a>

### 暂缓项与恢复条件

真人观察和真人实测暂缓。等项目真正开发完成、产品能力可以对标既有参考项目后，再由所有者决定是否开展。下表维护恢复条件。条件就绪后仍由所有者确认对应执行范围；没有新增证据前，原“暂缓 / 未验收”状态不变。协调角色是待落实的职责，不表示已有具体人员承诺。

| 项目与当前状态 | 恢复条件及协调角色 | 影响与验收来源 |
| --- | --- | --- |
| 独立成员观察、R08：暂缓 | 所有者决定开展后，由所有者落实参与者、任务和观察窗口。维护者完成适用准入准备，成员从正常入口独立操作 | 独立使用和产品价值保持未验证。 [ADR-0050 R08](../adr/0050-decision-manual-review.md#验收矩阵) · [使用观察](../golden-path.md#从演示到持续使用) |
| 书面授权专业复核：挂起 | 所有者确认恢复后落实复核人，并提供实际主体、候选、用途、期限和取回范围 | T02 待确认，书面授权未签发，试用保持关闭。 [评估授权待决矩阵](../evaluation-authorization-decisions.md#待决矩阵) |
| U27 独立运维走查：暂缓 | 所有者决定开展后，由部署负责人落实另一操作者、目标环境、匹配工件、数据取舍及恢复演练范围，再确认执行授权 | 独立运维能力保持未验收。试用准入沿 T06 / T07 与 ADR-0043 判断。 [原矩阵](../adr/0043-single-host-upgrade-failure-recovery.md) |
| 原生中文 IME 真人实测：暂缓 | 所有者决定开展后，由维护者与所有者落实实际输入法、浏览器、操作者和正式 Document 场景，确认人工复核安排 | 所选场景包含中文输入时，须实际验证组合、候选确认、Enter 与保存读回。中文文档体验保持未验收。 [原缺口](reviews/2026-09-26-markdown-document.md) |
| ADR-0035 B / 0037 B 与真实交付整链：暂缓 | 部署负责人落实受支持的原生 Linux 持久目录、真实 Jenkins / SCM、凭据受控提供、重启 / 挂载及双边清理范围，所有者确认联调授权 | 不阻塞有限 Web 协作技术批次，继续阻塞完整交付链结论；按下节依赖恢复。Ticket 与 CI Run 的人工关联已由 ADR-0056 接通，交付验证以实际外部记录为准 |

已完成的负责人、优先级及上下文迁移补验沿[原记录](reviews/2026-10-28-daily-closeout.md)转入有界观察；遇到实际 BFCache、原生控件、慢查询或新候选差异时定向复验，不把合成查询计划写成生产容量。单宿主身份拆分沿[ADR-0051](../adr/0051-single-host-database-roles.md)及[隔离证据](reviews/2026-11-08-single-host-database-roles.md)复用，M1 文件、通知、审计运营、Attention Item 与更广生产运维仍按路线图独立推进。

真实团队持续使用、生产容量、完整聊天、CRDT、Flutter、通用插件平台及更广迁移 profile 保持原阶段门槛。未就绪事项只在本节登记条件，后续复核由实际候选、人员或环境变化触发，不创建自动任务。

### 交付链保留完成线与恢复顺序

Ticket 与 Component 人工关联已按 ADR-0034 实现，浏览器后退、显式刷新读 / 写权撤回及最终布局已补验。[ADR-0035 A](../adr/0035-durable-jenkins-terminal-delivery.md) 已获确认并实现：单 source / 单 worker 持久发送、不可变输入、重启预算、分类失败、精确恢复、只读状态与确认记录。没有业务 migration、公共 v1 协议或依赖变化；这不代表 controller 持续采集或漏采恢复完成。

以下为交付链恢复时的依赖与未完成项，不改变本页当前执行顺位：

1. **来源接收与发现**：[ADR-0037](../adr/0037-ci-run-repository-checkout-provenance.md)已于 2026-10-13 确认，A 的 sources / payload v2、不可变 binding、built-from、Activity 6、正式来源展示与双向发现已实施；验收证据见[原实施记录](reviews/2026-10-13-checkout-provenance.md)。Ticket 已能人工关联具体 CI Run，并读取该构建的既有 staging 记录。真实 checkout 采集 B 继续暂缓。 [ADR-0056](../adr/0056-ticket-ci-run-traceability.md)
2. **ADR-0035 B：真实终态采集验收（暂缓）**：独立 controller 与双边清理已具备离线证据，但本机 Docker bind mount 实测为 FUSE，超出支持范围。所有者已明确暂缓真实联调，原生 Linux 环境下的真实重启 / 挂载验收尚未完成，恢复时另行明确资源与授权，见[采集记录](reviews/2026-10-09-jenkins-collector.md)和[清理记录](reviews/2026-10-09-jenkins-cleanup.md)。ADR-0037 B 是已确认来源方案中的后续切片，不与既有终态采集完成线混为一谈。
3. **真实整链验收**：正式新配置对象 → 真实 Jenkins → 浏览器记录已完成的外部 staging → 撤权阻止新记录且历史按当前权限可读。没有实际外部 staging 行为时只验收到 CI Run，不伪造 Deployment。

## Document 实施边界

M0.5 / M1 采用服务端权威 Markdown、显式保存与 revision 冲突控制，不引入 CRDT；已接受合同见 [ADR-0021](../adr/0021-document-editor-and-collaboration-foundation.md) 和 [ADR-0028](../adr/0028-minimal-markdown-document.md)。工单与文档详情按 [ADR-0065](../adr/0065-document-write-capabilities.md) 可选返回文档写能力。正式实现使用固定 `goldmark v1.8.6`，精确包 LICENSE、checksum、依赖图与模块漏洞公告已核验；检查方法及局限见[实施记录](reviews/2026-09-26-markdown-document.md)。

读取、预览、历史和恢复复用同一 parser 与当前权限；Project 可见性、来源、不可变版本和恢复 receipt 已纳入真实数据库与备份测试。实现细节与端点见 [server](../../server/README.md#最小-markdown-document) 和 [Web](../../web/README.md#最小-markdown-document) 说明。当前剩余原生 IME 人工复核已按所有者要求暂缓，不能把中文字符串填充与 jsdom 当作输入法组合事件证据。

阶段 A 的 corpus、浏览器和 macOS 中文 IME 证据保留；Tiptap / ProseMirror 只是后续结构化编辑候选，未进入正式 Web 依赖。Yjs 阶段 B 延后，不阻塞最小 Document。再次启动时须说明它要解决的具体设计问题、结束条件、投入上限和依赖授权；旧预检结果不能代替届时的版本与供应链复核。详见 [ADR-0021](../adr/0021-document-editor-and-collaboration-foundation.md)。

## 停止线

- 不把内部 service、静态 fixture、手工投影重建或一次浏览器验收描述成完整产品闭环。
- 引用、反向关系、旧 membership、客户端角色和订阅状态都不授予权限；新入口继续复用既有当前权限与不可发现性。
- SSE replay 不作权威存储，写 command 继续使用短请求；不引入隐藏 polling fallback、多副本 fan-out、独立消息中间件或新的实时 transport。
- 近期不横向补齐完整聊天 UI、附件、表情、复杂搜索、未读与通知；对象发现只服务最小场景。Document 沿 ADR-0028 和 ADR-0065 的 Markdown 与权限合同推进，正式富文本依赖、CRDT 与实时协同仍未授权。
- 不启动 Flutter、微服务拆分、插件市场、通用多语言 SDK、完整软件目录或完整离线文档。
- CI Run 成功不触发 Deployment；本阶段只记录外部已完成 staging 终态，不执行 production、审批或回滚，不自动确认 AI 草案。
- 文档顺序调整不授权安装依赖、运行长期服务、改系统配置、提交、push、PR、发布、部署或发送外部消息；具体授权仍按根协作约定。

## 开放问题

- 其他对象的关系分页、查询容量与跨对象 Timeline。核心协作对象的入向索引见 ADR-0058，事务内 Activity 更新、重建并发及首批 direction 合同见 ADR-0022；
- 其他协作对象发现与超出 ADR-0041 / 0042 / 0045 的应急入口；Project admin / 私密对象管理交接及成员生命周期已由 ADR-0045 冻结；基础配置和首访 owner 初始化已由 ADR-0026 / ADR-0027 冻结；
- Document 正式页面原生中文 IME 与持续使用证据；正式富文本与 CRDT、受控脱敏和可移植导出仍未完成；
- Jenkins 持续终态采集与业务实例配置、持久来源管理 / 安全审计、真实 checkout 采集与其余具体交付关系；
- PostgreSQL 支持矩阵、schema 兼容窗口、forward repair、其他部署拓扑的数据库权限和容量基线；
- 人工复核的独立使用证据，以及后续 `review_at` 与触发模型；
- 安全 Audit、消息 / 事件 / receipt 的保留和受控脱敏边界；
- `.nexus` 版本化格式、脱敏与导入映射；免费评估路径及授权签发 / 撤销规则；
- 后续插件运行方式、SDK / 插件许可证及搜索边界；OIDC 关联目标已由 ADR-0023 冻结，真实 provider、协议验签、浏览器与 Radish 联调延至未来独立切片，当前关闭 Radish 登录。

## 证据与历史

[2026-12-14 消息工单与双角色交接验收](reviews/2026-12-14-message-recovery-and-handoff.md)记录分页收尾、来源摘要、指派回执丢失和权限变化的验证范围。

[2026-12-20 Session 失效状态清理](reviews/2026-12-20-session-expiry-cleanup.md)记录共享分页、项目发现、我的工单、交付详情和环境授权在 401 失效前清除受保护状态的实现与验证。

[2026-12-10 收尾记录](reviews/2026-12-10-daily-closeout.md)逐笔对应当日 Web 提交、验收证据和文档核对结果。

[有限 Web 候选](reviews/2026-11-10-web-candidate-1036b21.md)记录 `1036b21` 的源码差异、离线检查、工件身份及 11 月 15 日的隔离实测。

[2026-11-10 规划收口](reviews/2026-11-10-planning-closeout.md)记录所有者确认的有限 Web 批次、排期调整与本轮文档检查；不新增运行证据。

[2026-11-08 收尾记录](reviews/2026-11-08-daily-closeout.md)汇总当日提交、实际验证及本次文档核对。

[2026-11-02 收尾记录](reviews/2026-11-02-daily-closeout.md)保留当日三笔设计 / 实现提交、代码与文档核对及接续边界；[2026-11-02 替代实施记录](reviews/2026-11-02-decision-supersession.md)保留四状态、单链、双对象历史、恢复 / 往返与浏览器验收限制；[2026-11-02 替代设计与提交记录](reviews/2026-11-02-decision-supersession-design.md)保留拒绝提交映射、后续提案与源码判断；[2026-11-02 Decision 拒绝实施记录](reviews/2026-11-02-decision-rejection.md)保留本轮交付与分层验收；[2026-11-02 Decision 设计记录](reviews/2026-11-02-decision-lifecycle-design.md)保留本轮源码核对、首片取舍与确认边界；[2026-10-28 收尾记录](reviews/2026-10-28-daily-closeout.md)保留上一功能批次的提交与验证映射；[规划整理记录](reviews/2026-11-01-planning-alignment.md)记录导航整理及检查。此前详细流水和完整证据目录见[原状态快照](history/planning-structure-2026-11-01.md#证据与历史)；[2026-09-03 快照](history/2026-09-03-status.md)继续保留原历史边界。

以下旧标题作为历史跳转保留，不再提供当前排期：

<a id="本轮完成成员生命周期与管理交接"></a>

- [本轮完成：成员生命周期与管理交接](history/planning-structure-2026-11-01.md#本轮完成成员生命周期与管理交接)

<a id="本轮完成首片结构化导出与新实例导入"></a>

- [本轮完成首片：结构化导出与新实例导入](history/planning-structure-2026-11-01.md#本轮完成首片结构化导出与新实例导入)

<a id="本轮实施单机升级失败恢复试用条件仍待确认"></a>

- [本轮实施：单机升级失败恢复；试用条件仍待确认](history/planning-structure-2026-11-01.md#本轮实施单机升级失败恢复试用条件仍待确认)

<a id="本轮完成workspace-owner-主动交接"></a>

- [本轮完成：Workspace owner 主动交接](history/planning-structure-2026-11-01.md#本轮完成workspace-owner-主动交接)

<a id="本轮完成自部署本地账户受控恢复"></a>

- [本轮完成：自部署本地账户受控恢复](history/planning-structure-2026-11-01.md#本轮完成自部署本地账户受控恢复)

<a id="本轮完成project-决策只读发现"></a>

- [本轮完成：Project 决策只读发现](history/planning-structure-2026-11-01.md#本轮完成project-决策只读发现)

<a id="本轮完成project-工单只读发现"></a>

- [本轮完成：Project 工单只读发现](history/planning-structure-2026-11-01.md#本轮完成project-工单只读发现)

<a id="本轮完成ticket-最小状态流转"></a>

- [本轮完成：Ticket 最小状态流转](history/planning-structure-2026-11-01.md#本轮完成ticket-最小状态流转)

<a id="checkout-来源切片-a2026-10-13"></a>

- [Checkout 来源切片 A：2026-10-13](history/planning-structure-2026-11-01.md#checkout-来源切片-a2026-10-13)

<a id="本轮补验与设计2026-10-28"></a>

- [本轮补验与设计：2026-10-28](history/planning-structure-2026-11-01.md#本轮补验与设计2026-10-28)

<a id="本轮完成ticket-最小负责人"></a>

- [本轮完成：Ticket 最小负责人](history/planning-structure-2026-11-01.md#本轮完成ticket-最小负责人)

<a id="本轮完成ticket-最小优先级与筛选"></a>

- [本轮完成：Ticket 最小优先级与筛选](history/planning-structure-2026-11-01.md#本轮完成ticket-最小优先级与筛选)

<a id="本日收尾2026-10-28"></a>

- [本日收尾：2026-10-28](history/planning-structure-2026-11-01.md#本日收尾2026-10-28)

<a id="历史收尾2026-10-24"></a>

- [历史收尾：2026-10-24](history/planning-structure-2026-11-01.md#历史收尾2026-10-24)

<a id="本轮完成ticket-与-component-人工关联"></a>

- [本轮完成：Ticket 与 Component 人工关联](history/planning-structure-2026-11-01.md#本轮完成ticket-与-component-人工关联)

<a id="本轮完成repository-映射与-component-关联"></a>

- [本轮完成：Repository 映射与 Component 关联](history/planning-structure-2026-11-01.md#本轮完成repository-映射与-component-关联)

<a id="本轮完成最小配置与环境授权"></a>

- [本轮完成：最小配置与环境授权](history/planning-structure-2026-11-01.md#本轮完成最小配置与环境授权)

<a id="本轮完成ci-runjenkins-与-staging-记录"></a>

- [本轮完成：CI Run、Jenkins 与 staging 记录](history/planning-structure-2026-11-01.md#本轮完成ci-runjenkins-与-staging-记录)

<a id="本轮完成最小-markdown-document"></a>

- [本轮完成：最小 Markdown Document](history/planning-structure-2026-11-01.md#本轮完成最小-markdown-document)

<a id="本轮完成基础配置与首次访问初始化"></a>

- [本轮完成：基础配置与首次访问初始化](history/planning-structure-2026-11-01.md#本轮完成基础配置与首次访问初始化)
