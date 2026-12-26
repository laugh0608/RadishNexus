---
maintenance: normative
---

# ADR-0069：「我的工单」按需返回所属项目短标识

状态：已接受

日期：2026-12-26

Supersedes（部分） [ADR-0052](0052-workspace-my-tickets.md#http-合同) 对个人列表项目字段的限制。保留[截止日期](0053-ticket-due-date.md)与[分类](0055-ticket-classification-and-project-search.md)的既有查询和响应。

## 背景与决定

工作区允许项目重名，两个项目也可能给同一成员指派同标题工单。旧列表中两行的可见文字和链接名称可能完全相同。沿用[项目发现](0067-project-discovery-key.md)使用的工作区内唯一 key，把「工单标题 · 项目名称 · key」作为可见链接文字和可访问名称。链接仍按工作区和工单 ID 定位。

旧客户端会严格检查字段。采用显式请求可以保留原响应，也能在查询待办时直接取得项目身份，避免逐条读取配置或依赖工作台缓存。

## 读取契约

- 仅 `GET /api/v1/workspaces/{workspace_id}/my-tickets` 新增 `project_key` 选项。`include` 最多出现一次，取 `due_date,classification,project_key` 的任意非空有序子集，逗号分隔。空值、重复、错序、未知项及 `include=key` 返回 400。项目工单列表不接受 `project_key`。
- 未选择 `project_key` 时，`project` 仍只有 `id` 和 `name`。选择后每条待办必须返回形如 `"project":{"id":"prj_east","name":"服务改造","key":"east"}` 的对象。key 只在项目对象内出现，沿用项目发现的文本约束并保留大小写。Web 每页请求全部三项，缺失、空白、含 NUL 或出现多余字段时拒绝整页。
- 同一事务中复核 Session 和工作区准入，在原分页 SQL 中按需读取 key。仅当前负责人是本人、状态为待处理且项目活跃可读的工单入页。排序、游标作用域和缓存策略沿用原约定，前后页可切换返回字段。
- 重读时，单个项目失权只从结果中移除该项目的待办。工作区不可访问返回 404，会话失效返回 401。页面清除旧项目身份和链接，忽略已取消请求的迟到响应。

## 交付与回退

无需数据库迁移或权限调整。先升级服务端再切换 Web，或配套交付。旧服务端拒绝新查询，回退时先恢复旧 Web。新旧请求、同名项目和失权场景见[验收记录](../status/reviews/2026-12-26-my-ticket-project-key.md)。
