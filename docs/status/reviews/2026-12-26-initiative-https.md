---
maintenance: frozen
---

# 2026-12-26 Initiative 双角色、分页与恢复验收

以 `dev` 的 `de3e425` 为对照，验证本地改动。范围沿 [ADR-0066](../../adr/0066-initiative-minimum-metadata-and-discovery.md) 和[首片实施记录](2026-12-20-initiative-first-slice.md)。本轮使用合成数据、一次性 PostgreSQL 17、正式 Web 构建和本机回环 HTTPS。没有升级已有实例。

## 阻断与修复

| 复现 | 原因与修复 | 判定 |
| --- | --- | --- |
| 031 下不填时间也创建失败 | 事件的延迟约束在提交时无法解析 Initiative 的 Workspace。新增 [032](../../../server/db/migrations/032_initiative_event_workspace.sql)，保留 001–031 | 旧库同工作区事件报 23514，升级后成功。跨工作区、缺失目标仍拒绝，未新增关系类型 |
| 仅修复数据库后，原 Web 带整秒时间仍返回 400 | 浏览器发送多余的 `.000`。新输入按服务端规范发送 UTC，未编辑时间保留原精度 | 填入目标时间创建返回 201，完成后编辑保留原完成时间 |
| 连续流转时显示“进行中”却再次提交“已计划” | 状态选项沿当前版本重建。服务端拒绝新命令重复当前状态，元数据编辑不能改变状态或完成时间 | 正常流转逐次增加版本，精确重试读取原回执 |
| 第 26 条创建成功但首页没有提示，下一页报 400 | 旧校验将 Initiative 游标按频道前缀解析。补齐 `ini_` 映射，保留原工作区和类型校验。创建确认后，当前页未展示目标时提供详情链接 | 原游标往返测试先失败后通过，两个角色均可找到目标 |

## 正式 Web 入口

在临时副本按原锁文件执行 `npm ci`。从仓库根用 `RADISHNEXUS_BROWSER_INITIATIVE=1 ./scripts/run-authenticated-web-browser-fixture.sh` 启动 Go 和 Caddy。两个独立无头 Chrome 进程通过登录页进入同一工作区。只接受本轮核对过的 localhost 证书，不改系统信任。详见 [Web 说明](../../../web/README.md)。

1. owner 从工作台进入列表，展开成员和团队目录，按名称选定负责人及团队，填写目标时间和期望结果。创建为版本 1，改名为 2，逐次进入 `planned`、`active`、`completed` 为 3–5。终态无流转入口，修改摘要后版本为 6。
2. 被指定的普通成员从工作台打开同一目标，能读到修改后的标题与摘要，列表没有创建按钮，详情没有写表单。390 像素宽下，两个选择器、编辑页及成员详情均未出现横向滚动。
3. 在独立空场景预置 25 条排序靠前的合成记录，经 Web 创建第 26 条。owner 从首页提示打开详情，成员点下一页拿到 200 并进入只读详情。预置行只用于验证分页，未计入事件数量。
4. 在测试浏览器中令一次创建缺少 CSRF 请求头。服务返回 403，草稿保留。另一次创建收到真实 201 后，测试在交给页面前模拟响应中断。界面锁定原输入，重试请求体和操作 ID 一致，成员列表只有一个对应目标。
5. owner 的两个标签页分别改摘要和标题。旧版本保存得到 409，页面读回新标题并保留草稿，核对后再次保存，两项修改同在版本 3。
6. 清除隔离登录状态后重新聚焦，401 回到登录页，标题和编辑草稿移除。暂停测试库中的普通成员后，详情返回 404，工作区内容清除。
7. 单独模拟 owner 变为 active 普通成员。编辑已落库但页面未收到结果，再次提交原命令得到 403。两个标签页重读后均保留可读摘要，移除候选目录、草稿、重试和写入口。角色变化由一次性库构造，未在浏览器执行真实管理权交接。

## 验收环境清理

旧脚本未可靠清除 Caddy 命名卷。按创建时间和验收批次核对后，仅移除本轮未挂载的 8 对卷，保留以前的 5 个卷。脚本改用容器内 `tmpfs`，仅读出公开 CA 证书，并停止在控制台打印状态文件。复跑时确认两个挂载点均使用 `tmpfs`，能完成登录、写入、冲突及失权验证。

## 分层证据

- `./scripts/check-server.sh` 通过竞态测试、vet、模块整理差异检查和模块校验。HTTP 注册路由覆盖编辑和状态命令、Origin、CSRF、版本冲突、错误映射及游标往返。
- `./scripts/check-server-postgres.sh` 通过。[升级用例](../../../server/db/initiative_upgrade_integration_test.go)从 031 前进。[写入用例](../../../server/internal/goldenpath/postgres/initiative_integration_test.go)丢弃真实 COMMIT 确认，交错编辑后复核原生效版本和当前对象，并覆盖管理权交接、成员暂停、投影失败回滚及重建。分页修复后另跑带 integration 标签的 HTTP 包。
- `./scripts/check-server-backup-restore.sh` 通过 6 个顶层测试。两个 PostgreSQL 17 实例间执行[整库恢复](../../../server/internal/backuprestore/initiative_integration_test.go)，对比权威表和 25 条重建 Activity，其中 3 条来自 Initiative。恢复后成员仍只读，创建、编辑、激活的原回执逐条重试未改变数据。未提供旧版工件，11 项可选历史升级场景跳过。
- `./scripts/check-web.sh` 在临时副本通过，59 个文件共 562 项测试，含选择器同名区分、续页重试、目录失权和清除责任人。Prettier、Oxlint、TypeScript、Vite 构建与依赖检查均通过。

本次证据只覆盖 M1 的这一条流程。真人持续使用、独立操作者升级与完整 Golden Path 仍分开验收。没有扩大 EntityLink、提醒、Timeline 或 Project 范围的 `.nexus` 包。
