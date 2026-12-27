---
title: '本机事件源'
slug: '本机事件源'
status: implementing
created: 2026-12-10
updated: 2026-12-27
external_ids:
  - 'Fartown/orca#252'
---

# 本机事件源 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                           | 状态         | 说明                     |
| -------- | -------------------------------------------------------------- | ------------ | ------------------------ |
| 需求     | [requirements/requirement.md](requirements/requirement.md)     | ready        | REQ-1～REQ-4             |
| 交互     | -                                                              | not-required | 没有新界面               |
| 调研     | -                                                              | not-required | 复用结论见方案 §1        |
| 方案     | [solutions/overview.md](solutions/overview.md)                 | approved     | 通用扩展点，不含具体服务 |
| 测试用例 | [tests/cases/本机事件源测试.md](tests/cases/本机事件源测试.md) | ready        | TC-1～TC-10              |

## 2. 决策点记录

### D-1 Orca 只放通用扩展点，具体服务放插件

- 日期：2026-12-09
- 背景：有的服务只有用户本机能读写，云端连接器够不到；而这个仓库是公开的。
- 最终决定：Orca 提供「本机事件源」扩展点（提供方约定、轮询调度、规则匹配、本机来源对话通道）；任何具体服务的地址、命令和逻辑都放在各自的插件里。
- 原因：公开仓库不能带具体服务的信息；通用扩展点也能给别的本机服务用。
- 影响范围：REQ-1～REQ-4。

#### 备选项

- 插件用约定命令当提供方（采纳）
- 在 Orca 主进程里直接写某个服务的读取和发帖（不采纳：会把具体服务写进公开仓库）

#### 关联文档与需求点

- [方案](solutions/overview.md)、[REQ-1～REQ-4](requirements/requirement.md)

## 3. 开发记录

### 2026-12-27 同步上游到 7dd0352956f

- 本轮目标：机器人数据库线程不必加载事件格式校验
- 完成内容：事件源编号格式和触发匹配各拆成一个小文件。行为没有变化
- 代码或文档变更：src/shared/local-event-sources/ 新增 local-event-source-id-pattern.ts、local-trigger-match.ts
- 验证证据：登记的功能检查通过
- 未解决问题：无
- 下一步：随 PR #314 合入

### 2026-12-10 扩展点与对话接缝修正

- 本轮目标：实现通用扩展点，并修正对话接缝里会让本机来源丢回答的三处。
- 完成内容：提供方约定与插件桥；搭自动任务 tick 的轮询、匹配、退避和游标；本机来源的对话通道（独立的回合状态与投递记录）；回合结束先落盘再交提供方；`bot reply` 与自动任务结果对本机线程走提供方；命令行 `--on "local.<provider>.<kind> …"`；上报云端的规则里排除本机规则。
- 代码或文档变更：新增 `src/shared/local-event-sources/**`、`src/main/local-event-sources/**`、`src/cli/local-event-sources/**`；接缝见 `config/fork-features.jsonc`；登记 fork 功能、策略与文档。
- 验证证据：`pnpm tc` 通过；`pnpm exec vitest run --config config/vitest.config.ts src/main/local-event-sources` 6 项通过。把三处修正分别还原后，TC-3、TC-4、TC-5 各自失败，恢复后通过。
- 未解决问题：没有真实服务上的端到端验证（要等提供方插件）；没有图形界面编辑本机规则；还没建 GitHub issue，`external_ids` 为空。
- 下一步：建 issue 并补 `external_ids`；提供方插件就绪后做真实应用验证（本机与 SSH）；开 PR。

### 2026-12-10 同一线程连续事件丢回答

- 本轮目标：修评审指出的问题：同一线程在上一次运行还没结束时又来一个事件，上一次的最终回答会丢。
- 完成内容：本机事件带上线程归属（指向事件自己的线程），由本机的链接表判断有没有对话还连着这条线程；有就把新事件送进那个对话，没有才由新运行接管线程。
- 代码或文档变更：`src/main/local-event-sources/local-event-checker.ts`、`src/shared/automation-event-triggers.ts`（线程归属的来源放宽到本机来源）；测试用例加 TC-7。
- 验证证据：`pnpm exec vitest run --config config/vitest.config.ts src/main/local-event-sources` 7 项通过；去掉线程归属后 TC-7 失败（第二个事件另开了对话）。`pnpm tc` 通过。
- 未解决问题：分享打包时本机规则被排除的原因仍显示为 webhook（只影响说明文字）；其余同上一条记录。
- 下一步：同上一条记录。

### 2026-12-10 多个 Bot 互相串、后续运行的结果不落盘

- 本轮目标：修第二轮评审指出的两处：线程归属和点名不区分 Bot；送进已有对话的后续运行，结果直接发帖、不落盘不重试。
- 完成内容：对话 id 带上 Bot（`provider:bot:thread`），每个 Bot 在同一线程里有自己的对话和线程归属；事件可以带「点了谁」，带了就只起被点名的 Bot 的规则；运行结果和回合回答一样先写进待发文件，提供方收下才删除，并带上该 Bot 的名字供署名。
- 代码或文档变更：`src/shared/local-event-sources/local-conversation.ts`、`automation-local-triggers.ts`、`local-event-source-contract.ts`；`src/main/local-event-sources/local-event-checker.ts`、`local-thread-replies.ts`、`local-turn-posts.ts`、`local-event-sources-runtime.ts`；测试用例加 TC-8、TC-9。
- 验证证据：`pnpm exec vitest run --config config/vitest.config.ts src/main/local-event-sources` 9 项通过；三处修正分别还原后，TC-7/TC-8、TC-8、TC-9 各自失败。`pnpm tc` 通过。
- 未解决问题：同上一条记录。
- 下一步：同上一条记录。

### 2026-12-11 推送前按 CI 预跑静态检查

- 本轮目标：推送前在本机按 PR 流水线跑一遍静态检查，修掉会红的项。
- 完成内容：状态文件（游标与待发）改为启动时读一次进内存、之后异步串行写盘，主进程不再同步读写文件；补发前先等写盘完成，保持「先落盘再交提供方」。并发轮询处消掉一条类型检查警告。
- 代码或文档变更：`src/main/local-event-sources/local-source-state.ts`、`local-event-sources-runtime.ts`、`local-turn-posts.ts`、`local-event-checker.ts`；测试用例加 TC-10。
- 验证证据：`run-ratchets.mjs` 通过（此前 main-blocking-helper 一项失败）；type-aware lint 无警告；`pnpm exec vitest run --config config/vitest.config.ts src/main/local-event-sources` 10 项通过。
- 未解决问题：回合结束到写盘完成之间（毫秒级）退出，这一条待发会丢；其余同上。
- 下一步：推送并开 PR（issue 为 Fartown/orca#252）。

### 2026-12-11 修 PR 流水线报的两处

- 本轮目标：修 PR #253 流水线的失败项。
- 完成内容：手机端来源图标表补上本机来源一项（类型检查因缺项报错）；两处 zod 改成整包命名空间导入，语言表不再被带进手机网页包。流水线里其余失败项（各平台 persistence、打包）都是因为等不到手机网页包。
- 代码或文档变更：`mobile/src/bots/MobileConnectorSourceIcon.tsx`（新接缝，已登记）、`src/shared/local-event-sources/local-event-source-contract.ts`、`src/main/local-event-sources/local-source-state.ts`。
- 验证证据：`pnpm run build:mobile-web` 通过；`mobile/` 下 `tsc --noEmit`、测试类型检查 ratchet、lint、格式检查通过。
- 未解决问题：同上。
- 下一步：等流水线全绿。

### 2026-12-11 真实应用验证与四处修复

- 本轮目标：按完成标准做真实应用验证（本机、SSH、真实 MR），修掉验证发现的缺陷。
- 完成内容：隔离实例里用假提供方插件和 stub 智能体跑了命中起任务、同线程连续事件、两个 Bot 互不串、提供方不可用后重启补发、回合中途退出后发「被中断」、账号签出后回答照发；SSH 连接下跑了命中与补发；在本人仓库的一个验证 MR 上验证了点名唤醒、带署名回帖、署名回帖不再唤醒、本人不点名不触发，MR 已关闭。验证发现并修复四处：命令行建本机规则被主机参数校验拒绝；本机规则选「发回线程」在命令行、编辑器和主机保存三处都被「需要 Orca Cloud」拦住；本机事件起的运行在新对话的第一回合被退出切断后，重启时认不出这一回合属于该线程，不发「被中断」；Bot 跑在 SSH 主机的无界面运行时（没有插件）上时，本机规则能建却永远不触发，现在建规则时直接报错说明。
- 代码或文档变更：`src/shared/local-event-sources/automation-local-trigger-schema.ts`、`src/main/local-event-sources/local-restart-cuts.ts`、`local-event-sources-here.ts`；接缝 `src/shared/rpc-contract/automation-bot-params.ts`、`src/cli/automations/automation-bot-create.ts`、`src/renderer/src/components/automations/authoring/AutomationEditorSettingsSidebar.tsx`、`src/main/runtime/integrations/automations/runtime-automation-target.ts`、`runtime-automation-controller.ts`、`src/main/external-conversations/external-conversation-restart-cuts.ts`（已登记）；需求 REQ-1 与方案「每样东西归谁」写明只有桌面 Orca 跑插件；测试用例加 TC-11～TC-14。
- 验证证据：`.docs/local-event-sources-ui-validation/2026-12-11/README.md`（三轮：218853f6b0、fcb0e80e3a、667363be29，含截图、posts.jsonl、SSH 进程归属实证 `evidence/retest-667363be29/b/machine-ownership.json`）。TC-11、TC-12、TC-13 各自在还原修复后失败。`pnpm tc`、`pnpm check:fork-features`、`pnpm check:architecture-policies` 通过。
- 未解决问题：Bot 跑在 SSH 主机的无界面运行时上不支持本机事件源（那里没有插件服务，属上游架构）；云端 Slack/GitHub 事件起的运行在新对话第一回合被退出切断时同样收不到结束，这是上游已有缺口，未在 fork 修；分享打包时本机规则被排除的原因仍显示为 webhook。
- 下一步：PR #253 流水线全绿后由用户决定合并。

### 2026-12-14 按独立评审补测试与真实应用证据

- 本轮目标：补齐独立评审指出的缺口：第四处修复和三段接线没有测试兜住，当前 head 没有真实应用验证，12-11 验证报告里 SSH 的说法已被推翻。
- 完成内容：新增主机保存与命令行两组测试，覆盖不跑插件的主机拒绝本机规则（新建、改成本机规则被拒，暂停和改名不受影响，跑插件的主机照常保存）、主机控制器创建与更新时把规则交给发回线程检查、命令行只对全是本机规则的规则放行发回线程并默认发回线程。在 596ae5dd59 上做了真实应用验证：桌面用命令行建发回线程的本机规则，命中后只发一帖；SSH 主机上建本机规则、把规则改成本机规则都被拒，报错可读，改名和暂停成功；SSH 连接下客户端本机规则照常命中。订正了 12-11 报告：SSH 下插件进程在客户端，不在 SSH 主机上。
- 代码或文档变更：`src/main/local-event-sources/local-rules-at-save.test.ts`、`src/cli/local-event-sources/local-rule-results-to.test.ts`，并登记进功能清单；测试用例加 TC-15～TC-17；REQ-1 只有桌面跑插件这条引用 TC-15、TC-17。行为代码没有改。
- 验证证据：五处修复逐段还原后新测试都失败，输出见 `.docs/local-event-sources-ui-validation/2026-12-14/evidence/revert-*.txt`。真实应用验证见 `.docs/local-event-sources-ui-validation/2026-12-14/README.md`（构建 head 596ae5dd59）。改动涉及目录的单测共 514 个文件、3199 项通过、10 项跳过；本功能 5 个测试文件 16 项通过。`pnpm tc`、`pnpm check:fork-features`、`pnpm check:fork-docs` 通过。
- 未解决问题：以下场景只在 218853f6b0 上跑过，之后没重跑：两个 Bot 互不串、提供方不可用后重启补发、签出后回答照发、SSH 连接下补发、真实 MR。界面上给 SSH 主机的 Bot 建本机规则时的报错没有测过。另有两条未实测的低风险问题这次不修：先建本机规则选发回线程，再改成 Slack 规则，可以保留发回线程；「被中断」只看是不是本机来源，不比对提供方和线程。
- 下一步：等独立评审，再由用户决定是否合并。
