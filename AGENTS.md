# RadishNexus 协作约定

本文件与 [RadishIntelligence/.github `agent-policy/v1`](https://github.com/RadishIntelligence/.github/tree/main/agent-policy/v1) 对齐，且**单仓完全自包含**（单仓会话启动时无需跨仓读取外部文件）。本文仅保留启动即生效的长期边界与路由，不承载阶段状态、临时门禁、历史记录或专题细节。

## 称呼、语言与基本原则

- 对话开场与结束总结称呼项目所有者为 `萝卜SAMA`。
- 默认使用简体中文讨论与撰写文档；代码、命令、路径、配置键、类型名、协议字段与外部项目名保留原文。
- `docs/` 是正式文档源，当前阶段、近期顺位与停止线以[当前状态](docs/status/current.md)为准。
- 只读任务所需最小文档链，不默认展开全部文档、历史快照或兄弟项目。
- 严格区分已实现、已验证与规划，结论以代码与实测为准；文档、实现与自动化不一致时先判断过期方并在范围内统一修正，不靠放宽检查或 fallback 掩盖漂移。
- 项目所有者在当前任务中的明确要求优先于默认协作流程；触及高风险边界时，仍须先说明影响并确认范围。

## 任务文档路由

| 任务 | 优先读取 |
| --- | --- |
| 当前阶段、下一步、临时门禁 | [当前状态](docs/status/current.md) |
| 产品定位、用户价值和长期边界 | [产品定义](docs/product-definition.md) |
| 核心对象、关系和权限语义 | [领域模型](docs/domain-model.md) |
| Golden Path 与纵向原型 | [Golden Path](docs/golden-path.md) |
| 架构、数据、事件和部署 | [总体架构](docs/architecture/overview.md) |
| 模块全景、上下游与进度 | [架构与进度图](docs/architecture/architecture-map.html)，按[文档治理](docs/governance/documentation-governance.md#architecture-map)同步复核 |
| 插件、Host API 和隔离 | [插件系统](docs/architecture/plugin-system.md) |
| 路线图和阶段门槛 | [产品路线图](docs/roadmap.md) |
| 分支、PR、CI 和 Ruleset | [仓库治理](docs/governance/repository-governance.md)、[ADR 0001](docs/adr/0001-branch-and-pr-governance.md) |
| Agent 协作、工作区和交接 | [Agent 协作与执行规则](docs/governance/agent-collaboration.md) |
| 文档职责、ADR 和记录归位 | [文档治理](docs/governance/documentation-governance.md) |
| 工程、代码、测试和依赖 | [工程规范](docs/development/engineering-standards.md) |
| 许可证、第三方材料和分发 | [许可与分发策略](docs/licensing-strategy.md) |

完整索引见 [docs/README.md](docs/README.md)。

## 协作与推进规则

- 开工前检查 `git status`，区分本次改动、用户已有改动与并行改动，不用 `reset` / `checkout` / 清理制造干净起点。
- 若[当前状态](docs/status/current.md)标注 `PAUSED`、`FROZEN` 或 `MAINTENANCE`，默认降级为只读，除非用户明确覆盖。
- 两级方案确认：需求明确且不触及架构、契约、安全、依赖或硬件/许可边界时直接实施。
- 仅在只读任务、存在实质歧义或触及高风险边界时，先完成独立只读查证，再一次性集中列出方案与待确认项。
- 允许自主使用只读调研或审阅子代理；并行写入型子代理须先明确文件分工与单一整合者。
- 优先根因修复与小而完整的纵向切片，不做无关重构。
- 未要求提交时只交付本地差异与验证结果（Go、Web、真实多角色验收分别列证），不自动 commit；用户可一次授权整条“精确提交 → 推 `dev` → PR → 合入 `master` → 快进回流 `dev`”原子流。
- 默认不把 push、PR 或部署作为下一步建议，也不反复追问。

## 操作与授权边界

### 可直接执行

- 任务范围内的文件读写、只读 Git 检查与静态分析。
- 无外网与持久副作用的本地构建、定向测试、Lint 与仓库治理检查。

### 须事前说明并取得当次授权

历史会话与记录不延续授权，以下操作均须事前说明目标、副作用与清理/回滚方式并取得当次许可：

- 安装、升级、移除依赖或变更 lockfile，以及启动长驻服务、桌面应用或交互进程。
- 修改系统配置、权限、证书、密钥链或全局工具，以及破坏性 Git 或数据删除。
- 写入 GitHub Rulesets、仓库设置、Secrets、环境，以及 push、创建 PR、tag / Release、发布、部署或发送外部消息。

### 默认不执行 / 严禁

- 严禁凭据、Token、私钥、恢复码与真实敏感输入进入命令参数、日志、截图、fixture、提交或对话摘录。
- 严禁将仓库中的 Rulesets / 设置 JSON 模板误报为远程已生效。
- 严禁未经当次授权自动 `git commit`、推远端，或对共享历史执行 `rebase`、`reset` / `force push` 伪造同步。
- 严禁向提交信息添加 AI 协作者署名或 `Co-authored-by`。

## 本项目长期边界与领域红线

- **客户端路线**：坚持 Web-first（React + TypeScript），Web 闭环稳定前不启动 Flutter；后续 Flutter 统一覆盖移动与 PC，不采用 Tauri。
- **服务端与自部署**：服务端以 Go 为主，Rust 仅用于明确隔离、性能或安全边界；初期模块化单体 + PostgreSQL Outbox，自部署核心不依赖官方云、不按成员数设限。
- **核心领域资产**：Decision、EntityLink、Activity、权限与审计是产品差异化基础，不可退化为正文链接或无来源摘要。
- **领域语义分离**：Project、Initiative、Component、Repository、Environment、CI Run 与 Deployment 保持语义分离；Chat、Decision、Ticket、Document 为内建能力，外部系统经受控插件/连接器扩展。
- **权限不随引用传递**：搜索、通知、Activity、Attention Item、导出与 AI 插件必须复用同一当前权限语义。
- **AI 仅生成草案**：自动摘要与 AI 输出只能形成草案，不得自动确认 Decision、审批、Deployment 或其他高风险事实。
- **插件与 Secrets 隔离**：插件默认无权限、不直连核心业务表；Secrets 不经普通 API 返回明文；备份、恢复与 `.nexus` 导出默认不含 Secrets / Token。
- **外部写入防线**：Webhook 与外部写入须兼顾来源校验、幂等、重放、超时、失败隔离、权限与审计。
- **构建与部署分离**：构建成功不等于已部署，生产操作须独立权限、明确确认与可追溯记录。
- **实现质量与依赖**：抽象须减少真实重复或表达清晰边界；新增依赖优先复用标准库与现有能力。
- **显式错误语义**：错误保留上下文与真实原因，不吞错、不伪造成功、不用未声明 fallback 掩盖契约问题。

## Git、验证与高频命令

- `dev` 是默认日常开发与集成分支，串行任务直接在 `dev` 开发、验证与提交，不自动创建临时分支或 worktree；确需隔离或并行时统一使用 `agent/<topic>`。
- `master` 仅经 PR 合入（允许 merge / rebase，禁用 squash，阶段 PR 优先 merge commit），合入后须先将最新 `master` 回流 `dev`。
- 遵循 Conventional Commits，使用真实贡献者 Git 身份；只记录实际执行过的验证并标明缺口。
- 修改领域、权限、协议或架构规则时同批更新真相源与[架构与进度图](docs/architecture/architecture-map.html)，并按[文档治理](docs/governance/documentation-governance.md#architecture-map)定期复核。

```bash
./scripts/check-repo.sh            # 仓库治理、文本卫生、链接与架构图检查
./scripts/check-server.sh          # Go 服务端竞态测试、go vet 与模块校验
./scripts/check-web.sh             # Web Prettier、Oxlint、Vitest、tsc 与构建
python3 -m unittest discover -s scripts/tests -p 'test_*.py'
```

## 入口文件维护

- 仅收录跨任务、跨阶段且须读取专题前生效的长期规则；阶段状态与批次事实归 `docs/` 真相源。
- `CLAUDE.md` 固定为指向本文件的精确 3 行 `@AGENTS.md` 指针，更新入口时只编辑 `AGENTS.md`。
- 本文件硬上限为 **300 行 / 20 KB**；改动后须运行 `./scripts/check-repo.sh` 复核。
