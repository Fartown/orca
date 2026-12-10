---
title: '任务页显示 Bot 工单 技术方案'
document_type: solution
status: approved
created: 2026-12-10
updated: 2026-12-10
---

# 任务页显示 Bot 工单 技术方案

## 1. 复用结论

| 需要的能力                  | 现有实现                                                                                              | 结论                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------- |
| 多个 Bot 的工单合成一张列表 | `src/renderer/src/components/bots/use-bot-group-items.tsx`（分组面板用，入参是 Bot 列表，不依赖分组） | 直接复用，传入全部 Bot     |
| 列表、分组折叠、提问行      | `bots/items/BotItemsList.tsx`                                                                         | 直接复用                   |
| 筛选（按 Bot、只看需要你）  | `bots/items/BotItemsFilter.tsx`                                                                       | 直接复用                   |
| 工单详情、评论、回应        | `bots/items/BotItemPane.tsx` 与 `use-bot-item-walk.ts`                                                | 直接复用                   |
| 全部 Bot 的目录             | `@/lib/bot-catalog` 的 `useBots`                                                                      | 直接复用                   |
| 任务页的页头和来源栏        | `task-page/ListBands.tsx`、`SourceBar.tsx`                                                            | 直接复用，来源栏加一个按钮 |

没有直接用 `BotGroupItemsPanel`：它的页头带分组专属的菜单（成员、删除分组），对「全部 Bot」没有意义。新组件只做组合，不重写读取和列表。

## 2. 改动

- 新增 `src/renderer/src/components/bot-items-task-source/`：`BotItemsSourceButton.tsx`（来源按钮与是否选中）、`bot-items-task-source-state.ts`（选中状态，存在本窗口的 localStorage）、`BotItemsTaskSource.tsx`（页面主体）。
- 接缝两处：`task-page/SourceBar.tsx` 挂按钮并在选中时让上游来源不显示为选中；`task-page/Frame.tsx` 在选中时用页头加工单列表替换上游的列表区。
- 文案中英各 3 条。

## 3. 主机归属

工单数据属于 Bot 所在的 Orca。本功能不新增任何读取通道、端口、文件或配置，只调用 Bot 面板已有的主机读取；主机是否在联系范围、失联后何时重读都由那套读取决定。选中状态只是客户端界面偏好，存在客户端。
