# Workspace owner 责任 Team 目录

2026-12-20，在故障驱动停止线收口后，按 M1 Web 平台基础和当前状态中的“其他对象列表仍缺”选择下一项范围可控的 Web 纵向切片。当前 `GET /api/v1/workspaces/{workspace_id}/teams` 已有正式分页合同，但 Web 只在创建 Project、Component 或 Environment 的责任团队下拉框中间接读取，Workspace owner 没有独立的 Team 发现入口。

## 目标与边界

- 在 Workspace Home 增加 owner 专用的“责任团队目录”入口。
- 展示当前 Workspace 的 Team 名称和稳定 ID，沿既有 `/teams` cursor 分页。
- 复用既有 `usePage`、刷新、当前页重试、返回本层首页和 Session 失效清理。
- 目录默认折叠，用户明确展开后才读取，避免隐藏请求干扰首页已有错误状态。
- 继续遵守 ADR-0026 的 owner 权限边界。普通成员不会获得 Team 目录访问权，责任 Team ID 也不会扩大任何 Project、Component 或 Environment 权限。

本切片没有新增服务端路由、数据库迁移、公共协议、依赖或 Team membership 语义，也没有实现 Team 管理、Project 反向关系、Initiative 或通知功能。

## 代码与测试

- `web/src/workspace/TeamDirectory.tsx` 提供 owner-only 入口和分页目录。
- `web/src/workspace/WorkspaceHome.tsx` 在当前 Workspace 角色为 `owner` 时挂载入口，切换 Workspace 时使用稳定 key 重新读取。
- `web/src/workspace/TeamDirectory.test.tsx` 覆盖首次发现、cursor 翻页、失败后原页重试和 401 Session 清理。
- `web/src/workspace/WorkspaceHome.test.tsx` 覆盖 owner 首页显示入口并使用正式 Team client。

## 实际验证

- `./scripts/check-web.sh` 通过，56 个测试文件、533 项测试、Prettier、Oxlint、TypeScript、生产构建和 152 个锁定依赖检查通过。
- 聚焦复跑 `TeamDirectory.test.tsx`、`WorkspaceHome.test.tsx` 和 `App.test.tsx` 通过，42 项测试通过。
- `git diff --check` 通过。
- 本轮没有启动长驻 Web 服务或浏览器人工验收。当前结论限于自动化 Web 验证，未扩展为普通成员持续使用或完整 Golden Path 验收。

## 下一步

继续沿当前停止线观察新的越权展示、草稿丢失、重复写入、未知结果或主流程阻断证据。Team 目录之后已完成 Initiative 首片实现，下一步先按 [Initiative 首片实施与验证](2026-12-20-initiative-first-slice.md) 完成正式 HTTPS fixture 的 owner 与 active member 双角色验证，再决定是否进入下一项服务端与 Web 纵向切片。
