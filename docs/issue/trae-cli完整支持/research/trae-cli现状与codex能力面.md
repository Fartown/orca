---
title: 'TRAE CLI 现状与 Codex 能力面'
document_type: codebase-research
status: ready
created: 2026-12-11
updated: 2026-12-11
---

# TRAE CLI 现状与 Codex 能力面

调研目的：弄清 Orca 里 `trae` 现在有什么、`codex` 的各项能力登记在哪、TRAE CLI 本身提供了什么，作为技术方案的输入。本文只写事实、推断和未知，不给方案。

代码基准：`fork/integration`（2026-12-11）。TRAE CLI 基准：0.221.0，macOS 本机实测。探测脚本和原始输出在本机未入库的 `.docs/trae-cli-support-research/2026-12-11/`。

## 1. 结论摘要

- TRAE CLI 0.221.0 是 Codex CLI 的衍生版。状态事件的载荷、会话记录的存放方式、恢复和分叉的命令都与 Codex 同形。（实测）
- 终端会话和聊天协议会话写的是同一种会话记录、用同一套会话编号，两个方向都能互相打开。（实测）
- Orca 里 `trae` 只登记了终端启动，出现在 16 个源文件里，且注释和参数是按早期版本写的。
- Orca 没有统一的 agent 能力表。Codex 的能力分散在约 60 处登记点和若干 Codex 专用模块里，另有约 25 处只对 `codex` 生效的判断。
- 上游有 7 个未合入的 TRAE 改动，互相重叠，都没有维护者评审。

## 2. TRAE CLI 0.221.0 的行为

### 2.1 状态事件（hooks）

| 项           | 事实                                                                                                                                                                                                                                     | 性质                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 配置位置     | `$TRAECLI_HOME/hooks.json`（默认 `~/.trae/cli/hooks.json`），或 `traecli.toml` 的 `[[hooks.事件名]]` 表；`~/.trae/hooks.json` 不会被读取                                                                                                 | 实测                        |
| 临时挂载     | 命令行 `-c hooks.事件名=[…]` 加 `--dangerously-bypass-hook-trust`                                                                                                                                                                        | 实测                        |
| 触发到的事件 | SessionStart、UserPromptSubmit、PreModelRequest、PostModelRequest、Stop、Notification、SessionEnd                                                                                                                                        | 实测                        |
| 公共字段     | `session_id`、`transcript_path`（会话记录的绝对路径）、`cwd`、`hook_event_name`、`model`                                                                                                                                                 | 实测                        |
| 其他字段     | 除 SessionStart 外带 `turn_id`；SessionStart 带 `source`；Stop 带 `stop_hook_active`、`last_assistant_message`                                                                                                                           | 实测                        |
| 其他事件     | PreToolUse、PostToolUse、PostToolUseFailure、PermissionRequest、SubagentStart、SubagentStop、PreCompact、PostCompact、Interrupt                                                                                                          | 二进制内嵌的 schema，未触发 |
| 配置目录     | `$TRAE_HOME`（默认 `~/.trae`）放 traecli.toml（含钩子信任记录）、skills、plugins；`$TRAECLI_HOME`（默认 `$TRAE_HOME/cli`）放 hooks.json、登录凭证、sessions、state 库                                                                    | 实测                        |
| 钩子信任     | 未信任的钩子在 `exec` 下静默不执行，交互界面弹「Hooks need review」挡住输入框。信任记录写在 traecli.toml 的 `[hooks.state."hooks.json 绝对路径:事件蛇形名:组序号:条目序号"]` 下的 `trusted_hash`，哈希可离线计算；预先写入后钩子直接执行 | 实测                        |

Orca 解析 Codex 载荷时读的 `session_id`、`transcript_path`、`turn_id` 和 SessionStart 的 `source`，TRAE 的载荷里都有。

### 2.2 会话记录、恢复与分叉

- 会话记录写在配置目录的 `cli/sessions/年/月/日/rollout-时间-会话编号.jsonl`，旁边有锁文件和附件目录。（实测）
- 记录的行类型与 Codex 相同：`session_meta`、`response_item`（消息、函数调用、函数结果）、`event_msg`、`turn_context`；另有 Codex 没有的 `world_state`、`token_usage_record`，每行顶层多一个 `ordinal`。（实测）
- 恢复是 `traecli resume 会话编号`，分叉是 `traecli fork 会话编号`，后面都可以再跟提示词；非交互运行是 `traecli exec`。（帮助文本，恢复已在伪终端里实测）
- 会话索引在配置目录 `cli/` 下的 SQLite 库里。（实测）

### 2.3 聊天协议服务（ACP）

- 启动命令 `traecli acp serve`，走标准输入输出。（实测）
- 握手声明：可加载历史会话；会话能力有列出、恢复、分叉、关闭、附加目录、系统提示；支持图片和嵌入上下文；MCP 支持 http；支持运行中插话。（实测）
- 用本机已有登录态可以直接建会话和发消息，不需要先调认证。（实测）
- 新建会话返回权限模式（默认、计划、自动、完全放行）、模型列表、可配置项（模式、协作模式、模型、推理强度）。（实测）
- 聊天协议建的会话落成同目录的会话记录，文件名里的编号等于协议的会话编号。协议可以加载、恢复、分叉终端建的会话；`traecli resume` 可以打开协议建的会话。（实测）
- 标准输入关闭 8 秒后进程仍未退出，需要发终止信号。（实测）

### 2.4 用 Orca 的 Codex 解码器读 TRAE 会话记录

用 `decodeCodexTranscriptLine` 逐行解码真实记录，没有抛异常。

| 样本                   | 行数   | 解出消息 | 说明                                                  |
| ---------------------- | ------ | -------- | ----------------------------------------------------- |
| 0.211.1 的终端会话     | 966    | 454      | 用户消息、回复文字、192 条工具调用和 192 条结果都解出 |
| 0.221.0 的两个探测会话 | 17、18 | 各 2     | 只有一问一答，没有工具调用                            |
| 0.207.1 的大会话       | 13136  | 354      | 只解出文字、压缩和中断标记                            |
| Codex 会话（对照）     | 64     | 17       | 未解出的行类型分布与 0.211.1 样本一致                 |

0.207.1 的记录把工具调用包在 `history_mutation` 里，解码器不认。（实测）

0.221.0 带 19 次工具调用（含写文件）的终端会话和聊天协议会话，用同一解码器 0 异常、工具调用和结果全部解出；未解出的行都是重复记录或元数据，没有用户可见内容丢失。（实测）

### 2.5 其他

- MCP 配置在 `traecli.toml` 的 `[mcp_servers.名称]`，`traecli mcp list --json` 可列出。（实测）
- 目录信任在 `traecli.toml` 的 `[projects."路径"]` 下的 `trust_level`；CLI 在非交互运行时会自己写入。（实测）
- 权限相关参数：`--permission-mode`（default、bypass_permissions、auto）、`--sandbox`、`--ask-for-approval`、`--dangerously-bypass-approvals-and-sandbox`、隐藏的 `--yolo`。（帮助文本）
- 终端标题只用 OSC 0：空闲时是「会话名 | 目录名」或目录名，工作时前面加转圈符，等审批时是「[ ! ] Action Required」，不含 trae 或 codex 字样。（实测）
- 终端界面用备用屏，开启 bracketed paste，输入框提示符是 `❯`（Codex 是 `›`）。它主动发 OSC 7501 状态序列，app 名为 `traecli`，空闲恰在输入框就绪时到达；Orca 现有的 Codex 就绪判断只认 `app=codex`，对它不命中。审批时按 `1` 是同意一次，Esc 中断当前轮。（实测）
- 会挡住粘贴的启动画面：全新配置目录首次启动的「press any key」、未信任目录的「Folder access」、未信任钩子的「Hooks need review」。（实测）
- 聊天协议的审批请求只有「同意一次」和「拒绝」两个选项。（实测）
- `traecli login status` 可查登录态，`traecli models --json` 可列模型。（实测）

## 3. Orca 里 trae 的现状

已登记：agent 类型、启动配置（检测命令 `traecli`、提示词经参数传入并用 `--` 隔开）、显示名、图标、遥测身份、完全放行参数 `--yolo`、无界面命令判断、技能安装位置、手机图标。

`src/shared/agent-launch/catalog/tui-agent-config.ts` 里的注释称它是 Cobra 写的；`src/shared/agent-status/process/agent-headless-command.ts` 把无界面模式判断成 `-p`。0.221.0 的无界面模式是 `exec` 子命令。

未登记：状态事件、会话恢复、聊天、接管、就地聊天视图、会话历史、Bots、MCP、目录信任、标题识别、提交信息生成、编排寻址。

## 4. Codex 的能力登记在哪

路径相对仓库根目录。「远端」指 SSH 主机上的 Orca 是否也要含这处改动。

| 能力                               | 位置                                                                                                                                                                                                                       | 机制                                                     | 远端       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------- |
| 状态事件：安装目标、来源、地址路由 | `src/shared/agent-hook-listener/configuration/agent-hook-types.ts`、`transport/agent-hook-relay.ts`、`source-routing.ts`                                                                                                   | 三份白名单                                               | 两端       |
| 状态事件：安装、刷新、卸载、状态   | `src/main/agent-hooks/installation/managed-agent-hook-registry.ts`                                                                                                                                                         | 四张表                                                   | 主机       |
| 状态事件：Codex 安装器             | `src/main/codex/hooks/installation/`                                                                                                                                                                                       | 专用模块，目录、文件名、脚本名、agent 名写死             | 主机       |
| 状态事件：通用安装件               | `src/main/agent-hooks/installation/` 下的 hooks.json 读写、脚本写入、上报命令生成                                                                                                                                          | 可传参；Droid、Devin 的安装器基于它们                    | 主机       |
| 状态事件：载荷分发与路由           | `src/shared/agent-hook-listener/provider-dispatch.ts`、`provider-event-routing.ts`                                                                                                                                         | 穷尽分支；qwen-code 复用别家解析后改 agent 类型          | 主机       |
| 状态事件：Codex 解析               | `src/shared/agent-hook-listener/providers/codex/`                                                                                                                                                                          | agent 类型写死为 codex                                   | 主机       |
| 状态事件：只对 Codex 生效的判断    | `src/shared/agent-hook-listener/` 与 `src/main/agent-hooks/server/` 下约 25 处，另有 `src/wsl-guest/agent-hooks/` 4 处                                                                                                     | `=== 'codex'`                                            | 主机       |
| 恢复：白名单与取会话编号           | `src/shared/agent-session/lifecycle/agent-session-resume.ts`                                                                                                                                                               | 白名单加穷尽分支                                         | 两端       |
| 恢复与分叉的命令                   | `src/shared/agent-launch/startup/agent-resume-argv.ts`                                                                                                                                                                     | 穷尽分支加表                                             | 两端       |
| 恢复：主机能力声明                 | `src/renderer/src/runtime/hosted-terminals/creation/agent-launch/agent-resume-host-authority-capability.ts`、`src/shared/agent-session/lifecycle/resume/agent-session-resume-runtime-capabilities.ts`                      | 穷尽表加能力字符串                                       | 两端       |
| 聊天：Codex                        | `src/main/runtime/agent-session/installation/` 下的 Codex 适配器                                                                                                                                                           | 专用模块，接 Codex 的 app-server                         | 主机       |
| 聊天：协议接入                     | `src/main/acp/launch/acp-launch-registry.ts`、`acp-launch-contract.ts`、`src/main/acp/acp-dialects/`                                                                                                                       | 启动配置数组，现有 22 个 agent                           | 主机       |
| 聊天：权限模式、登录命令、技能前缀 | `src/shared/agent-launch/permissions/agent-chat-permission-support.ts`、`src/shared/agent-session/lifecycle/launch/agent-session-setup-commands.ts`、`src/shared/native-chat/input/commands/native-chat-agent-profiles.ts` | 白名单与穷尽表                                           | 两端       |
| 终端会话接管成聊天                 | `src/shared/agent-session/view/structured-agent-cli-conversation-adoption.ts`、`src/main/native-chat/conversation-adoption/structured-agent-cli-conversations.ts`                                                          | 白名单；要求启动配置带会话记录导入                       | 两端       |
| 就地聊天视图：支持表与映射         | `src/shared/native-chat/native-chat-agent-support.ts`                                                                                                                                                                      | 白名单加「按谁的格式解码」映射，openclaude 映射到 claude | 两端       |
| 就地聊天视图：文件定位             | `src/main/native-chat/session-file-resolver.ts`、`src/main/ai-vault/discovery/session-scanner-roots.ts`                                                                                                                    | Codex 的目录写死；事件里的记录路径优先                   | 主机       |
| 会话历史                           | `src/shared/ai-vault/contracts/ai-vault-types.ts`、`src/main/ai-vault/discovery/session-scanner-agent-sources.ts`、`src/main/ai-vault/parsing/session-scanner-agent-parser.ts` 及 7 张穷尽表                               | 白名单、来源表、解析分支                                 | 主机       |
| Bots                               | `src/shared/bots/bot-record-schemas.ts`、`bot-skill-projects.ts`、`bot-older-build-support.ts`                                                                                                                             | 白名单，须是聊天 agent 的子集                            | 两端       |
| MCP 读取                           | `src/main/mcp-servers/agent-configs/agent-mcp-config-locations.ts`                                                                                                                                                         | 多处分支；有 codex-toml 方言                             | 主机       |
| MCP 注入终端                       | `src/main/mcp-servers/terminal/terminal-mcp-adapters.ts`                                                                                                                                                                   | 适配器表                                                 | 主机       |
| 目录信任                           | `src/main/agent-launch/trust/execution-host-workspace-trust.ts`、`agent-trust-presets.ts`                                                                                                                                  | 白名单加分支；写 Codex 信任的函数可传配置文件路径        | 主机       |
| 标题识别                           | `src/shared/agent-status/title/`                                                                                                                                                                                           | 白名单加条件链；标题含 codex 字样即判为 Codex            | 客户端     |
| 提交信息生成                       | `src/shared/source-control/ai/generation/commit-message-agent-specs-primary.ts`                                                                                                                                            | 表；Codex 用 `exec`                                      | 未逐行核实 |
| 启动设置与权限参数                 | `src/shared/agent-launch/permissions/`、`src/shared/agent-launch/startup/`                                                                                                                                                 | 表                                                       | 两端       |
| 编排寻址                           | `src/main/runtime/orchestration/addressing/groups/group-addressing.ts`                                                                                                                                                     | 白名单                                                   | 主机       |
| 手机                               | `mobile/src/agents/mobile-tui-agents.ts` 复用共享表；另有 12 处只对 Codex 生效的判断                                                                                                                                       | 自动跟随加分支                                           | 手机端     |

SSH 主机跑的是与桌面端同一份代码，没有单独的远端实现；主机侧能力跟随主机上的 Orca 版本。

## 5. 别的 fork 功能里对 Codex 的限定

Goal 目标模式（`src/shared/goals/`、`goal-mode/`）、会话命名（`src/shared/session-names/`、`src/main/session-names/`）、聊天视图恢复（`src/main/native-chat-view-recovery/`）、手机续聊（`mobile/src/session-continuation/`）各有只认 claude 和 codex 的名单。它们受各自的工作区范围门禁约束。

## 6. 上游未合入的 TRAE 改动

| 编号                | 聊天路线   | 覆盖                                                                         | 状态（2026-12-11）         |
| ------------------- | ---------- | ---------------------------------------------------------------------------- | -------------------------- |
| stablyai/orca#63078 | 协议       | 聊天、Bots                                                                   | 不冲突，13 个文件          |
| stablyai/orca#59294 | 协议       | 聊天、Bots、会话历史、终端接管成聊天、计划模式、WSL；会话记录复用 Codex 解码 | 冲突，85 个文件            |
| stablyai/orca#58238 | 协议       | 聊天、Bots；命令名与实际不符                                                 | 冲突                       |
| stablyai/orca#46251 | 协议       | #59294 的早期版                                                              | 冲突                       |
| stablyai/orca#43564 | app-server | 聊天、接管、会话历史，能力最接近 Codex                                       | 冲突，184 个文件，检查失败 |
| stablyai/orca#11278 | 无         | 标记可恢复                                                                   | 基于旧目录结构             |
| stablyai/orca#13515 | 无         | 会话历史，含 SSH 主机扫描                                                    | 基于旧目录结构             |

没有一个改动包含状态事件的安装器，也没有一个实现了聊天切回终端并保持同一段会话。维护者在这些改动上没有评审意见；在相关讨论里说过两点：恢复的难点是拿到会话编号，状态要等 TRAE 能发事件。

## 7. fork 规则对本需求的约束

- 在上游的表里加一行属于改上游文件，只能作为 fork 功能的接缝登记，并加入 `fork-integration-scope` 名单。
- 新代码放功能自己的目录；引用到的上游模块要列进 `dependsOn`。
- 一个工作区只能改一个 fork 功能，所以第 5 节的四项不能与本需求放在同一个分支。

## 8. 未知项

- 带提问、子代理的会话在解码器和聊天协议下的表现；提问选择器的按键。
- 聊天协议的会话列表按什么规则筛选。
- TRAE CLI 在 Linux 主机和 WSL 下的配置目录与行为。
