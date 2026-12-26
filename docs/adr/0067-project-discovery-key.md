---
maintenance: normative
---

# ADR-0067：项目发现按需返回短标识

状态：已接受

日期：2026-12-26

Supersedes（部分）：[ADR-0025](0025-project-and-channel-discovery.md) 中 Project 列表仅接受 `limit` 和 `after` 的限制。默认响应、权限、排序、游标与 Channel 列表保持原约定。

## 决定

在 `GET /api/v1/workspaces/{workspace_id}/projects` 上支持单个可选参数 `include=key`。Web 每页都显式请求此字段。成员在选项中看到「名称 · 短标识」，选中后可在频道列表标题、项目配置和工单页核对。选中状态、路由、权限与分页仍使用稳定 ID。

## 背景与取舍

项目名允许重复。[项目配置](0026-foundation-configuration-and-membership.md)已有当前可读项目的 key，[数据库](../../server/db/migrations/001_golden_path_foundation.sql)保证同一工作区内 key 唯一。仅在选中后显示 key 仍要求用户逐个试选，逐行预取配置又增加请求和权限快照的数量。旧 Web 严格检查响应字段，直接扩展默认响应会使旧客户端拒绝整页。沿用[按需返回字段](0053-ticket-due-date.md)的方式可保留旧请求。

## 公共读取契约

- 不带参数时条目仍只有 `ref`、`title`、`status`。请求 `include=key` 时，每条额外返回必填的顶层字符串 `key`，例如 `{"ref":{"type":"project","id":"prj_west"},"title":"服务改造","status":"active","key":"west"}`。
- key 采用配置读取的非空文本语义。服务端要求合法 UTF-8，拒绝纯空白与 NUL，保留既有大小写。创建时的输入限制不追溯到旧数据。响应缺少所请求的 key 或包含意外字段时，Web 明确报告契约错误。
- 空值、重复、改写大小写、组合其他字段以及在 Channel 等其他发现列表上请求 `include=key` 均返回 400。各类工单原有的 `include` 参数不变。
- 服务端在同一条分页 SQL 中按需读取 key。每次先核对有效工作区成员身份，只查询工作区可见或有显式成员关系的项目。归档仍可读。禁止返回隐藏项目的 key、数量或占位。配置和工单请求各自重新核权。
- 返回字段不参与过滤、排序或定位，沿用 v1 项目游标。前后页允许切换是否请求 key，游标不授予读权。工作台收到当前项目配置或频道目录的 403 / 404 时，清除选择与相关入口，重读可读项目。

## 迁移与验证

无需数据库迁移、数据回填或新权限。先升级服务端再切换 Web，也可同时交付。旧服务端会拒绝新查询。回退时先恢复旧 Web，再恢复服务端。验证默认响应、游标往返、同名与受限对象、撤权及正式入口的结果见[同名项目验收](../status/reviews/2026-12-26-project-discovery-key.md)。
