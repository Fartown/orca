---
title: 'TRAE CLI 按 Codex 家族接入'
document_type: technical-solution
status: approved
created: 2026-12-11
updated: 2026-12-11
---

# TRAE CLI 按 Codex 家族接入

## 0. 摘要

TRAE CLI 0.221.0 是 Codex CLI 的衍生版，状态事件、会话记录、恢复命令都与 Codex 同形，还自带聊天协议服务。方案是：在 Orca 里把 `trae` 当成「Codex 家族」的一员，凡是读会话记录、解析状态事件的地方都指到 Codex 的现成实现上；聊天走 Orca 已有 22 个 agent 在用的聊天协议接入；只有三样东西新写：状态事件的安装器、聊天的启动配置、TRAE 会话的目录定位。

做完后，需求功能清单里的十项功能一次交付，本机和 SSH 主机行为一致。

## 1. 状态与结论

- 状态：已评审，已实现，PR #261。
- 聊天走聊天协议（`traecli acp serve`），不接实验性的 app-server。
- 上游未合入的 stablyai/orca#63078 作为聊天和 Bots 的底座，stablyai/orca#59294 的会话历史与接管部分移植过来，其余自写。
- 上游里只对 Codex 生效的状态判断全部改成「Codex 家族」判断，TRAE 与 Codex 走完全相同的状态细节。这是用户 2026-12-13 的决定，推翻了原先「本期不动」的建议。判断函数放在功能自有目录，每个改动的上游文件都登记为接缝，逐处清单见附录。
- 开工前先验证三件事，见第 10 节的前置验证。

## 2. 输入与范围

- 需求：[TRAE CLI 完整支持](../requirements/trae-cli完整支持.md)，功能清单全部十项。
- 调研：[TRAE CLI 现状与 Codex 能力面](../research/trae-cli现状与codex能力面.md)。
- 不在范围：账号与用量、app-server 路线、别的 fork 功能里对 TRAE 的适配、特定账号体系的登录方式。

## 3. 设计原则、仓库规范与当前逻辑

原则：

1. **能映射就不新写。** TRAE 与 Codex 同形的地方，登记一行把 `trae` 指到 Codex 的实现，不复制代码。
2. **上游文件只放登记点。** 每处改动是表里的一行或分支里的一个 case，逻辑放在功能自己的目录里。来源：`AGENTS.md` 的 Fork Maintenance 与 `docs/reference/fork-maintenance.md`。
3. **执行归主机。** TRAE 的配置、会话记录、聊天服务进程都属于工作区所在的那台机器，客户端只显示和转发。来源：`AGENTS.md` 的 SSH Use Case。
4. **不自己重连。** 主机失联时不读、不重试，恢复联系后由共享连接层触发下一次读。来源：`AGENTS.md` 的 Remote Host Reads。

当前逻辑：Orca 没有统一的 agent 能力表，每项能力各有名单和分支（调研第 4 节）。已有两个「借用别家实现」的先例可以照做：openclaude 在聊天视图里按 claude 的格式解码；qwen-code 的状态事件调别家的解析后改 agent 类型。

现状与目标：

```mermaid
flowchart TB
  subgraph now[现状]
    direction TB
    n1[终端启动] --> n2[TRAE CLI]
  end
  subgraph target[目标]
    direction TB
    t1[终端启动与恢复] --> cli[TRAE CLI 终端界面]
    t2[聊天界面] --> acp[TRAE CLI 聊天协议服务]
    cli -- 状态事件 --> t3[Orca 状态服务]
    cli -- 写 --> rec[(会话记录)]
    acp -- 写 --> rec
    rec -- Codex 解码器 --> t4[就地聊天视图]
    rec -- Codex 解析器 --> t5[会话历史]
    rec -- 导入 --> t2
    t3 --> t6[侧栏状态与通知]
  end
```

图里的「会话记录」是关键：终端和聊天写同一份，所以接管、切回、就地视图、会话历史都读它，不需要各自的数据通道。

## 4. 复用与扩展策略

| 能力               | 结论             | 复用什么                                                                   | 为什么不能更省                                                                    |
| ------------------ | ---------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 状态事件解析       | 直接复用         | Codex 的事件解析，返回后改 agent 类型                                      | —                                                                                 |
| 状态事件安装       | 新写，基于通用件 | hooks.json 读写、脚本写入、上报命令生成等通用安装件；照 Droid 安装器的结构 | Codex 安装器把目录、文件名、脚本名、agent 名写死，还带多账号目录逻辑，无法传参    |
| 恢复与分叉         | 登记             | 现成的恢复启动链路                                                         | —                                                                                 |
| 聊天               | 新写启动配置     | 聊天协议客户端、启动契约、方言机制                                         | Codex 的聊天适配器写死了 Codex 的目录和程序，且接的是 app-server                  |
| 终端会话接管成聊天 | 增量扩展         | 目录型会话记录导入、Codex 的记录定位（传入 TRAE 目录）                     | Codex 的定位函数在压缩文件平局时会回扫 Codex 目录，所以只用它的定位，不用整个函数 |
| 聊天切回终端       | 登记             | 现成的「在终端中继续」，靠分叉命令                                         | —                                                                                 |
| 就地聊天视图       | 登记加一处扩展   | Codex 解码器、轮次判断、按键适配，全部靠映射生效                           | 文件定位写死 Codex 目录，要加 TRAE 目录                                           |
| 会话历史           | 增量扩展         | Codex 的会话文件解析                                                       | 解析结果里 agent 名写死，需要让它可传入                                           |
| MCP 读取与注入     | 登记             | codex-toml 方言、Codex 的终端适配器                                        | —                                                                                 |
| 目录信任           | 登记             | 写 Codex 信任的函数，传入 TRAE 的配置文件路径                              | —                                                                                 |
| 提交信息生成       | 新写一条配置     | Codex 的配置结构                                                           | 命令名和模型来源不同                                                              |

候选代码路径与逐项对比见附录 A。

## 5. 改动范围

分三层：

- **登记层**（上游文件，约 60 处）：agent 名单、穷尽分支、能力表里各加 `trae` 一行。全部登记为接缝。
- **功能层**（功能自己的目录，新写）：状态事件安装器、聊天启动配置与方言、TRAE 目录定位与会话记录导入、提交信息生成配置。
- **参数化**（上游文件，2 处小改）：Codex 事件解析和 Codex 会话文件解析各加一个可选的 agent 名参数，默认值仍是 codex，对 Codex 行为无影响。

路径明细见附录 B。

## 6. 系统交互与用户动线

系统交互（终端会话的状态、就地聊天视图、接管成聊天）：

```mermaid
sequenceDiagram
  participant UI as Orca 客户端
  participant Host as 工作区主机上的 Orca
  participant CLI as TRAE CLI 终端界面
  participant ACP as TRAE CLI 聊天协议服务
  participant Rec as 会话记录

  Host->>CLI: 启动（已装好状态上报）
  CLI->>Rec: 写入对话
  CLI->>Host: 状态事件（会话编号、记录路径、轮次）
  Host->>UI: 忙 / 空闲 / 等待输入
  Note over UI,Host: 主机失联时显示无法确认，不读不重试

  UI->>Host: 切到聊天视图
  Host->>Rec: 按事件给的路径读，Codex 解码器解码
  Host-->>UI: 消息、工具调用、提问
  UI->>Host: 发消息
  Host->>CLI: 写入终端

  UI->>Host: 在聊天中继续
  Host->>CLI: 结束终端里的 TRAE
  Host->>ACP: 启动并加载同一会话编号
  ACP->>Rec: 续写
  ACP-->>UI: 历史回放与后续回复

  UI->>Host: 在终端中继续
  Host->>ACP: 关闭会话
  Host->>CLI: 以分叉命令启动
```

读图重点：三条链路都落在同一份会话记录上；接管和切回都是「先停一侧再开另一侧」；所有读写发生在主机上。验收关注：状态事件到达后侧栏状态变化、聊天视图内容与终端一致、接管前后对话连续。

用户动线：

```mermaid
flowchart TD
  a[在工作区新建标签] --> b{选哪种}
  b -- TRAE 终端 --> c[终端里干活]
  b -- TRAE 聊天 --> d[聊天里干活]
  c --> e[侧栏看到忙 / 空闲 / 等你]
  c --> f[切到聊天视图看和回复]
  f --> c
  c --> g[在聊天中继续]
  g --> d
  d --> h[在终端中继续]
  h --> c
  c --> i[关闭或重启 Orca]
  d --> i
  i --> j[重新打开，回到原会话]
  k[会话历史] --> l{在哪继续}
  l --> c
  l --> d
  d --> m{未登录或版本过低}
  m --> n[看到登录或升级引导]
```

## 7. 方案设计

### 7.1 终端启动校正（对应功能：启动权限信任与 MCP）

把现有启动配置按 0.221.0 改对：无界面命令判断从 `-p` 改为 `exec` 子命令；提示词注入沿用现有写法；粘贴就绪改用 TRAE 主动发出的 OSC 7501 空闲信号（`app=traecli`），因为它的输入框提示符与 Codex 不同，Codex 的就绪判断对它不命中；权限参数补上 `--permission-mode`、`--sandbox`、`--ask-for-approval` 三组，与 Codex 的设置项一一对应。

### 7.2 状态事件（对应功能：实时状态）

安装器负责在 `$TRAECLI_HOME/hooks.json`（默认 `~/.trae/cli/hooks.json`）里增删 Orca 自己的条目，订阅 SessionStart、UserPromptSubmit、PreToolUse、PostToolUse、PermissionRequest、Notification、Stop、SessionEnd。每条执行一个 Orca 写入的上报脚本，脚本把载荷发到主机上 Orca 状态服务的 TRAE 地址。

- 只动 Orca 自己的条目，按脚本路径识别；其余条目原样保留。写入用临时文件加改名。
- 安装、刷新、卸载、状态查询接进现有的四张表，设置页自动出现 TRAE 一行。
- 状态服务收到后，调 Codex 的事件解析，把 agent 类型标成 trae，再走现成的状态流。会话编号和记录路径从载荷里取，并进 Codex 的取值分支。
- 远程安装走现成的远程 hooks.json 写入，目录是主机上的 TRAE 配置目录。

事件信任：TRAE 不执行未信任的钩子，交互界面还会弹「Hooks need review」挡住输入框。安装器在写钩子的同时，往 `$TRAE_HOME/traecli.toml` 写入每个 Orca 条目的信任记录（键是钩子文件路径、事件名、组和条目序号，值是条目内容的 sha256），卸载时一并删除；toml 里其他内容逐字保留。做法与 Codex 的钩子信任相同。

本机写入顺序与 Codex 一致：

- 安装先写信任再写 `hooks.json`；`hooks.json` 写失败时收回本次写入、且仍保持 Orca 写入原样的信任记录，信任写不进去（例如用户用内联表写了 `hooks.state`）时不发布钩子。
- 卸载先写 `hooks.json` 再删信任；Orca 的信任记录按 Orca 命令的哈希认领，卸载中途失败后重试也能清掉，用户自己的记录不动。
- 写 `hooks.json` 时校验读到的内容没被别人改过，改过就按最新内容重算，最多三次。
- 用户自己的组（包括空组）只要不含 Orca 的命令就原样保留，文件按统一缩进重写，与 Codex 一致。

### 7.3 恢复与分叉（对应功能：会话恢复与分叉）

在恢复名单、恢复命令、分叉命令里登记 `trae`，命令分别是 `traecli resume 编号` 和 `traecli fork 编号`。新增一个主机能力声明，客户端只对声明了它的主机提供 TRAE 恢复；没有声明的旧主机按普通新会话打开并显示原因，走现成的「恢复不可用」提示。

### 7.4 聊天与 Bots（对应功能：TRAE 聊天、Bot 使用 TRAE）

新增一条聊天启动配置：

- 程序 `traecli`，参数 `acp serve`，最低版本 0.221.0。
- 登录命令 `traecli login`；未登录时走现成的登录引导。认证方式不在配置里指定，用主机上已有的登录态（实测不需要显式认证）。
- 模型列表从会话返回值里取；权限模式映射到协议返回的四种模式。
- 开启压缩、技能目录、agent 自己配置的 MCP、系统提示透传、优先用会话恢复。
- 会话历史与导入字段见 7.5。
- 方言先只处理认证错误识别；实测中发现的协议差异再加。

Bots 名单登记 `trae`；旧版本客户端读到不认识的 agent 的处理沿用现成名单。聊天关闭时按进程号结束服务进程（调研实测它不会自行退出）。

### 7.5 终端会话与聊天互切（对应功能：终端与聊天互切）

接管：在「可接管成聊天」的名单里登记 `trae`，启动配置提供会话记录导入。导入用目录型导入，按会话编号在 TRAE 的会话目录里定位文件。接管前先结束终端里的 TRAE，再让聊天服务加载同一个会话编号。

切回：登记分叉命令后，「在终端中继续」的按钮和菜单自动出现，用分叉命令在新终端标签里打开，聊天侧先关闭会话。

「先停一侧再开另一侧」对应需求重点异常表里的「同一段会话同时在终端和聊天里打开」，该项状态为待确认，评审时请一并确认。

### 7.6 就地聊天视图（对应功能：就地聊天视图）

在支持表里加 `trae`，并把它的记录格式映射到 codex。映射后解码、轮次判断、提问逐步选择、审批按键都自动沿用 Codex 的。

文件定位：状态事件给的记录路径优先，这是主路径。只有会话编号没有路径时，在 TRAE 的会话目录下按编号找，不落到 Codex 的目录里。

SSH：读记录的是主机，走与 Codex 相同的主机读取；支持表里不把 trae 列为「只能本机读」。

### 7.7 会话历史（对应功能：会话历史）

在会话历史的 agent 名单、来源表、解析分支和 7 张穷尽表里登记 `trae`。来源是 TRAE 的会话目录，文件扩展名与 Codex 相同。解析复用 Codex 的会话文件解析，给它传入 agent 名。继续会话的命令登记为恢复命令。

### 7.8 MCP、目录信任（对应功能：启动权限信任与 MCP）

- MCP 读取：登记配置位置为 TRAE 的 `traecli.toml`，方言用 codex-toml。
- MCP 注入终端：用 Codex 的适配器，改程序名，版本门槛换成 0.221.0。WSL 终端同 Codex，用 stdio 服务器的 `env_vars` 转发 `WSL_INTEROP`、`WSL_DISTRO_NAME`（0.221.0 已实测接受该字段）。
- 目录信任：登记后调写 Codex 信任的函数，传入 TRAE 的配置文件路径。

### 7.9 交接、编排、提交信息生成（对应功能：交接编排与提交信息）

- 交接：状态事件带了记录路径后，交接内容自动引用路径，不需要改交接代码。
- 编排：分组寻址名单登记 `trae`。
- 提交信息生成：新增一条配置，用 `traecli exec`，模型列表来自 `traecli models --json`。

### 7.10 手机（对应功能：手机端）

手机的 agent 列表复用共享表，自动跟随。12 处只对 Codex 生效的判断逐项看：属于「按记录格式」的（发消息、回答提问）改成读映射后的格式；属于 Codex 账号、用量的不动。

## 8. 接口、数据与状态

不新增对外接口。新增的数据只有两项：

- 主机能力声明 `agent-session.trae-resume.v1`，主机在能力列表里发布，客户端据此决定是否提供恢复。
- 状态服务的 TRAE 上报地址，只在主机本地回环上监听，与其他 agent 的上报地址同一个服务。

归属（「主机」指工作区所在的机器，本机场景下就是本机）：

| 对象                                        | 归属                 | 说明                                                                                                                        |
| ------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| TRAE 配置目录、`hooks.json`、`traecli.toml` | 主机                 | 安装器、MCP 读取、信任写入都在主机上执行                                                                                    |
| 上报脚本                                    | 主机                 | Orca 写入主机上的 Orca 数据目录                                                                                             |
| 状态服务的回环端口                          | 主机                 | 脚本只连本机回环                                                                                                            |
| 会话记录与会话索引                          | 主机                 | 就地视图、会话历史、导入都由主机读                                                                                          |
| 聊天协议服务进程                            | 主机                 | 用主机上的登录态和环境变量                                                                                                  |
| `TRAE_HOME`、`TRAECLI_HOME`                 | 主机                 | 主机上设置了就按它定位配置目录；只写在登录 shell profile 里的，orcad 装钩子前先采纳（与 `GROK_HOME`、`KIRO_HOME` 同一机制） |
| 恢复能力声明                                | 主机发布，客户端读取 |                                                                                                                             |
| 标题识别、通知                              | 客户端               |                                                                                                                             |

## 9. 错误、重试、恢复与降级

通用异常（主机失联、请求失败、进程启动失败）沿用现有的统一处理：状态用 live、unverifiable、exited 三种结论，读取跟随共享连接层的可达性判断，功能自己不重试。新代码通过现成的状态服务和聊天运行时接入，不另写错误处理。

重点异常按需求表的场景名：

- **用户的 TRAE 配置里已有自己的状态上报项**：见 7.2 的增删规则。
- **TRAE CLI 版本低于 0.221.0**：启动配置的最低版本检查，聊天和接管不可用并提示升级；终端启动不受影响。
- **未登录**：方言识别认证错误，转成现成的登录引导。
- **同一段会话同时在终端和聊天里打开**：见 7.5。
- **早期版本写的会话记录缺工具调用**：解码器对不认识的行返回空，不报错；不补解析。
- **聊天服务进程在连接断开后不退出**：关闭聊天时按进程号结束。

## 10. 监控、风险与测试关联

前置验证（2026-12-11 已完成，结论已并入 7.1、7.2 与调研第 2 节）：钩子需要信任且可预写；0.221.0 带工具调用的会话能被 Codex 解码器完整解出；终端界面的就绪信号与 Codex 不同、审批与中断按键相同；`hooks.json` 在 `$TRAECLI_HOME` 下。提问选择器的按键未实测，真机验证时确认。

风险：

| 风险                        | 影响                                    | 应对                                                                       |
| --------------------------- | --------------------------------------- | -------------------------------------------------------------------------- |
| 同步上游时接缝冲突          | 每次同步要手工对 40 到 60 个登记点      | 每处只加一行，冲突易解；接缝全部登记，门禁能发现丢失                       |
| 上游合入某个 TRAE 改动      | 登记重复或语义不一致                    | 新模块目录用 fork 专有名；合入后以上游登记为准，删掉 fork 的重复行         |
| TRAE CLI 后续版本改记录格式 | 聊天视图缺内容                          | 映射在一处，届时改成独立解码器只动一个文件                                 |
| Codex 专属判断改成家族判断  | 上游再加只认 Codex 的判断时 TRAE 会漏掉 | 判断函数集中在一处，改动文件都登记为接缝；同步上游时搜新增的 `=== 'codex'` |

监控：沿用现有的 agent 状态遥测和 hook 安装遥测，`trae` 加入枚举后自动带上。

测试：需要提交的单元测试只有三类，都属于「静默回归代价高」的逻辑：安装器对已有 hooks.json 和 traecli.toml 的增删往返（含信任哈希）；TRAE 会话文件定位不落到 Codex 目录；恢复和分叉命令的生成。其余靠真实应用验证：本机一轮，本机 2222 端口的 SSH 主机一轮，用例在测试阶段写入 `tests/cases/`。

## 11. 开发环境约定

| 项           | 约定                                                                                                                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 需求单       | Fartown/orca#259                                                                                                                                                                    |
| 分支         | `feat/trae-agent-parity`，从 `fork/integration` 切出，在主工作目录里开发                                                                                                            |
| 合入         | 向 `fork/integration` 提 PR，描述里写 `Fixes #编号`，标题 `feat(trae-agent-parity): …`                                                                                              |
| 功能登记     | `config/fork-features.jsonc` 新增 `trae-agent-parity`；`config/architecture-policies.jsonc` 新增它的工作区范围策略并把接缝加入 `fork-integration-scope`                             |
| 本地检查     | `pnpm check:changed`、`pnpm check:fork-features`、`pnpm check:fork-docs`、`pnpm check:architecture-policies`（基准用 `Fartown/main`）、三项本地化门禁；推送前按 `pr.yml` 跑静态分析 |
| 真实应用验证 | 隔离实例，`ORCA_BACKGROUND_LAUNCH=1`，CDP 截图；SSH 用本机 2222 端口的 sshd；TRAE 的配置目录用临时目录隔离，不碰真实配置                                                            |
| 验证产物     | `.docs/trae-agent-parity-ui-validation/日期/`                                                                                                                                       |
| 可改的配置   | 仅仓库内文件；不改用户真实的 TRAE 配置                                                                                                                                              |
| 仓外依赖     | TRAE CLI 0.221.0 及以上，由用户自行安装                                                                                                                                             |
| 公开仓库约束 | 只按公开发行的 TRAE CLI 行为实现；不提交非公开的地址、登录方式和模型名                                                                                                              |
| 回滚         | 回退合入的 PR；已安装的状态上报条目由卸载流程清除                                                                                                                                   |

## 12. 子方案

无。别的 fork 功能里对 TRAE 的适配（Goal、会话命名、聊天视图恢复、手机续聊）各开一个 PR，在各自功能的 journal 里记录。

## 13. 变更记录

- 2026-12-11：初稿。
- 2026-12-11：并入前置验证结论：`hooks.json` 位置、钩子信任记录、按 OSC 7501 判断输入框就绪。
- 2026-12-13：用户决定 Codex 专属状态判断完全对齐，改上游逻辑；四项适配各开一个 PR。
- 2026-12-13：按独立评审对齐 Codex：钩子脚本加 Claude 后台任务守卫；本机安装先写信任、失败回滚；卸载按哈希清理信任；保留用户空组；写 `hooks.json` 前校验并发修改；WSL 终端注入 MCP；orcad 采纳登录 shell 里的 TRAE 目录变量。

## 附录 A：复用候选

| 候选                           | 路径                                                                         | 结论                                              |
| ------------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------------- |
| Codex 状态事件安装器           | `src/main/codex/hooks/installation/`                                         | 不复用：`~/.codex`、`codex-hook.sh`、agent 名写死 |
| Droid 状态事件安装器           | `src/main/droid/hook-service.ts`                                             | 作结构参照                                        |
| 通用安装件                     | `src/main/agent-hooks/installation/`                                         | 直接复用                                          |
| Claude 式安装器                | `src/main/qoder/hook-service.ts` 的传参用法                                  | 不适用：写的是 Claude 格式的 settings.json        |
| Codex 事件解析                 | `src/shared/agent-hook-listener/providers/codex/`                            | 复用，加 agent 名参数                             |
| qwen-code 的借用写法           | `src/shared/agent-hook-listener/provider-dispatch.ts`                        | 先例                                              |
| Codex 解码器                   | `src/main/native-chat/transcript-decoding/transcript-line-decoders-codex.ts` | 直接复用，靠映射                                  |
| openclaude 的映射              | `src/shared/native-chat/native-chat-agent-support.ts`                        | 先例                                              |
| Codex 记录定位                 | `src/main/native-chat/session-file-resolver.ts`                              | 复用按编号定位，传入 TRAE 目录                    |
| Codex 会话文件解析             | `src/main/ai-vault/parsing/` 下的 Codex 解析                                 | 复用，加 agent 名参数                             |
| 最简聊天启动配置               | `src/main/qoder-cn/qoder-cn-acp-launch-spec.ts`                              | 结构参照                                          |
| 带导入和权限模式的聊天启动配置 | Droid、Kimi 的启动配置                                                       | 结构参照                                          |
| Codex 聊天适配器               | `src/main/runtime/agent-session/installation/`                               | 不复用：接 app-server，写死 Codex 目录            |
| 上游 TRAE 聊天改动             | stablyai/orca#63078                                                          | 作底座                                            |
| 上游 TRAE 历史与接管改动       | stablyai/orca#59294                                                          | 移植相关部分                                      |
| Codex 信任写入                 | `src/main/agent-launch/trust/agent-trust-presets.ts`                         | 直接复用，传配置文件路径                          |
| Codex 终端 MCP 适配器          | `src/main/mcp-servers/terminal/terminal-mcp-adapters.ts`                     | 复用，改程序名与版本门槛                          |

## 附录 B：仓库改动明细

功能目录（`[新增]`）：

```text
src/main/trae-agent/
├── trae-home-paths.ts              配置目录、会话目录定位（TRAE_HOME、TRAECLI_HOME）
├── hooks/
│   ├── trae-hook-service.ts        状态事件安装器（本机与 WSL 走 SFTP 适配的远端写入）
│   ├── trae-hooks-plan.ts          hooks.json 增删计划，保留用户条目和空组
│   ├── trae-hook-definition.ts     事件清单与命令形式
│   ├── trae-hook-script.ts         上报脚本（tmux 捕获、Claude 后台任务守卫）
│   ├── trae-nested-hook-guard.ts   嵌套运行时不顶替外层面板
│   └── trae-hook-trust-write.ts    traecli.toml 信任写入与回滚
├── acp/
│   ├── trae-acp-launch-spec.ts     聊天启动配置、模型发现、权限模式
│   └── trae-acp-dialect.ts         聊天方言（未登录识别）
├── trae-session-file-lookup.ts     按会话编号定位记录文件
├── trae-session-history-source.ts  会话历史扫描来源
├── trae-session-history-parser.ts  复用 Codex 解析并标成 TRAE，含增量续读
├── trae-transcript-import.ts       聊天接管时导入记录
└── trae-terminal-mcp-adapter.ts    终端 MCP 注入
src/shared/trae-agent/
├── codex-family.ts                 Codex 家族判断（codex 或 trae）与同 agent 连续性
├── codex-family-pane-owner.ts      server-cleanup 的包装
├── trae-tui-agent-config.ts        启动目录登记
├── trae-headless-command.ts        无界面命令
├── trae-launch-option-names.ts     启动参数名
├── trae-resume-capability.ts       恢复能力声明
├── trae-session-stamp-env.ts       会话标记环境变量
├── trae-hook-events.ts             事件归一化（委托 Codex）
├── trae-slash-commands.ts          斜杠命令
├── trae-composer-ready-scanner.ts  输入框就绪判断（OSC 7501）
└── trae-commit-message-spec.ts     提交信息生成配置
```

接缝（`[修改]`，每处一行登记，另注明的除外）：

| 能力         | 文件                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 启动         | `src/shared/agent-launch/catalog/tui-agent-config.ts`、`src/shared/agent-status/process/agent-headless-command.ts`、`src/shared/agent-launch/permissions/tui-agent-permissions.ts`、`agent-permission-args.ts`                                                                                                                                                                       |
| 状态事件     | `src/shared/agent-hook-listener/configuration/agent-hook-types.ts`、`transport/agent-hook-relay.ts`、`source-routing.ts`、`provider-dispatch.ts`、`provider-event-routing.ts`、`src/main/agent-hooks/installation/managed-agent-hook-registry.ts`、`remote-managed-hook-installers.ts`；`providers/codex/` 下两处加 agent 名参数                                                     |
| 恢复         | `src/shared/agent-session/lifecycle/agent-session-resume.ts`、`src/shared/agent-launch/startup/agent-resume-argv.ts`、`src/renderer/src/runtime/hosted-terminals/creation/agent-launch/agent-resume-host-authority-capability.ts`、`src/shared/agent-session/lifecycle/resume/agent-session-resume-runtime-capabilities.ts`、`src/shared/ai-vault/resume/ai-vault-resume-command.ts` |
| 聊天         | `src/main/acp/launch/acp-launch-registry.ts`、`src/shared/agent-launch/permissions/agent-chat-permission-support.ts`、`src/shared/agent-session/lifecycle/launch/agent-session-setup-commands.ts`、`src/shared/native-chat/input/commands/native-chat-agent-profiles.ts`、`src/main/skills/discovery/skill-discovery-sources.ts`                                                     |
| Bots         | `src/shared/bots/bot-agents.ts`、`bot-skill-projects.ts`、`src/cli/bots/bot-tools.ts`                                                                                                                                                                                                                                                                                                |
| 接管         | `src/shared/agent-session/view/structured-agent-cli-conversation-adoption.ts`、`src/main/native-chat/conversation-adoption/structured-agent-cli-conversations.ts`                                                                                                                                                                                                                    |
| 就地聊天视图 | `src/shared/native-chat/native-chat-agent-support.ts`、`src/main/native-chat/session-file-resolver.ts`、`src/shared/native-chat/input/commands/native-chat-slash-commands.ts`、`src/shared/native-chat/input/composer/agent-image-paste.ts`                                                                                                                                          |
| 会话历史     | `src/shared/ai-vault/contracts/ai-vault-types.ts`、`src/main/ai-vault/discovery/session-scanner-agent-sources.ts`、`src/main/ai-vault/parsing/session-scanner-agent-parser.ts`（Codex 解析加 agent 名参数）及调研第 4 节列出的 7 张穷尽表                                                                                                                                            |
| MCP          | `src/shared/mcp-servers/mcp-servers.ts`、`src/main/mcp-servers/agent-configs/agent-mcp-config-locations.ts`、`src/main/mcp-servers/terminal/terminal-mcp-adapters.ts`                                                                                                                                                                                                                |
| 信任         | `src/shared/agent-launch/catalog/tui-agent-config-types.ts`、`src/main/agent-launch/trust/execution-host-workspace-trust.ts`                                                                                                                                                                                                                                                         |
| 提交信息     | `src/shared/source-control/ai/generation/commit-message-agent-specs-primary.ts`                                                                                                                                                                                                                                                                                                      |
| 编排         | `src/main/runtime/orchestration/addressing/groups/group-addressing.ts`                                                                                                                                                                                                                                                                                                               |
| 手机         | `mobile/src/session/native-chat/` 下按记录格式判断的两处                                                                                                                                                                                                                                                                                                                             |
| 登记与门禁   | `config/fork-features.jsonc`、`config/architecture-policies.jsonc`、`.gitignore`                                                                                                                                                                                                                                                                                                     |

本地化：没有新增界面文案。设置页的状态上报行、登录与升级引导沿用各 agent 共用的文案，TRAE 只提供名称。

状态判断对齐 Codex 改动的上游文件逐个列在附录 C；这些文件也都登记为接缝。另有几处同类改动：发送确认（`agent-prompt-submission-verification.ts` 与 `runtime-terminal-send-contract.ts`，编排派发给 TRAE 的提示词按回合开始的钩子确认送达）、会话历史增量续读（`session-resume-state-factories.ts`）、手机端选择器命令（`use-mobile-native-chat-message-send.ts`）。

## 附录 C：状态判断对齐 Codex 的改动

做法：新增 `src/shared/trae-agent/codex-family.ts`，`isCodexFamilyAgent` 对 codex 和 trae 为真；跨行连续性用 `sameCodexFamilyAgent`，codex 行和 trae 行永远不当成同一会话；共享的 Codex 构造函数产出的行一律标 codex，到达 TRAE 面板的路径都在调用方改回 trae。读 rollout 只用钩子载荷里的 `transcript_path` 及其同级文件，不新增 `CODEX_HOME` 或 `~/.codex` 的路径假设。

本机、SSH、WSL：本机是桌面主进程的钩子服务加共享 listener；SSH 主机上 orcad 跑同一份代码，在执行主机上判状态，桌面只收结果；WSL 的 guest relay 用同一份共享 listener。

「观察方法」一列给真机验收用：同一操作在 Codex 面板和 TRAE 面板各做一遍，两边表现应一致。

### 共享 hook listener（本机、SSH 主机、WSL guest）

| 位置                                                                             | 原来只认 codex 的行为                                                                       | TRAE 现在怎么走                                                                   | 观察方法                                                        |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `src/shared/agent-hook-listener/provider-dispatch.ts`                            | 只有 codex 识别并丢弃 `/side` 侧线程、隐藏线程的钩子，只有 codex 把已结束回合的迟到事件改名 | TRAE 同样，只和 trae 行比对；`case 'trae'` 把原始事件名传给 `normalizeCodexEvent` | 回合结束后 TRAE 面板不被迟到的工具钩子拉回「工作中」            |
| `providers/codex/codex-ephemeral-threads.ts`                                     | 判断面板里是不是另一个线程只看 codex 行                                                     | 只看同一 agent 的行                                                               | 同一面板先跑 Codex 退出再跑 TRAE，TRAE 的 SessionStart 正常接管 |
| `normalization/normalize-hook-payload.ts`、`state/agent-hook-turn-end-timing.ts` | 只有 codex 行带原生 `turn_id`、按它认回合结束                                               | TRAE 同样                                                                         | 完成通知在 TRAE 上只出一次                                      |
| `state/agent-hook-cancel-verdict-latch.ts`                                       | 取消判定只锁 claude 和 codex                                                                | TRAE 也锁                                                                         | TRAE 回合中按 Esc 打断，状态不被后续钩子翻回                    |
| `transcript-poll-policy.ts`                                                      | 只有 codex 在 Stop 后轮询、监视 rollout                                                     | TRAE 同样                                                                         | TRAE 子代理结束后面板才变完成                                   |
| `pane-provider-session.ts`                                                       | 只有 codex 子代理钩子不覆盖根会话、保留根 cwd 和模型                                        | TRAE 同样                                                                         | TRAE 子代理工作期间，面板会话 id、cwd、模型不跳                 |
| `providers/codex/codex-session-start.ts`                                         | 只有 codex 做会话开始对账，产出行写死 codex                                                 | TRAE 同样，只和 trae 行比，产出行保持 trae                                        | TRAE `/compact` 后面板不变成新会话                              |
| `providers/codex/codex-state.ts`                                                 | 远端行只和 codex 前一行续接                                                                 | 只和同一 agent 的前一行续接                                                       | SSH 主机上的 TRAE 面板子代理名单稳定                            |
| `providers/codex/codex-transcript-poll.ts`、`codex-question-skip.ts`             | 轮询和跳过问题后产出的行标 codex                                                            | 按原行的 agent 标注                                                               | TRAE 面板图标和恢复命令始终是 TRAE                              |

### 主进程钩子服务（本机桌面与 SSH 主机的 orcad）

| 位置                                                                   | 原来只认 codex 的行为                               | TRAE 现在怎么走           | 观察方法                                                     |
| ---------------------------------------------------------------------- | --------------------------------------------------- | ------------------------- | ------------------------------------------------------------ |
| `src/main/agent-hooks/server/server-codex-question-skip.ts`            | 只有 codex 能用跳过键跳过异步问题                   | TRAE 同样                 | 本机和 SSH 各测一次：跳过后面板回到「工作中」，图标仍是 TRAE |
| `server-foreign-turn-hook.ts`                                          | 只有 codex 的侧线程钩子被当外来回合                 | TRAE 同样，只和 trae 行比 | 同 `/side`                                                   |
| `server-hook-transcript-prefetch.ts`、`server-ingest-normalization.ts` | 只有 codex 在主线程外预读 rollout、补投后重新挂轮询 | TRAE 同样                 | 长 TRAE 会话界面不卡；Orca 关闭期间的钩子补投后面板能变完成  |
| `server-hydration.ts`                                                  | 重启后只为 codex 行重建状态                         | TRAE 同样                 | TRAE 回合中重启 Orca，子代理名单还在                         |
| `server-relay-sessions.ts`                                             | 只有 codex 中继行带子代理名单归属                   | TRAE 同样                 | SSH 断开重连后 TRAE 面板没有幽灵子代理                       |
| `server-row-ownership.ts`                                              | 只有 codex 的「等待」行续期新鲜度                   | TRAE 同样                 | TRAE 异步问题挂起很久，手机端仍显示「等待」                  |
| `server-status-application.ts`                                         | 只有 codex 的无提示 SessionStart 不开新回合         | TRAE 同样                 | 启动或恢复后回合计时不从启动算                               |
| `server-status-retries.ts`                                             | rollout 轮询一律按 codex 安排                       | 按原行的 agent 安排       | 同轮询                                                       |
| `server-status-update.ts`                                              | 取消锁住的行只对 codex 标记主回合已中断             | TRAE 同样                 | 同 Esc 打断                                                  |
| `server-cleanup.ts`（经 `codex-family-pane-owner.ts`）                 | 清理主机的行时只清 codex 的状态                     | TRAE 同样                 | SSH 主机断开清理后再连，不残留子代理                         |

### 状态生命周期、运行时与渲染进程

| 位置                                                                                                          | 原来只认 codex 的行为                         | TRAE 现在怎么走           | 观察方法                                                  |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------- | --------------------------------------------------------- |
| `src/shared/agent-status/lifecycle/agent-stop-hook-continuation.ts`                                           | 只有 claude、codex 认 `stop_hook_active` 续跑 | TRAE 同样                 | 让 TRAE 续跑的 Stop 钩子不会在中间闪「完成」              |
| `agent-interrupt-intent.ts`                                                                                   | Ctrl-C、Esc 只对 codex 等不算中断             | TRAE 同 Codex             | 选中文本按 Ctrl-C 复制、`/permissions` 后按 Esc，不判中断 |
| `src/main/runtime/session-lifecycle/projection/runtime-mobile-agent-status-evidence.ts`                       | 只有 codex 的钩子压过标题的「空闲」           | TRAE 同样                 | 手机端在 TRAE 回合中始终显示「工作中」                    |
| `src/main/runtime/terminal/input/terminal-agent-status-and-submission.ts`                                     | 标题清回目录名时前台是 codex 才判空闲         | traecli 同样              | 回合结束后不被误判成 agent 已退出                         |
| `src/renderer/src/components/terminal-pane/agent-status/input-inference/agent-question-answered-inference.ts` | 只有 codex 的跳过键被识别                     | TRAE 同样                 | 同跳过异步问题                                            |
| `src/renderer/src/store/slices/agent-status/live-status/agent-status-live-entry-timing.ts`                    | 只有 codex 行沿用上一行的回合计时             | TRAE 同样，只沿用 trae 行 | 回合计时不在每个钩子后归零                                |

### WSL guest relay

| 位置                                                                     | 原来只认 codex 的行为                   | TRAE 现在怎么走 |
| ------------------------------------------------------------------------ | --------------------------------------- | --------------- |
| `src/wsl-guest/agent-hooks/status/agent-hook-provider-normalization.ts`  | 只有 codex 子代理钩子保留根上下文       | TRAE 同样       |
| `src/wsl-guest/agent-hooks/results/agent-hook-result-retry-scheduler.ts` | 只有 codex 在 guest 里安排 rollout 轮询 | TRAE 同样       |

### 刻意保留只认 codex 的地方

| 位置                                                                                    | 为什么不改                                                                                               |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `codex-turn-transcript.ts` 的 `limit_id !== 'codex'`                                    | rollout 里用量额度的 id，不是 agent 类型                                                                 |
| `codex-events.ts` 传给 `extractToolFields`、`isNewTurnEvent` 的 `'codex'`               | 这两个函数对 trae 的分支和 codex 相同                                                                    |
| `codex-events.ts` 的 `agentType: 'codex'`                                               | 共享构造函数的默认标注，到达 TRAE 面板的路径都在调用方改回 trae                                          |
| `wsl-hook-fs-adapter.ts` 排除 codex                                                     | Codex 重定向的 `CODEX_HOME` 走它自己的写入器；TRAE 走注册的远端安装器                                    |
| `hook-post-command.ts` 的 tmux 标记                                                     | 只加在 curl 命令上；TRAE 的 tmux 捕获在自己的脚本里                                                      |
| `codex-notice-terminal-status.ts`                                                       | 匹配 Codex 后端的提示文本，TRAE 后端报错文本未核实                                                       |
| `trust-dialog-status-observer.ts`                                                       | TRAE 的目录信任由 Orca 预先写入 `traecli.toml`，不出信任弹窗                                             |
| `synthetic-agent-title.ts`                                                              | 终端标题展示，不是状态判断                                                                               |
| `statusless-agent-mail-readiness.ts`                                                    | 靠读屏幕判断空闲，TRAE 没有对应的屏幕规则，加进名单只会一直轮询；要先补规则并在真机上核对                |
| `quoted-text-fence.ts` 的 `$` 转义                                                      | Codex 用 `$name` 选技能，TRAE 用 `/name`，引用文字里的 `$` 不会误触发                                    |
| `terminal-reply-file-links.ts`                                                          | 识别 Codex 全屏记录里带下划线的文件名，TRAE 的显示样式未核实                                             |
| `expiresAgentModelListing`                                                              | 按 Codex 账号切换让模型列表过期；TRAE 改看 `traecli.toml` 和 `auth.json` 是否变化                        |
| 会话记录清理、解析缓存修复                                                              | 清理会删文件，只对 claude、codex 开放；缓存修复只处理旧版 Codex 写错的行                                 |
| Codex 账号切换、用量额度、结构化会话、编排 worker                                       | TRAE 没有对应能力，聊天走 ACP 不走 Codex app-server                                                      |
| 设置页 MCP 问题检查（桌面 `mcp-servers-client.ts`、手机 `MobileNativeChatMcpTray.tsx`） | 主机只实现了 Claude Code 和 Codex 两种检查，其余 agent（含 TRAE）都用 Claude Code 的结果，桌面和手机一致 |
