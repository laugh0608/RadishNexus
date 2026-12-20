# 2026-12-20 RadishNexus 日终收口

## 今日范围

今天在 `dev` 完成了本轮功能、测试和文档提交批次，工作分为四组。现有专项记录保留各自的详细证据，本记录汇总提交范围、文档同步和下一步。

### 指派回执与测试夹具时序

- `e49d796` 和 `c1add1b` 覆盖 PostgreSQL 与 Web 的指派回执交错重试。
- `53607b7` 将 PostgreSQL HTTP 集成夹具的 Session 创建时间统一到数据库时钟，消除宿主机与数据库毫秒偏差造成的假性失权。
- 相关证据集中在[指派回执交错重试回归](2026-12-20-assignee-retry-regression.md)。

### Session 失效与主流程阻断收口

- `f0a8aa2`、`b77770e`、`f4b5ac0`、`a83b956`、`64002be`、`53413bd`、`4ee0260` 和 `f7db09b` 清理受保护页面在 401 后的旧对象、草稿、候选和操作结果。
- `d037b61` 收口已知 403 / 409 权限拒绝后的重读和 retry 状态。
- `a1de01f`、`1cf3127` 修复 Thread 取消后的草稿丢失、未知创建结果读回、Document CSRF 误判和 staging CSRF 表单丢失。
- `7e5dd20` 同步协作入口、过期导航、仓库检查和当前状态文档。
- 相关证据集中在[Session 失效状态清理](2026-12-20-session-expiry-cleanup.md)。该记录保留故障驱动批次的提交边界，不作为当日最终提交指针。

### Team 目录纵向切片

- `cdd4468` 在 Workspace Home 增加 Workspace owner 专用的责任 Team 目录。
- 目录沿现有 `/teams` 分页和失败恢复合同运行，没有扩大普通成员权限，也没有新增服务端协议或迁移。
- 相关证据见[Workspace owner 责任 Team 目录](2026-12-20-team-directory.md)。

### Initiative 首片纵向切片

- `845137d` 冻结 ADR-0066 的 Workspace owner 写入、active Workspace member 只读、状态不变量、幂等和恢复边界。
- `8f411fb` 新增 migration、Go service/store、HTTP、Web 列表详情、Activity、Outbox、PostgreSQL backup 和分层回归。
- `7e9cc3b` 将 Web 编辑表单中的状态流转拆为独立 `initiative.status` 命令。
- `5eeb204` 记录本地提交和验证边界。
- 相关证据见[Initiative 首片实施与验证](2026-12-20-initiative-first-slice.md)。

## 文档与架构同步

- `docs/status/current.md` 已把下一步固定为 Initiative 正式 HTTPS fixture 双角色验证，验收 owner 创建、元数据编辑、独立状态流转、active member 列表详情、Session 失效、CSRF、权限撤销、重复命令和 receipt 读回。
- `docs/adr/0066-initiative-minimum-metadata-and-discovery.md` 已标记首片已接受并实施。Workspace-scoped Initiative 在首片明确排除现有 Project-scoped `.nexus` 便携上下文包。
- `docs/architecture/architecture-map.html` 已保留 Initiative 的“部分交付”状态，并补充 Team 目录和 Initiative 实施记录来源。
- `web/README.md` 和 `server/README.md` 已补充 Initiative 正式入口、权限、状态命令、备份范围和 `.nexus` 排除边界。
- 历史专项记录中的原始测试数字和当时提交边界保持不变，避免把后续批次的事实回写到旧验收记录。

## 验证结果

本轮最后一次代码门禁已经通过。

```text
./scripts/check-server.sh
./scripts/check-web.sh
./scripts/check-repo.sh
git diff --check
```

Go 全仓测试、Web 58 个测试文件和 537 个测试、生产构建、依赖检查、仓库治理和文本检查均通过。

Initiative 尚未启动长驻服务，也未在正式 HTTPS fixture 上进行 owner 与 active member 的真实浏览器验证。该项保留为下一步，当前结论不扩展为完整产品闭环。

## 今日收口

今天的故障驱动停止线已保持收敛，路线图中的 Initiative 首片代码和文档边界已落地。下一次工作从正式 HTTPS fixture 双角色验证开始。验证完成前不增加 EntityLink、提醒、通用 Timeline、完整聊天或其他横向功能，也不改变 `.nexus` 便携上下文包的 Project-scoped 边界。
