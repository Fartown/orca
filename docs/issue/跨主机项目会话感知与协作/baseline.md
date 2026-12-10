# 基线：跨主机项目会话感知与协作

已提取到：2026-12-10 13:52:43 · 来源：需求目录记录（requirements/跨主机项目会话感知与协作.md、journal.md、solutions/单向NAT项目会话协作协议.md）、会话记录（user-messages.txt + 2026-12-05 07:23 对话确认）

## 需求条目

- R1 通过 Orca CLI 暴露同名项目在多台主机上的分布及所有正在进行的会话，并支持跨主机协作沟通，例如 Mini 上的会话 A 与 Dbox 上的会话 B 互通信息（会话 2026-11-28：“现在一个同名项目下有多个主机，Orca 有什么接口暴露出来这个信息吗？我希望之后能够让 Agent 通过 Orca 的 CLI 感知当前项目下的所有在进行的会话。尤其是跨主机协作，比如说 Agent 在 Mini 上做 A，在 Dbox 上做 B，然后能够把 A 会话的信息和 B 会话的信息进行沟通。现在的一些通信应该不支持跨主机吧？”）
- R2 跨主机同项目分布与活跃会话查询接口：提供统一的 `orca project sessions` CLI 命令（复用各主机既有只读 RPC，阶段 1 不新增主进程 RPC），覆盖 `local`、`ssh:*`、WSL 及本机 `orca-environments.json` 中已配对的全部远端 `runtime:*` 服务器（不得因本地 store 缺少 session partition 漏主机），兼容 Git Worktree 与 Folder Workspace（含合成 `folder-workspace:<groupId>`），返回稳定主机归属（`hostId`、`hostLabel`、`environmentName`）、工作区信息、会话句柄（`address` / `orcaSessionId`）、真实状态（`working` / `blocked` / `waiting` / `done`）、最近摘要（支持 `--minimal` 隐藏）与调用方自身标记 `isSelf`；关联主机断联/离线/超时/预算耗尽时不阻塞在线主机返回，并明确标注不可达主机与原因（/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点）
- R3 跨主机项目归并口径：一级归并复用现有 `getProjectIdentityKey` 权威 `projectId`（支持 GitHub/GitLab/Bitbucket/自建 Git）；二级归并默认复用 `sidebar-project-merge` 侧栏同名项目合并规则并保护同主机多检出（`protectedCheckout`）与跨项目组隔离，同时提供互斥的 `--no-name-merge` 与 `--match-name-loose` 开关；每条主机与会话结果必须标注 `matchSource`（`anchor` / `project_id` / `sidebar_name_group` / `loose_name`），禁止仅用裸 `repoId` 或 `setup.id` 做索引（/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点）
- R4 跨主机可路由寻址与直连双向通信闭环（阶段 1）：每条会话计算 `reachableForMail`（缺地址或执行主机明确给出权威退出信号标 `false` 并给结构化原因；字段省略或失联态按 `livenessEvidence: 'unverifiable'` 保守放行；受外部 Run 托管的远端 Worker 阶段 1 标 `workerOwnership: 'unverified'`，投递时由目标机 `refuseLegacyAttachedRecipient` 权威拒绝并提示通过该 Task 协调者联系）；输出按执行端平台/shell 转义的可执行发信命令（远端配对主机带 `--on <environmentName|id> --to <address>`，重名或含特殊字符环境降级用 `environmentId`；本机与托管 `ssh:<id>` 不误加 `--on`）与只读查看命令（`--environment <environmentName|id>`，`--minimal` 时隐藏）；通信底层直接复用原生 Peer Mail（`orchestration send --on` 与 `orchestration reply`）实现 Mini ↔ Dbox 双向闭环，支持 B 无需反向配对即可回复并由 `PeerMailRelay` 拉回唤醒 A（/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点）
- R5 单向 NAT 下非发起方主动感知与反向协作（阶段 2，独立后续 PR）：保持 `server never dials back` 边界且零新 SQLite 库、零 Schema 变更，复用既有 `client-asks` / `paired-server-asks` 长轮询与 `peerMailReturn` 链路；仅允许用户在 Mini 桌面端设置页（`isPersonCaller`）显式开启对单台配对服务器的协作开关（存独立 `0600` sidecar `<userDataPath>/cross-host-session-grants.json`，CLI 仅保留只读查看；移动端授权页留作后续独立扩展）；Mini 侧出机前先按事件驱动项目交集缓存过滤再截断（失效/超 TTL 时 fail-closed），绝不泄露无关私有项目；入箱侧强制复核服务器授权与收件人项目交集，严格先落库后 ACK，撤权覆盖首信与既有会话 `client_reply`、结案在途非 Bot 队列且不误伤同配对 Bot；非 Bot `--on-client` 首信与 `reply` 续信均须校验 60s 监听租约；未授权/越界/已退出/受控 Worker 必须回传带机器可读原因码的结构化拒信并落库至 Dbox 发起方邮箱消息 `payload`；Mini 断联超 60s 租约时 Dbox 查询标注离线及 `lastSeenAt`，首信与续信均立即报错 offline 不滞留队列（/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点）
- R6 通用约束：配对主机清单读取须基于当前连接/运行时的 `userDataPath` 实现多 Profile 隔离；机器归属透明，不得把远端路径误当本机路径读写；`orca project sessions` 查询严格只读无副作用，不得自动唤醒休眠终端、不得隐式创建/修改 `peer_mail_conversations` 或改动侧栏状态（/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#7-业务规则）
- R7 阶段 2 同项目归并复用与目录重核边界：阶段 2 的“同项目”沿用阶段 1 与桌面侧栏的项目归并规则（权威项目身份与 `sidebar-project-merge` 默认同名分组），兼容无 Git remote 的同名目录与 Folder Workspace，并保持项目组继承、分组边界及受保护独立检出隔离；首信、续信与正文入箱/回传时均须按最新两端目录重算成员关系，仅当双端最终规范工作区对应持久根记录成员且仍同组时放行，目录不新鲜、刷新失败或分在不同组时拒绝发信与落库（/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点、/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/solutions/单向NAT项目会话协作协议.md#复用现有跨主机项目归并）
- R8 阶段 2 持久线程、普通 PTY 邮件与权限落库边界：项目会话 ID 使用 `projectconv_`（由稳定首信消息 ID 派生），两侧数据库会话行使用 `role='home'`、`environment_id=NULL` 隔离旧扫描；持久根绑定记录项目逻辑角色、真实配对路由与双方带主机归属的项目成员引用，正文投递无旧句柄回退路径；双端确认普通 PTY 能力后完整快照携带 `takesPtyMail`，普通 PTY 使用 `term_*` 邮箱地址，收发均核对当前执行主机、面板、进程代际和已有规范会话 ID，托管 Worker 使用自身投递链路；项目权限校验点与落库提交保持同一串行授权范围，Mini 异步解析目标后在实际写入前仅凭最终规范收件人重核授权代际和最新目录，不可沿用 `admits` 对原始别名的兜底；单条回信失败不阻塞同一配对的其他会话（/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/solutions/单向NAT项目会话协作协议.md#线程归属与旧版本隔离、#兼容性与验收）
- R9 阶段 2 授权代际、撤权水位与无连接出站约束：Mini 在 `cross-host-session-grants.json`、Dbox 在 `cross-host-session-revocations.json`（`0600` 原子写入）分别维护单调授权代际与撤权水位，非复用 `listenerToken` 绑定监听实例；全部项目请求走共享已认证连接的 `sharedReadyOnly` 分支（无就绪连接或连接换代直接返回不可用，绝不进入一次性连接、启动 WSL、重连、握手、退避或计入旧 Bot 保活，失联期间无独立拨号定时器），依托共享连接 `onReady` 恢复；撤权与普通 `leave` 分离、不误伤同配对 Bot，且按是否可能已派发分别结案为 `delivery_unverified` 或 `unauthorized`（/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/solutions/单向NAT项目会话协作协议.md#授权代际和撤权同步、#无连接时的出站行为）
- R10 阶段 2 协调者终端收发项目邮件与 Mini 回信即时唤醒优化（Issue `#232` 目标）：解决 2026-12-10 实测发现的两项边界问题——1) 当 Mini 或 Dbox 上某个普通 PTY / 原生 Chat 自己执行 `worker-start` 成为活跃 Run 协调者后，原生路由将其裸地址映射到 `run:<id>`，而 `readProjectMailRecipient` 校验 `recipient.to === to` 会拒收 `recipient_gone`；2) `project-reply-mail.ts` 当前仅唤醒 `PeerMailRelay`，未即时打断或旁路 `ProjectClientSessionRelay` 的 `REFRESH_MS(20s)` 休眠，导致极端情况回信需等下一刷新周期（/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#3-开发记录、会话 `2026-12-10 13:52:43`：“继续”）

## 已定决定

- D1 “你按流程写方案啊，为什么不按流程”（2026-11-28，会话 `9b9de4c4`）适用：需求澄清、调研与技术方案建档流程（须按项目标准流程沉淀到 `docs/issue/跨主机项目会话感知与协作/`）
- D2 “采用新增独立 `projectSessions.list` 与 `orca project sessions`”（2026-11-28，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录` 原决策 1，其中桌面端复用 `PairedServerRowsProducer.rawEntries()` 热缓存）适用：阶段 1 查询接口（其中 `PairedServerRowsProducer` 缓存底座已被 D5 取代；新增主进程 RPC `projectSessions.list` 与桌面端缓存层已被 D8、D9、D11、D12 取代，仅保留新增独立 `orca project sessions` CLI）
- D3 “采用授权 Mini Hub 目录推送 + 复用长轮询两跳中继”（2026-11-28，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录` 原决策 2，复用 `federation_relay_items`）适用：阶段 2 反向感知与两跳通信（已被 D6 演进，最终已被 D11 取代）
- D4 “改一版方案出来 定个终稿”（2026-12-04，会话 `9b9de4c4`；上文为：采用 `OnDemandServerWorktreeRows` 底座 + 先收口修订第一阶段、第二阶段另拆子方案并修订技术方案主稿）适用：技术方案一二阶段架构（关于主进程缓存底座与重型两跳子方案路径已被 D8、D9、D10、D11 取代）
- D5 “采用 `MobileDesktopRelayHosts` 按需缓存 + Headless `OrchestrationEnvironmentTransport(readyOnly)` 降级”（2026-12-04，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录` 原决策 3，弃用 dark switch 裁剪的 `PairedServerRowsProducer`）适用：阶段 1 缓存底座（已被 D8、D9、D11、D12 取代）
- D6 “两阶段解耦交付：先落地 Phase 1，Phase 2 以重构后的独立子方案后置单审实施”（2026-12-04，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录` 原决策 4，拆出 `solutions/项目协作hub与两跳中继子方案.md` 并提出私有 SQLite 库 `project-mesh.db`、独立 sidecar 授权、两跳状态机等）适用：阶段 1 与阶段 2 交付架构（其中独立子方案与私有库/两跳状态机实现路径已被 D11 取代；保留两阶段解耦交付与独立 sidecar 授权文件方向）
- D7 “让你给最终的方案，你给那些过程干嘛？我不关注你 review 改了啥呀，我只关注最终的方案，你在干嘛？写的什么玩意？”（2026-12-04，会话 `9b9de4c4`）适用：技术方案终稿文档与汇报内容（直接给出最终方案本身，不堆砌评审修改过程）
- D8 “host a 有 n 个对话 host a 现在的对话沟通什么的都做好，host b 本地也做好了，只需要加上 host a 和 b 的通信不就行了吗，现在本身 orcad 就可以 host 间通信，为啥你这这么复杂了呢”（2026-12-04，会话 `9b9de4c4`）适用：全部（整体架构收口简化：直接复用现有本地会话沟通与 `orcad` 跨主机通信能力，去掉不必要的新 RPC、缓存层与重型中继设计）
- D9 “思路没问题，但是要考虑全面，各种场景和情况”（2026-12-04，会话 `9b9de4c4`；上文为：纯 CLI 做跨 host 同项目会话发现，通信直接用现有的 `send --on` / `reply`，零新 RPC、零新表、零主进程改动；如果还要支持单向配对下 B 主动先找 A，再顺手把现有 `send --on-client` 放开支持普通会话句柄即可）适用：全部（确认精简技术路线，并要求全面覆盖各类主机拓扑、项目归并、会话形态与异常降级场景）
- D10 “写方案，写完 review”（2026-12-05，会话 `9b9de4c4`；上文为：阶段 1 纯 CLI + 阶段 2 轻量服务端增量零新库，复用 `send --on-client` 放开普通会话收信 + 内存态同项目会话摘要同步，补齐 Mini 在 NAT 后仅单向配对时 Dbox 主动发现并先联系 Mini，先将方案文档精简定稿）适用：全部（确认精简两阶段方案方向，并要求先定稿方案并完成评审）
- D11 “采用精简统一两阶段方案（阶段 1 纯 CLI + 阶段 2 轻量复用 `client-asks`）”（2026-12-05，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录` 原决策 5：阶段 1 零主进程改动覆盖全场景并衔接原生 Peer Mail；阶段 2 在既有 `client-asks` / `paired-server-asks` 通道上做 4 处轻量增量、零新库/零 Schema 变更；两跳中继列为范围外，旧 Hub 子方案标为 `superseded`）适用：全部（落地 D8、D9、D10）
- D12 “可以，代码先别写”（2026-12-05，会话 `9b9de4c4`；上文结合 02:12:45 提问及 `/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录` 原决策 6 指两项拍板：1. 阶段 1 保持纯 CLI、0 主进程改动、单次探测不重试并区分 `budget_exhausted`；2. 阶段 2 在桌面端设置页新增配对服务器协作开关，复用 `BotPairedServersWhoCanAsk` 模式与 `isPersonCaller`，CLI 仅保留只读 list，并按“桌面开关 + Mini 侧出机前交集过滤 + 收件人项目鉴权 + 异步入箱 ACK 提交点 + `client_reply` 撤权”单独修一版再开工，不卡着阶段 1 的交付；同时当前阶段暂不编写业务代码）适用：全部（阶段 1 边界、阶段 2 授权与安全设计边界、以及当前暂停编码）
- D13 “好”（2026-12-05 07:23，会话 `9b9de4c4`；上文为 3 项待定问题全部建议选 A：1. 同名项目默认归并口径选 A——默认沿用侧栏 `sidebar-project-merge` 同名合并，同时提供 `--no-name-merge` 和 `--match-name-loose`；2. 跨主机只读上下文默认权限选 A——默认返回 ≤500 字最近摘要和 `terminal read` / `agent read` 只读命令，提供 `--minimal` 隐藏；3. 两跳中继选 A——移出本需求，现阶段不做，互通网络下靠对称配对解决）适用：全部（正式确认上述 3 项默认口径与范围边界）
- D14 “可以继续”（2026-12-05 09:11，会话 `9b9de4c4`；上文为 2 项基线边界均建议选 A 并请示允许启动阶段 1 编码：1. 阶段 2 单向 `server never dials back` 下目录移除生效口径为在途请求即刻唤醒、Mini 收到新 `projectSetHash` 后零出站 + 稳态无变更不发摘要 + 两轮间隔空窗旧版本包由 Dbox 入口校验失配立即丢弃不落监听表并立回新版本；2. 阶段 1 严守纯 CLI 0 `src/main/` 改动，CLI 侧 `skipUsageRecord: true` 消除 `orca-environments.json` 写回、本功能自身零副作用，服务端既有只读 RPC 固有内部记账按既有行为保留；同时放行开始阶段 1 编码）适用：全部（解除 D12 暂缓编码限制，进入阶段 1 实现）
- D15 “提交一个分支 mr 提 issue 关联，只提交方案，并总结交接文档，我让别的做”（2026-12-05 18:53:37，会话 `9b9de4c4`；上文为 2026-12-05 阶段 1 `work-review` 报告产出的 22 条待修问题与下一步请示）适用：2026-12-05 当轮方案归档与交接流程（仅提交方案与交接文档的暂缓实施安排已被后续 `#198`/`#199` 落地及 D16 取代）
- D16 “都要做 你来接手这个”（2026-12-10 11:56:44，会话 `e2a28a99`；上文为：接手跨主机项目会话感知与协作全部收尾项——收敛关闭 PR #187、更新文档/journal/测试用例、补跑 2026-12-10 上游同步后的真机 SSH 与边界验收、清理旧 worktree/分支、提交收尾 PR）适用：跨主机项目会话感知与协作 2026-12-10 收尾交付（取代 D15 的仅交接方案安排）
- D17 “继续”（2026-12-10 13:52:43，会话 `e2a28a99`；上文为：顺带发现的两项后续可优化点——1. 协调者终端收信：当 Mini 上某个普通 PTY 自己执行 `worker-start` 成为活跃 Run 协调者后，原生路由会把其裸终端地址映射到 `run:<id>`，而 `readProjectMailRecipient` 校验 `recipient.to === to` 会拒收 `recipient_gone`；2. Mini 回信唤醒延迟：`project-reply-mail.ts` 当前唤醒 `PeerMailRelay`，未即时打断 `ProjectClientSessionRelay` 的 `REFRESH_MS(20s)` 休眠，极端情况回信需等下一刷新周期；并询问“如需我接着把 PR #229 合并（或在单独分支修复上面两项小优化），随时告诉我”）适用：PR #229 收尾及独立分支修复上述两项优化（Issue `#232`）

## 参考实现

- 既有只读 RPC 集合（`repo.list` / `project.list` / `projectHostSetup.list` / `projectGroup.list` / `worktree.ps` / `ssh.listTargetSummaries` / `status.get`，见 `/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#3-范围`） —— 照抄范围：全部行为；代码：必须复用；允许的差异：阶段 1 仅在纯 CLI 侧聚合调用，不新增主进程 RPC
- 项目身份与同名合并逻辑（`getProjectIdentityKey`、`sidebar-project-merge`，见 `/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点`） —— 照抄范围：全部行为（含 `protectedCheckout` 与跨项目组隔离保护）；代码：必须复用；允许的差异：支持互斥参数 `--no-name-merge` 与 `--match-name-loose` 并标注 `matchSource`
- 原生 Peer Mail 跨主机通信（`orchestration send --on`、`orchestration reply`、`PeerMailRelay`、`refuseLegacyAttachedRecipient`，见 `/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点`） —— 照抄范围：全部行为；代码：必须复用；允许的差异：无（不另造平行消息系统，不改 `orchestration.db` Schema）
- 反向长轮询与客户端发信通道（`client-asks` / `paired-server-asks`、`send --on-client`、`peerMailReturn`，见 `/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#5-需求点` 与 `journal.md#2-决策点记录`） —— 照抄范围：全部行为（保持 `server never dials back`）；代码：必须复用；允许的差异：阶段 2 扩展支持普通会话句柄与轻量内存态同项目摘要同步、60s 单监听租约、先落库后 ACK 及结构化拒信码
- 桌面端配对服务器授权开关模式（`BotPairedServersWhoCanAsk` 与 `isPersonCaller` 边界，见 `/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#2-决策点记录`） —— 照抄范围：全部行为与人机授权边界；代码：必须复用模式；允许的差异：阶段 2 授权存储落独立 `0600` sidecar 文件 `<userDataPath>/cross-host-session-grants.json`，CLI 仅保留只读 list
- 既有跨主机项目归并投影（`src/shared/project/host-setup/project-host-setup-projection.ts`、`src/shared/sidebar-list/sections/project-grouping-index.ts`、`src/shared/sidebar-project-merge/sidebar-project-name-groups.ts`、`src/shared/project/groups/project-group-inheritance.ts`） —— 照抄范围：全部行为（权威项目 ID、同名合并、项目组继承、Folder Workspace 独立父组区域与受保护检出）；代码：必须复用；允许的差异：阶段 2 经 `getProjectCatalog` 传递脱敏分组输入，不传路径与 remote URL
- 既有入箱提交、出队确认与监听租约入口（`src/main/runtime/rpc/methods/orchestration/federation/peer-mail-agent-store.ts`、`src/main/runtime/orchestration/federation/peer-mail/peer-mail-relay.ts`、`src/main/runtime/orchestration/federation/client-asks/client-ask-listeners.ts`） —— 照抄范围：事务入箱、逐条确认、监听租约与旧扫描隔离边界；代码：必须复用；允许的差异：项目线程走 `projectconv_` 分支与 `role='home'`/`environment_id=NULL` 持久化，不沿用 `admits` 原始别名兜底
- 既有共享连接传输与联邦调用（`src/main/runtime/orchestration/federation/environment-transport.ts`、`src/main/runtime/orchestration/federation/runtime-orchestration-federation.ts`） —— 照抄范围：共享已认证连接就绪态与 `onReady` 恢复；代码：必须复用；允许的差异：项目请求统一走 `sharedReadyOnly`，无就绪连接或连接换代直接返回不可用且绝不主动建连/保活

## 设计稿

（无；阶段 1 为纯 CLI 能力，无前端 UI；阶段 2 仅在现有设置页新增配对服务器协作开关，未提供独立设计稿）

## 明确不做

- “可以，代码先别写”（2026-12-05，会话 `9b9de4c4`）—— （已由 D14“可以继续”解除阶段 1 编码限制；阶段 2 仍保持独立后续 PR）
- “让你给最终的方案，你给那些过程干嘛？我不关注你 review 改了啥呀，我只关注最终的方案，你在干嘛？写的什么玩意？”（2026-12-04，会话 `9b9de4c4`）—— 最终方案不夹杂评审修订过程
- “两跳中继路由器（Dbox-1 → Mini → Dbox-2）：内网 / Tailscale / SSH 隧道互通环境下直接通过对称配对使用 Phase 1 即可闭环；不引入两跳路由状态机与独立 SQLite 数据库，确有硬性无直连两跳需求再单独立项”（2026-12-05，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#3-范围`）
- “Phase 1 不新增桌面/移动端前端 UI 界面（仅 Phase 2 在现有设置页新增配对服务器协作开关）”（2026-12-05，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#3-范围`）
- 阶段 1 不新增主进程 RPC、不改主进程代码、不建新库（2026-12-04~2026-12-05，会话 `9b9de4c4` D9、D12 及 `requirements/跨主机项目会话感知与协作.md#3-范围`）
- “不修改 Cloud Relay 云端中继协议以开放 `scope: 'runtime'`，不修改 `orchestration.db` Schema 与 `orca-environments.json` Schema”（2026-12-05，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#3-范围`）
- “不改变受外部 Run 托管的 Worker 终端与协调者的既有隔离边界”（2026-12-05，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#3-范围`）
- “不自动迁移或接管远端会话进程”（2026-12-05，`/data00/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/requirements/跨主机项目会话感知与协作.md#3-范围`）

## 已知问题，不用再报

- macOS、Windows、WSL 正式安装包实机验收与真实模型休眠后进程重启待外部设备环境补验；无 FIN 静默丢包满 60 秒租约到期当前由 `project-session-listeners.test.ts` 单测覆盖（`/home/zhangchao.zc/ai_work/orca/docs/issue/跨主机项目会话感知与协作/journal.md#3-开发记录`、`requirements/跨主机项目会话感知与协作.md#5-需求点`）

## 待确认

- 会话原话指代不明：“1.”（2026-11-30 15:48:01，会话 `9b9de4c4`）。消息所附截断上文仅包含 4 条无编号的未决问题，无法确认用户回复“1.”具体指向哪一项决定或步骤（不影响当前已由 D8～D13 明确覆盖的各项结论）。
- 会话原话指代简略且未展开具体实现约束：“继续”（2026-12-10 13:52:43，会话 `e2a28a99`）。上文同时给出“把 PR #229 合并（或在单独分支修复上面两项小优化）”，用户仅回复“继续”，未在原话中明示协调者终端收发项目邮件的详细口径（如快照暴露地址、收/发/续信是否同时支持 `term_*` 与 `run:<id>` 映射、如何与 `admits` 禁兜底和受控 Worker 隔离边界兼容），以及回信唤醒对 `sharedReadyOnly` 无连接出站约束的边界处理。
