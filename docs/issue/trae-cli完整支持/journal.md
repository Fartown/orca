---
title: 'TRAE CLI完整支持'
slug: 'trae-cli完整支持'
status: implementing
created: 2026-12-11
updated: 2026-12-11
external_ids:
  - 'Fartown/orca#259'
---

# TRAE CLI完整支持 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                           | 状态         | 说明                              |
| -------- | ------------------------------------------------------------------------------ | ------------ | --------------------------------- |
| 需求     | [requirements/trae-cli完整支持.md](requirements/trae-cli完整支持.md)           | reviewing    | 功能清单十项、验收标准与未决问题  |
| 交互     | -                                                                              | not-required | 尚未判断是否需要交互设计          |
| 调研     | [research/trae-cli现状与codex能力面.md](research/trae-cli现状与codex能力面.md) | ready        | TRAE CLI 现状与 Codex 能力面      |
| 方案     | [solutions/trae-cli按codex家族接入.md](solutions/trae-cli按codex家族接入.md)   | reviewing    | TRAE CLI 按 Codex 家族接入        |
| 测试用例 | [tests/cases/trae-cli完整支持验收.md](tests/cases/trae-cli完整支持验收.md)     | ready        | TC-001～TC-020，本机与 SSH 双实例 |

## 2. 决策点记录

### D-003 评审的五个确认点按建议执行

- 日期：2026-12-11
- 背景：方案交用户评审，列了五个确认点：Codex 专属状态判断本期不改；Goal、会话命名、聊天视图恢复、手机续聊四项单独提；终端与聊天先停一侧再开另一侧；早期版本会话不补工具条目解析；功能编号 trae-agent-parity、目录 trae-agent。另有文档门禁与功能清单写法的冲突
- 最终决定：五项按方案建议执行；文档门禁改为同时接受功能清单写法
- 原因：用户看完方案后回复「开干吧」，未提出异议；按 task-leader 规则未回复的确认点按建议执行，下次汇报再列一次
- 影响范围：需求重点异常表两项改为按建议执行；方案第 1 节与第 10 节；config/scripts/check-fork-docs.mjs

#### 备选项

- 逐项讨论
- 按建议执行

#### 关联文档与需求点

- 无

### D-002 TRAE 的全部功能一次交付，不分期

- 日期：2026-12-11
- 背景：调研后给出了先聊天、再状态事件、再互切的分步建议
- 最终决定：功能清单里的十项功能一次交付
- 原因：用户原话：「要一次性支持好」「不要分步」
- 影响范围：全部功能；别的 fork 功能里的适配因门禁规定仍需各自单独提
- 替代：D-001

#### 备选项

- 分步交付
- 一次交付

#### 关联文档与需求点

- 无

### D-001 TRAE 的全部能力一次交付，不分期

- 状态：已被 D-002 替代（2026-12-11）

- 日期：2026-12-11
- 背景：调研后给出了先聊天、再状态事件、再互切的分步建议
- 最终决定：一次交付 REQ-1 至 REQ-10
- 原因：用户原话：「要一次性支持好」「不要分步」
- 影响范围：全部需求点；别的 fork 功能里的适配因门禁规定仍需各自单独提

#### 备选项

- 分步交付
- 一次交付

#### 关联文档与需求点

- 无

## 3. 开发记录

### 2026-12-11 首轮真机验收与会话历史扫描修复

- 本轮目标：按 TC-001～TC-020 在隔离实例上做本机与 SSH 真机验收，查清未定论项的根因
- 完成内容：15 条通过，含全部 7 条 P0 的本机与 SSH 实例。会话历史扫描子进程的环境白名单漏了 TRAE_HOME/TRAECLI_HOME，自定义目录时会回落去读 ~/.trae，已修复并按接缝登记。提交信息生成实际已产出结果，是测试脚本读错了输入框。版本门禁上一轮的测法绕开了登录 shell 的 PATH，需要重测
- 代码或文档变更：分支 feat/trae-agent-parity
- 验证证据：报告与截图见 .docs/trae-agent-parity-ui-validation/2026-12-11/results.md；真实 ~/.trae、~/.codex 哈希前后一致
- 未解决问题：TC-009～TC-012 的 SSH 实例、TC-017 手机端未执行；TC-008、TC-020 待复测
- 下一步：复测结果见同目录 rerun/；全部通过后推分支、开 PR 关联 #259

### 2026-12-11 功能清单十项全部实现并登记

- 本轮目标：按方案一次实现 TRAE CLI 的终端层、聊天层、视图层与手机端，登记功能与接缝
- 完成内容：状态上报（含信任记录预写）、恢复与分叉、启动就绪信号与权限、目录信任、MCP、ACP 聊天与 Bots、终端与聊天互切、就地聊天视图、会话历史、交接、编排、提交信息生成、手机端均已接入；功能 trae-agent-parity 登记 66 个接缝；文档门禁改为接受功能清单写法
- 代码或文档变更：分支 feat/trae-agent-parity；新代码在 src/main/trae-agent/、src/shared/trae-agent/
- 验证证据：pnpm tc、check:fork-features、check:fork-docs、check:architecture-policies（基准 Fartown/main）、三项本地化门禁、功能测试 3 个文件 6 条均通过；离线回放真实 TRAE 会话记录核对了解析与导入，见 .docs/trae-agent-parity-ui-validation/2026-12-11/；真机验收进行中
- 未解决问题：计划模式未接（TRAE 把计划和权限放在同一选项里）；技能安装目录沿用上游的 TRAE CN 目录；远程安装状态上报只认默认 ~/.trae；提问选择器按键未实测
- 下一步：等真机验收结果，修复缺陷后推送并提 PR

### 2026-12-11 完成调研并写出需求与方案初稿

- 本轮目标：摸清 TRAE CLI 与 Orca 现状，写出需求、调研、技术方案，交用户评审
- 完成内容：三份文档已写完；实测确认 TRAE CLI 0.221.0 与 Codex 同形，终端与聊天会话共用一份记录
- 代码或文档变更：docs/issue/trae-cli完整支持/ 下的需求、调研、方案；分支 feat/trae-agent-parity
- 验证证据：TRAE CLI 行为为本机实测，脚本与原始输出在未入库的 .docs/traex-support-research/2026-12-11/；代码未改动
- 未解决问题：需求未决问题四项与重点异常两项待用户确认；GitHub issue 未建
- 下一步：用户评审方案；通过后建 issue、登记功能、做三项前置验证再开始实现
