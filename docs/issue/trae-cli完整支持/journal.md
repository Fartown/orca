---
title: 'TRAE CLI完整支持'
slug: 'trae-cli完整支持'
status: testing
created: 2026-12-11
updated: 2026-12-23
external_ids:
  - 'Fartown/orca#259'
---

# TRAE CLI完整支持 开发 Journal

## 1. 关键文档链接

| 类型     | 文档                                                                           | 状态         | 说明                              |
| -------- | ------------------------------------------------------------------------------ | ------------ | --------------------------------- |
| 需求     | [requirements/trae-cli完整支持.md](requirements/trae-cli完整支持.md)           | approved     | 功能清单十项、验收标准与未决问题  |
| 交互     | -                                                                              | not-required | 尚未判断是否需要交互设计          |
| 调研     | [research/trae-cli现状与codex能力面.md](research/trae-cli现状与codex能力面.md) | ready        | TRAE CLI 现状与 Codex 能力面      |
| 方案     | [solutions/trae-cli按codex家族接入.md](solutions/trae-cli按codex家族接入.md)   | approved     | TRAE CLI 按 Codex 家族接入        |
| 测试用例 | [tests/cases/trae-cli完整支持验收.md](tests/cases/trae-cli完整支持验收.md)     | ready        | TC-001～TC-020，本机与 SSH 双实例 |

## 2. 决策点记录

### D-006 TRAE 聊天先不提供计划模式

- 日期：2026-12-13
- 背景：TRAE CLI 的计划和权限共用同一个 mode 开关，切出计划会把自动或完全放行冲成默认；Codex 的计划是独立开关
- 最终决定：先不支持计划模式，权限模式只提供默认、自动、完全放行（用户原话：可以先不支持。）
- 原因：共用开关的 agent 在 Orca 里都不提供计划模式，协调要改上游共享的 ACP 选项代码
- 影响范围：需求 6.3 TRAE 聊天的权限模式规则

#### 备选项

- 改 ACP 选项层做协调，离开计划时恢复所选权限
- 按 Qwen、Devin、CodeBuddy、Antigravity 的前例不提供

#### 关联文档与需求点

- 无

### D-005 开工前四个确认点按用户逐条答复执行

- 日期：2026-12-13
- 背景：开工前列了五个确认点，用户未回复时按建议执行（D-003）。2026-12-13 用户逐条答复了其中四点，并要求清理探测痕迹
- 最终决定：只认 Codex 的状态判断改为完全对齐 Codex，修改上游逻辑并登记为接缝；Goal、会话命名、聊天视图恢复、手机续聊各开一个 PR；公开仓库只写公开 TRAE CLI 的行为；清理探测留下的信任项与会话。D-003 中其余各点（终端与聊天先停一侧再开另一侧、早期版本会话不补工具条目解析、功能编号与目录）不变
- 原因：用户原话：「完全对齐 Codex，改上游逻辑（不是“先不改”）」「行，主体一个 PR，这四项各开一个 PR」「同意」「清掉」；PR 合并由用户自己决定
- 影响范围：需求「实时状态」规则与非目标、方案第 1 节与风险表、PR #261 的接缝清单、四个 fork 功能各自的 PR
- 替代：D-003

#### 备选项

- 维持 D-003 的建议
- 按用户逐条答复执行

#### 关联文档与需求点

- 无

### D-004 版本过低按现有机制的实际表现验收

- 日期：2026-12-11
- 背景：真机验收中，旧版本时聊天确实不启动，但只有默认打开方式为聊天时菜单才标升级字样；接管与恢复时给的是通用的无法运行聊天提示。这套逻辑所有 agent 共用，版本信息在主机侧就被剥掉
- 最终决定：沿用现有机制，改写需求与用例的预期
- 原因：需求本来就写明沿用 Kimi、Droid 的最低版本处理；改共用回复要动所有 agent 和连线协议，超出本功能的接缝范围
- 影响范围：需求重点异常「版本低于 0.221.0」、用例 TC-008

#### 备选项

- 改上游共用的可用性回复，把版本带到接管和菜单
- 沿用现有机制，改写需求与用例的预期

#### 关联文档与需求点

- 无

### D-003 评审的五个确认点按建议执行

- 状态：已被 D-005 替代（2026-12-13）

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

### 2026-12-23 同步上游大版本后把 TRAE 接到新位置

- 本轮目标：把 fork/integration 上的上游大版本合进本分支，解掉冲突，并让 TRAE 的支持在新代码上继续成立；不加新功能
- 完成内容：十个冲突文件两边的意图都保留。上游把开会话的参数统一收进 acpSessionOpenFields，TRAE 的常驻指令改从这里带上，新开和重开会话都会发；上游把聊天插话改成 steering 契约，TRAE 与 OMP 宣告和调用的是同一个协议，直接共用 OMP 的实现；可运行 Bot 的 agent 名单、不自动命名的名单搬了文件，TRAE 跟着登记到新文件；上游新增的 Bot 继承工具名单补上 TRAE。上游新增的其余只认 codex 的地方逐处看过，不补的写进方案「刻意保留只认 codex 的地方」
- 代码或文档变更：分支 feat/trae-agent-parity；方案的 Bots 接入点和保留清单按新文件更新；接缝登记随文件搬动更新
- 验证证据：新增测试 trae-session-open-instructions.test.ts（去掉常驻指令那一行即失败）；类型检查、相关单测与仓库门禁通过
- 未解决问题：空闲的 TRAE 终端收不到「有新编排消息」的主动提醒：上游新增的无状态就绪判断靠读屏幕，只给 Codex 和 Antigravity 写了屏幕规则，TRAE 要先补屏幕规则并在真机上核对；同步后没有重新做真机验收
- 下一步：六个 PR 按顺序合入后做一轮真机回归；补跑 TC-017 的 ssh 实例后把 PR 改回 Fixes #259

### 2026-12-13 第二轮评审修复、公开版核对与 SSH 补测

- 本轮目标：按第二轮独立评审修 #261：在公开版 TRAE CLI 上复核实现细节，补齐 SSH 实例，查漏只认 codex 的判断，文档门禁放宽拆成单独 PR
- 完成内容：公开版核对：公开安装包的 0.221.0 与此前测试用的二进制相同；登录判定正则的各分支、~/.local/bin 安装位置、钩子信任哈希都与公开版一致；提交信息生成的模型 id 由 config_name 改为 name。补齐与 Codex 的对齐：编排派发给 TRAE 的提示词按回合开始钩子确认送达；会话历史对 TRAE 走内存增量续读；手机端命令选择器按 Codex 家族判断；提交信息生成的只读策略（先列 MCP 服务器再全部关掉，并关插件与应用）TRAE 原来漏了，已补。文档门禁放宽拆到 #277，本分支以它为基准。计划模式按用户决定写进非目标。核实后不成立的两条评审意见：SSH 主机的钩子由远端 orcad 本机安装，安装前采纳登录 shell 的 TRAE_HOME、TRAECLI_HOME，SFTP 中继安装只给 WSL 用；公开版会读 ~/.trae-cn/skills，技能目录可用，此前记录里这两项未解决问题作废。SSH 补测 TC-002、003（安装部分）、005、006、007、008、013、014、015、016、019 通过，用例文档补上这些用例的 ssh 实例
- 代码或文档变更：分支 feat/trae-agent-parity；PR #277（文档门禁）
- 验证证据：公开版核对 .docs/trae-agent-parity-ui-validation/2026-12-13/public-cli/README.md；SSH 补测 .docs/trae-agent-parity-ui-validation/2026-12-13/ssh-acceptance/results.md；新增测试 trae-commit-message-read-only.test.ts（撤掉修复即失败）、trae-commit-message-spec.test.ts、trae-prompt-settlement.test.ts、trae-session-history-resume.test.ts
- 未解决问题：TC-017 的 ssh 实例（手机上回复、回答 SSH 工作区的 TRAE 会话）未执行，所以 PR 暂写 Refs #259；SSH 主机没有卸载状态上报的界面入口，所有 agent 都一样；真实 ~/.trae、~/.codex 里有此前测试留下的会话文件，等作者决定是否删除；Windows、Linux、WSL 未实测
- 下一步：补跑 TC-017 的 ssh 实例后把 PR 改回 Fixes #259；#277 合入后把 PR 基准改回 fork/integration

### 2026-12-13 安装回滚不撤回并发发布者仍在用的批准

- 本轮目标：修复 #261 复审指出的回滚问题：hooks.json 末次发布冲突后，回滚只比较 TOML 文本，可能删掉另一写入者已在同一槽位发布的同一命令所需的批准
- 完成内容：回滚前先判断批准对应的钩子是否已在 hooks.json 的槽位里，在就保留该批准、跳过整文件回退，其余记录照旧按「仍是 Orca 写入的样子才回退」处理；判断直接复用 Codex 的 holdsEntryAtApprovedSlot
- 代码或文档变更：分支 feat/trae-agent-parity；trae-hook-trust-write.ts、trae-hooks-plan.ts（批准带上命令）、trae-hook-service.ts；上游 codex-hook-approval-first-write.ts 仅把 holdsEntryAtApprovedSlot 导出，登记为接缝并进 dependsOn 与两处允许清单
- 验证证据：trae-hook-service.test.ts 新增一条：另一写入者把同一命令发布到 SessionStart 1:0 并改了无关钩子后回滚，该批准保留、其余槽位的批准撤回；去掉判断后该用例失败；tc:node、check:fork-features、check:architecture-policies（基准 Fartown/main）、阻塞调用基线通过
- 未解决问题：同一轮复审的卸载重试漏迁移移位用户钩子的信任、WSL relay 先发布钩子、共用写入器比对与 rename 之间的覆盖窗口、登录 shell 探测的并发与 sh/dash profile，不在本轮范围
- 下一步：随 #261 一起等评审

### 2026-12-13 按 #261 独立评审对齐 Codex 的钩子安装与 WSL 注入

- 本轮目标：修复独立评审确认的 #261 问题：钩子守卫、安装顺序、卸载残留信任、空组、并发校验、WSL 的 MCP 注入、SSH 登录 shell 里的 TRAE 目录，并改正 R3 验收文字
- 完成内容：钩子脚本两种平台都接入 Codex 的 Claude 后台任务守卫；本机安装改为先写信任再写 hooks.json，hooks.json 写失败收回信任，信任写不进去（如内联 hooks.state）不发布钩子；卸载先写 hooks.json 再删信任，Orca 的信任记录按命令哈希认领，中途失败后重试能清掉，用户记录不动；只含用户命令的组（含空组）原样保留；本机写 hooks.json 带读到的原文校验，被改过就重算，最多三次；TRAE 终端在 WSL 下也注入 MCP，用 env_vars 转发 WSL_INTEROP 与 WSL_DISTRO_NAME；orcad 装钩子前采纳登录 shell 里的 TRAE_HOME、TRAECLI_HOME；R3 验收与 TC-003 改为内容保留、格式与 Codex 一致
- 代码或文档变更：分支 feat/trae-agent-parity；trae-hook-service、trae-hooks-plan、新增 trae-hook-trust-write、trae-hook-script、trae-terminal-mcp-adapter；上游 agent-home-login-shell.ts 登记为新接缝；需求第 9 节、TC-003、方案 7.2/7.8/8/13
- 验证证据：功能测试 5 个文件 16 条通过，新加的 6 条断言在旧实现上全部失败；pnpm tc:node、check:fork-features、check:fork-docs、check:architecture-policies（基准 Fartown/main）通过；TRAE CLI 0.221.0 在临时目录只读解析 stdio 的 env_vars 成功，证据见 .docs/trae-agent-parity-ui-validation/2026-12-13/review-fixes/README.md；真机验证另由测试代理执行
- 未解决问题：计划模式待用户决定；WSL 下的 MCP 注入未实测（本机没有 WSL）；SSH 主机只在登录 shell profile 里设置 TRAE_HOME/TRAECLI_HOME 的场景待真机验证
- 下一步：测试代理真机验证内联 hooks.state 安装不留钩子、卸载重试、SSH 自定义目录；用户决定计划模式后再接

### 2026-12-13 更正：真实 ~/.codex 被测试写入的原因

- 本轮目标：更正上一条记录对 CODEX_HOME 的归因
- 完成内容：上一条记录说本机 Codex 终端里 Orca 强制 CODEX_HOME 为真实目录，这个说法不对：是作者机器上的 ~/.local/bin/codex 包装脚本写死了 CODEX_HOME，与 Orca 无关；隔离测试要绕过这个包装脚本直接调用 codex 可执行文件
- 代码或文档变更：无
- 验证证据：包装脚本第 10 行 export CODEX_HOME 指向真实目录；隔离探测见 .docs/trae-agent-parity-ui-validation/2026-12-13/goals-chatview/empty-session-root-cause.md
- 未解决问题：无
- 下一步：无

### 2026-12-13 状态判断对齐 Codex 的真机验证

- 本轮目标：验证 TRAE 在状态细节上与 Codex 完全一致（用户要求「完全对齐 Codex，改上游逻辑」），本机与 SSH 都测
- 完成内容：隔离实例上同一操作在 Codex 与 TRAE 面板各做一遍：回合状态、Esc 打断、Ctrl-C 与 /permissions、回合中重启、子代理、嵌套守卫、会话标记环境变量、tmux，没有失败项；补上 Orca 新进程清掉 TRAE 会话标记（TRAECLI_THREAD_ID 等四个变量）
- 代码或文档变更：分支 feat/trae-agent-parity；parent-agent-session-env.ts 接缝；改动清单 .docs/trae-agent-parity-ui-validation/2026-12-13/codex-family-alignment.md
- 验证证据：结果表 .docs/trae-agent-parity-ui-validation/2026-12-13/status/results.md；四个功能分支合并后的复测见 .docs/trae-agent-parity-ui-validation/2026-12-13/recheck/
- 未解决问题：异步提问跳过测不了：TRAE 只有同步的 AskUserQuestion；SSH 一侧的子代理、tmux、/compact 没测；WSL 未验证；本机 Codex 终端里 Orca 强制 CODEX_HOME 为真实目录，对照测试会写进真实 ~/.codex
- 下一步：PR #261 等作者评审合入；四个功能 PR 在 #261 合入后改指 fork/integration

### 2026-12-11 复测与手机端验收全部通过

- 本轮目标：复测首轮未定论的用例，补齐 SSH 实例与手机端
- 完成内容：会话历史扫描修复后，旧版本会话与只在终端跑过的会话在本机和 SSH 都能列出并恢复；提交信息生成通过；终端与聊天互切、就地聊天视图的 SSH 实例通过；版本过低按现有机制的表现通过；手机端查看、回复、斜杠命令通过。20 条用例全部执行完毕
- 代码或文档变更：分支 feat/trae-agent-parity
- 验证证据：复测报告见 .docs/trae-agent-parity-ui-validation/2026-12-11/rerun/results.md 与 rerun2/results.md；手机端用 HEAD 构建的网页包与安装包连隔离实例；真实 ~/.trae、~/.codex 哈希前后一致；pr.yml 静态分析各步本地通过
- 未解决问题：计划模式未接；技能安装目录沿用 TRAE CN 目录；远程安装状态上报只认默认 ~/.trae；终端 MCP 不下发到 WSL；版本升级提示只在默认打开方式为聊天时出现（共用机制）
- 下一步：推分支、开 PR 关联 #259，等 CI 与评审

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
- 验证证据：TRAE CLI 行为为本机实测，脚本与原始输出在未入库的 .docs/trae-cli-support-research/2026-12-11/；代码未改动
- 未解决问题：需求未决问题四项与重点异常两项待用户确认；GitHub issue 未建
- 下一步：用户评审方案；通过后建 issue、登记功能、做三项前置验证再开始实现
