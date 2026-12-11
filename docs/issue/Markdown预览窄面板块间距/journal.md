---
title: 'Markdown预览窄面板块间距'
slug: 'Markdown预览窄面板块间距'
status: testing
created: 2026-12-11
updated: 2026-12-11
external_ids: ['Fartown/orca#258']
---

# Markdown预览窄面板块间距 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                                 | 状态         | 说明                                   |
| -------- | ------------------------------------------------------------------------------------ | ------------ | -------------------------------------- |
| 需求     | [requirements/Markdown预览窄面板块间距.md](requirements/Markdown预览窄面板块间距.md) | ready        | REQ-9101、REQ-9102                     |
| 交互     | -                                                                                    | not-required | 沿用上游「+」按钮，只改窄面板下的位置  |
| 调研     | -                                                                                    | not-required | 原因已在隔离实例实测，见开发记录       |
| 方案     | -                                                                                    | not-required | 一份样式覆盖加一行引入，要点记在 D-001 |
| 测试用例 | [tests/cases/窄面板块间距.md](tests/cases/窄面板块间距.md)                           | ready        | TC-9101、TC-9102                       |

## 2. 决策点记录

### D-001 用功能自有样式覆盖上游窄面板规则

- 日期：2026-12-11
- 背景：上游 `markdown-preview.css` 在文档内容区不超过 696px 时把「+」添加评论按钮排进文档流，每个块下多出约 30px；这条规则在上游已存在数月，最新上游仍未改。
- 备选项：直接改上游样式文件；或新增功能自有样式，用更高优先级的选择器覆盖，在渲染评论控件的上游文件里加一行引入。
- 最终决定：采用后者。
- 原因：上游文件只在接缝处改动；上游修复后删掉样式文件和这一行引入即可。
- 影响范围：REQ-9101、REQ-9102。预览在客户端渲染，本地与 SSH、配对主机上的文件表现相同，不涉及主机侧文件、端口、环境变量、配置或服务。

## 3. 开发记录

### 2026-12-11 实现与登记（testing，Fartown/orca#258）

- 本轮目标：用户反馈应用里 Markdown 预览「行距奇怪」，查清原因并修复。
- 完成内容：隔离实例实测确认原因是窄面板下透明的「+」按钮占一行（段落间空白窄面板 50.8px、宽面板 21px、去掉占位后 10.5px）。新增功能自有样式：窄面板下没有评论且未在写评论的块，评论控件不占高度，「+」按钮悬到块右上角的页边空白里；有评论或正在写评论的块保持上游布局。
- 代码或文档变更：`src/renderer/src/components/markdown-preview-narrow-spacing/markdown-preview-narrow-spacing.css`；接缝 `src/renderer/src/components/editor/markdown-preview/review/use-markdown-preview-annotation-renderers.tsx`；`config/fork-features.jsonc`、`config/architecture-policies.jsonc`、`.gitignore`；需求、用例与本记录。
- 验证证据：`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies` 通过。隔离实例用本分支构建产物实测（TC-9101、TC-9102）：窄面板 23 项相邻块空白与关闭评论功能逐项相等（段落间 10.5px，修复前 50.8px）；八类块悬停时「+」可见可点、不压正文、无横向滚动，鼠标从正文移到按钮全程不闪；行尾点击不误开评论框，拖选只含所选文字；打开评论框、提交、取消后的布局与上游一致；宽面板与富文本编辑模式无变化。数据与截图见 `.docs/markdown-preview-narrow-spacing-ui-validation/2026-12-11/`。
- 未解决问题：宽面板下块间距 21px 未处理，面板宽度跨过 696px 时段落间距在 10.5px 与 21px 之间跳变；尚未向上游提 issue；SSH 主机上的文件未单独实测（预览与样式都在客户端）。
- 下一步：PR 合入后随集成包发布。
