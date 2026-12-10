---
title: '任务页显示 Bot 工单'
slug: '任务页显示Bot工单'
status: done
created: 2026-12-10
updated: 2026-12-10
external_ids:
  - 'Fartown/orca#231'
---

# 任务页显示 Bot 工单 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                         | 状态         | 说明                                  |
| -------- | ---------------------------------------------------------------------------- | ------------ | ------------------------------------- |
| 需求     | [requirements/requirement.md](requirements/requirement.md)                   | ready        | REQ-1～REQ-2                          |
| 交互     | -                                                                            | not-required | 沿用任务页来源栏和 Bot 工单面板的样式 |
| 调研     | -                                                                            | not-required | 复用结论见方案 §1                     |
| 方案     | [solutions/overview.md](solutions/overview.md)                               | approved     | 组合上游的工单读取、列表、筛选和详情  |
| 测试用例 | [tests/cases/任务页显示Bot工单测试.md](tests/cases/任务页显示Bot工单测试.md) | ready        | TC-1～TC-5                            |

## 2. 决策点记录

### D-1 任务只保留 Bot 工单一套，任务页复用工单组件

- 日期：2026-12-10
- 背景：本地任务管理要求用户同时维护会话和任务，没有用起来；用户认可 Bot（CEO）的工单列表。
- 最终决定：下线本地任务管理（Fartown/orca#227），任务页加「工单」来源显示全部 Bot 的工单。
- 原因：工单由 Bot 建和更新，用户不用维护；工单是上游功能，fork 只加一个入口，不背第二套数据的同步成本。
- 影响范围：REQ-1、REQ-2；任务页来源栏与页面主体两处接缝。

#### 备选项

- 任务页加「工单」来源，组合上游组件（采纳）
- 直接渲染分组工单面板（页头带分组专属操作，不适用）
- 另写一套工单列表（重复实现，不采纳）

#### 关联文档与需求点

- [方案 §1](solutions/overview.md)、[REQ-1/REQ-2](requirements/requirement.md)

## 3. 开发记录

### 2026-12-10 任务页加「工单」来源

- 本轮目标：任务页能看到全部 Bot 的工单，可以打开详情和回应。
- 完成内容：来源栏加「工单」按钮，默认选中并记住选择；选中后页面主体显示全部 Bot 的工单列表、筛选和详情，全部复用 Bot 面板的组件和读取；点上游来源即离开。
- 代码或文档变更：新增 `src/renderer/src/components/bot-items-task-source/**`；接缝 `task-page/SourceBar.tsx`、`task-page/Frame.tsx`；文案中英各 3 条；登记 fork 功能、策略与文档。
- 验证证据：`pnpm tc:web` 通过；真实应用验证见后续记录。
- 未解决问题：手机端没有这个入口；用户不能在任务页手工新建工单。
- 下一步：真实应用验证（本机与 SSH），开 PR。

### 2026-12-10 真实应用验证与排版修正

- 本轮目标：在真实应用里验证工单来源，并按截图修排版。
- 完成内容：首轮 7 个场景通过（默认选中与分组列表、详情与回应、筛选与空状态、来源切换与重启后记住、与 Bot 面板同步更新、配对主机断开、回归）。按截图改了两处：列表与详情放进同一个容器，同宽、靠左、与页头对齐；每行第二行由聊天名改为「Bot 名 · 聊天名」。复测 5 项通过，含 1100×700 窄窗口和 80 字标题。
- 代码或文档变更：`src/renderer/src/components/bot-items-task-source/BotItemsTaskSource.tsx`。
- 验证证据：`.docs/bot-items-task-source-ui-validation/2026-12-10/`（`README.md` 含重跑方法，复测在 `evidence/recheck/`）。配对主机断开后列表保留上次内容并提示无法刷新，重连尝试次数与其他页面持平。`pnpm tc:web`、`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies` 通过。
- 未解决问题：SSH 工作区主机场景没有单独测，断开行为由配对主机场景覆盖。详情页返回按钮写的是「主页」、详情里有两处英文，都是上游工单详情组件的文案，没有改。1440 宽时内容列右侧留有空白。
- 下一步：合入后在正式应用里复验。

### 2026-12-10 合入

- 本轮目标：合入集成分支并收尾。
- 完成内容：下线本地任务管理（Fartown/orca#230）与本功能（Fartown/orca#245）先后合入 `fork/integration`，两个 PR 的检查全部通过。
- 代码或文档变更：本记录与状态改为 done。
- 验证证据：`.docs/bot-items-task-source-ui-validation/2026-12-10/`；合入前 PR 检查 36 项通过。
- 未解决问题：手机端没有工单总览入口；详情页返回按钮与两处英文是上游文案。
- 下一步：无。
