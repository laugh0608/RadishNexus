# 2026-11-29 提交回顾与文档收尾

按上海时区的提交时间核对本地 `dev` 历史。收尾文档之前共有 14 笔提交，含 PR #14 的合并。合并后，11 笔功能与修复提交在 `dev` 上完成。

| 提交 | 交付与依据 |
| --- | --- |
| `793bda0` | 增加可离线浏览的单文件架构图，展示模块归属、上下游、阶段与证据。节点随变更同步，每个有维护活动的自然周首次维护时复核，阶段收口再核对。[架构图](../../architecture/architecture-map.html) · [维护约定](../../governance/documentation-governance.md#architecture-map) |
| `b3ba5bf` | 对 Web 构建与测试依赖做锁文件修复。Vite 从 8.2.2 更新到 8.2.4，Vitest 从 4.1.11 更新到 4.1.12，undici 从 8.11.2 更新到 8.12.2。[Web 锁文件](../../../web/package-lock.json) |
| `3f2161b` | PR #14 以 merge commit 将当时的 `dev` 晋级到 `master`，包含 Web 协作与交付追溯、单宿主恢复和架构进度图。此后 `dev` 从该合并点继续开发。[分支与晋级约定](../../governance/repository-governance.md) |
| `b3b70b0` | staging 环境可按完成时间分页查阅已有部署和来源构建。撤销记录权或归档环境后仍可按读权查历史，暂停工作区资格后清空。[PostgreSQL、HTTPS 与 Web 验收](2026-11-29-staging-environment-deployment-history.md) |
| `c02363f` | 工作区列表与部署详情共用独立的 staging 环境地址。成员可从部署返回环境，刷新、前进后退和新标签页均可重新定位。[独立环境页与部署回链](2026-11-29-staging-environment-deployment-history.md#独立环境页与部署回链) |
| `2a8a54c` | 从组件目录进入组件，翻页查看构建，再从 CI Run 返回所属组件。合成普通成员在回环 HTTPS 上验证了 26 次运行及撤权后的旧链接清理。[组件与构建验收](2026-11-29-component-ci-run-navigation.md) |
| `5581b13` | 代码库目录、组件关联和 checkout 来源统一进入代码库详情。代码库的浏览器导航使用模拟 API，Go 与 PostgreSQL 分别复验。同次提交还用真实 HTTPS 与 PostgreSQL 验证了项目内 41 篇文档的三页往返。[代码库导航](2026-11-29-repository-navigation.md) · [项目文档列表](2026-11-29-project-document-pagination.md) |
| `2a3e625` | 文档版本历史可逐页往返。恢复前核对所选与当前版本，另一成员抢先保存后须读回新版本并再次确认。已验证 41 个版本的三页导航。[历史与恢复验收](2026-11-29-document-revision-pagination.md) |
| `7d6dcd1` | 在文档最近活动中选择创建、保存或恢复记录，可查看那次操作产生的版本并与当前正文比对。恢复活动指向新增版本。[活动版本定位验收](2026-11-29-document-activity-revision.md) |
| `47ef340` | 文档保存、草稿预览或恢复收到 403 后清除草稿和旧内容，重读详情。仍有读权的成员可以继续看正文和版本历史。[写操作被拒后的阅读验收](2026-11-29-document-write-refusal.md) |
| `65d2d6f` | 工单内创建或预览设计文档被拒后清除表单并重读工单。仍有读权时可看工单和已有关系，复核期间失去读权则清空详情。[工单文档入口验收](2026-11-29-ticket-document-creation-refusal.md) |
| `19537a9` | 确认文档创建成功或精确重试成功后，工单重读当前关联页，保留页序。已验证跨 25 项页边界、响应丢失与读取中撤权。[当前关联页刷新验收](2026-11-29-ticket-document-relation-refresh.md) |
| `1cdd315` | 按 ADR-0065 扩展工单和文档两个详情 GET。Web 首次读取即可按当前能力展示创建、编辑或恢复入口，兼容省略参数的旧请求。[ADR-0065](../../adr/0065-document-write-capabilities.md) · [角色、归档与旧响应验收](2026-11-29-document-write-capabilities.md) |
| `9613e45` | 可从工单建单活动回到原决策或原消息，从决策提案回到原讨论。已解除的执行讨论只要当前可读，仍可从历史打开。已验证跨页、频道消息与回复定位，以及来源撤权。[活动来源导航验收](2026-11-29-activity-source-navigation.md) |

## 文档核对与交接

- 对照 Go Web Shell 的页面白名单和 React 的路径解析，补齐服务端漏列的代码库、组件和 staging 环境详情。Web 说明指向同一份路径清单。[服务端页面清单](../../../server/README.md#authenticated-web-shell) · [Web 当前边界](../../../web/README.md#当前边界)
- 对照读接口和浏览器入口，核心契约补入 staging 历史每页的可见性和两个 GET 的文档能力字段，Golden Path 补入从工单回查决定依据、从部署回查环境的实际步骤。[核心契约](../../architecture/core-contracts.md) · [Golden Path](../../golden-path.md#演示故事)
- 架构图源码基线核对至 `9613e45`。下一批优先让成员从第三页工单历史直接回第二页，验收同时覆盖来源撤权、游标失效与迟到响应。[架构图](../../architecture/architecture-map.html) · [接下来的事项](../current.md#接下来的事项)

功能验证沿用上表各提交的记录。最后一笔功能提交的 Web 全量复跑通过 50 个文件、380 项测试，另有临时 PostgreSQL、回环 HTTPS 与 Chromium 的来源导航验证。真实 Jenkins / SCM 联调、外部 staging 执行和真人独立使用仍按各自条件验收。[末批验证记录](2026-11-29-activity-source-navigation.md#回归) · [暂缓项与恢复条件](../current.md#resume-conditions)

本次文档收尾通过 `./scripts/check-repo.sh`（818 个文件）、仓库检查器的 9 项单元测试和 `git diff --check`。另逐项核对了上表的提交顺序、本页的 25 个链接及所引章节，以及架构图的源码基线。
