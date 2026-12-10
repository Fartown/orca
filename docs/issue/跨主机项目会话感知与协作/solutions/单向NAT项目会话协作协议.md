---
title: 单向 NAT 项目会话协作协议
document_type: solution
status: ready
created: 2026-12-06
updated: 2026-12-10
issue: 跨主机项目会话感知与协作
---

# 单向 NAT 项目会话协作协议

Mini 单向配对 Dbox 后，用户可在 Mini 设置中授予 Dbox 同项目会话协作权限。Dbox 从自己的项目工作区查询 Mini 的匹配会话，使用 `orchestration send --on-client` 发首信，双方用原生 `orchestration reply` 往返。Mini 发起全部跨机请求，沿用 `peerMailPull`、`peerMailAck`、`peerMailReturn` 和现有 SQLite 队列。该协议为[主方案](跨主机项目会话感知与协作技术方案.md)的阶段二落地协议，已随 `Fartown/orca#199` 合入 `fork/integration`。

## 用户动线

```mermaid
flowchart TD
  A[Mini 用户在桌面设置开启 Dbox 协作] --> B{按现有项目归并能找到共同项目}
  B -->|是| C[Dbox 会话查询项目并获得 Mini 会话地址]
  B -->|现有归并规则将它们分开| D[保留 Dbox 本机项目结果]
  C --> E[Dbox 发信，Mini 收到并回复]
  C -->|Mini 失联| F[Dbox 显示最后在线时间，发信返回离线]
  E --> G[Mini 用户关闭授权]
  G --> H[Mini 立即拒绝新投递，Dbox 同步后清除发现结果]
```

## 复用现有跨主机项目归并

默认共享范围继承用户已确认的 Orca 侧栏项目归并。阶段一先按 `getProjectIdentityKey` 和现有项目投影聚合，再运行 `sidebar-project-merge` 默认同名合并，保留既有项目组继承、分组边界及同主机独立检出保护。阶段二复用这个判定。无 Git remote 的同名项目和 Folder Workspace 只要原规则认定为同一组，就可参与反向发现与协作。某个独立检出继续处于单独分组时，只排除不在当前组的成员。[已确认规则](../journal.md) · [需求中的归并规则](../requirements/跨主机项目会话感知与协作.md) · [仓库身份投影](../../../../src/shared/project/host-setup/project-host-setup-projection.ts) · [侧栏分组](../../../../src/shared/sidebar-list/sections/project-grouping-index.ts) · [侧栏同名合并](../../../../src/shared/sidebar-project-merge/sidebar-project-name-groups.ts) · [项目组继承](../../../../src/shared/project/groups/project-group-inheritance.ts)

1. 从阶段一的共享项目归并中抽取目录投影与分组入口，Mini 和 Dbox 使用同一套函数。Dbox 是查询与发信起点，计算时按 Dbox 自有目录、Mini 自有目录的顺序构造两端视图，与从 Dbox 使用现有项目发现的顺序一致。每侧只纳入自身拥有的项目目录，保留原始执行主机分区及已知托管 SSH 折叠。第三台配对机的视图不参与。
2. Dbox 的 `getProjectCatalog` 原子返回脱敏的分组输入、`projectSetHash` 和配对监听令牌。分组输入保留权威项目 ID 及继承所需标识、项目和仓库显示名、主机与项目组作用域、有无显式组以及该执行端按原逻辑得到的受保护检出事实。目录哈希覆盖这些输入，成员引用相同但改名、改组或变为受保护检出时也会改变。不同主机的本地合成 ID 使用有归属的引用。`kind=folder` 的已注册项目按普通分组参与同名合并。`folder-workspace:<groupId>` 合成行保留原生父组 ID，使用独立的 Folder Workspace 区域。相同父组 ID 的跨主机副本共享该区域，例如 SSH 迁移保留组 ID 后的本机和远程副本。不同父组的同名合成行、同父组内同名的普通注册项目各自查询。普通注册项目同样以原生项目组 ID 复用现有项目名归并。成员和工作区的引用始终保留主机归属。保持项目组的 `undefined`、显式无组和设置组之间的区别；同名匹配、分组继承和保护判定交给原共享逻辑。路径与 Git 配置由所在执行端复核，只传分组需要的投影，无需跨机路径访问。目录不新鲜或刷新失败时暂停使用该映射。[现有项目归属](../research/current-implementation.md) · [仓库变更事件](../../../../src/main/runtime/workspaces/catalog/runtime-workspace-change-events.ts)
3. Mini 在同一份 Dbox 目录和自身目录上计算各组成员。只上传与至少一个 Dbox 成员同组的 Mini 会话，并附可查询的 Dbox 本机成员引用和相对于各成员的匹配来源。匹配来源使用每个 Dbox 锚点的权威项目 ID 计算，避免借用归并组代表项目的 ID。先按组过滤，再截断。成员引用是不透明、带主机归属的本机标识，供本机重新定位真实仓库或工作区。摘要不携带仓库路径、remote URL、Prompt 或会话正文。单独的 ID、显示名、Git remote 或线上引用均不能决定项目归属。
4. Dbox 安装摘要时验证当前目录版本、本机引用及 Mini 的认证配对，只使用该 Mini 上报的同组关系。Mini 持有双方分组输入并负责重算，Dbox 无需取得 Mini 的未共享目录。Dbox 按调用方真实工作区对应的成员引用返回已匹配会话。`listClientSessions` 接收本机工作区或仓库锚点，主进程解析归属，显式项目有歧义时沿用候选消歧。CLI 原有显示筛选继续适用；反向协作授权使用已确认的默认侧栏分组。
5. Dbox 首信从现有发送者解析入口取得真实发件工作区，确认本机成员引用在目标摘要匹配集合中。Mini 用最终规范收件地址取得真实工作区，在当前两端目录上重跑相同分组，校验 Dbox 发件成员与 Mini 收件成员仍同组。持久线程记录这一对带主机归属的成员引用和实际双方地址。续信及正文入箱时重算成员关系。刷新目录后如两端仍在同一组，线程可续；目录变化使两端分在不同组时，线程拒绝发出或落库。授权代际负责撤权，分组快照哈希负责过期与乱序，二者各自校验。

Dbox 本地目录变更使项目关系失效时，立即停止使用旧映射做摘要安装、查询、发信入队及实际正文派发。Mini 收到新目录、连接换代或旧凭据到期后停止按旧映射上传。按已确认的单向传播边界，Mini 未获新目录前可能有一包旧版本请求在途，Dbox 校验版本后丢弃对应项目数据。Mini 自己发现目录变化时，以当前归并结果决定继续共享或移除。

## 线程归属与旧版本隔离

阶段二沿用 `peer_mail_conversations`、`peer_mail_messages`、消息 `payload` 和 `federation_relay_items`。项目会话 ID 使用 `projectconv_`，由稳定首信消息 ID 派生。两侧数据库会话行用 `role='home'`、`environment_id=NULL` 隔离旧扫描。项目逻辑角色、真实配对路由及双方的项目成员引用存入持久根绑定，新实现按 `projectconv_` 分流后再解析角色。首信和会话根绑定以稳定 ID 原子创建，重试读取同一根。普通会话的环境、本机发送者和配对唯一键不用于复用项目线程。已有 Bot 和阶段一会话各自保留原角色与归属。

旧 Mini 入箱只认 `peerconv_`。旧 Dbox `peerMailReturn` 接受 `client:` 会话并按普通回复写库。仅给 `environment_id` 增加字符串前缀也会落入旧启动扫描，旧逻辑查不到配对就退役路由并确认其待回传队列。`home` 且环境为空的组合不进入旧启动扫描、普通取件、ACK 或回信的客户端快捷分支。旧原生 `reply` 解析空服务器选择器失败。新版项目分支必须早于普通角色分流，Mini 项目入箱复用既有事务及消息路由表，校验已建项目会话后写入，避开自动生成普通 `peer` 行。项目与 Bot 使用不同会话 ID，同一配对的累计旧 ACK 无法跨类型确认。真实降级时需核对旧进程重启后 `acked_at` 与本机 `reply` 的结果。[旧待取件和发送环境查询](../../../../src/main/runtime/orchestration/db/federation/peer-mail-store.ts) · [旧回传候选](../../../../src/main/runtime/orchestration/db/federation/paired-server-asks-store.ts) · [旧退役写入](../../../../src/main/runtime/orchestration/federation/paired-server-asks/paired-server-ask-removal.ts)

| 路径                              | 权威事实与处理                                                                                                                                                                                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dbox 首信                         | 校验本机真实发送者的成员引用、目标摘要及 60 秒监听租约。创建项目会话，首信队列 payload 保存 `collabScope`、双方带主机归属的成员引用、`grantRevision`、自身 `rootMessageId`、真实配对归属和双方逻辑路由。队列初始化为未派发，在构造响应前持久化可能已派发的证据，内部证据不进入线上的正文。 |
| Mini 首次入箱                     | 新项目会话 ID、消息体项目绑定、配对身份、Mini 当前授权及收件工作区须共同通过验证。入箱同步持久化根绑定。已拒绝的首信保存结构化结论供幂等重放。                                                                                                                                             |
| Mini 回复与 Dbox `peerMailReturn` | 从被回复消息向同会话的根记录追溯。入站查 `peer_mail_messages` 与消息 `payload`，出站查同一会话和方向的队列 `payload`。根在会话允许续信期间保留，普通 ACK 只确认投递。双方以该持久绑定复核线上标记、配对、版本、项目成员引用和 `replyTo`。根不完整或字段冲突时拒绝并记录原因。              |
| Dbox 续信与 Mini 再入箱           | 重用本地持久根绑定。Dbox 复核当前目录、对端租约和启用代际。Mini 在本地入箱落库时再次检查当前授权与项目交集。重新开启授权后的首信须建立新线程。                                                                                                                                             |
| 既有 Bot 请求与回复               | 使用原有识别条件和权限路径。普通 Bot 回复即使指向 `orca_session_id:` 也仍沿用既有 `tookPart` 校验，线上标记与本地归属冲突时不把它升级成项目线程。                                                                                                                                          |
| 已关闭线程的终态通知              | ACK、撤权结案与结构化拒信只按已知队列项和持久根绑定确认既有结果。即使原租约已过期，也可在兼容且已就绪的同一配对连接上完成确认。终态控制不建立监听，不恢复项目续信资格。                                                                                                                    |

所有正文都要求双端最终规范工作区仍对应持久根记录的成员，且按最新目录归并仍在同一组。在 Mini 待回传发送、Dbox `peerMailReturn` 最终入箱及 Dbox `peerMailPull` 每次唤醒后的实际组批边界重新核验授权、租约和目录。项目正文无旧句柄回退路径。终态确认与拒信仍按原队列证据独立完成。

项目权限校验点与落库提交保持同一个串行授权范围。Mini 异步解析目标后，在实际写入前仅凭最终规范收件人重新核对授权代际和最新目录，项目路径不可沿用 `admits` 对原始别名的兜底。调用者提供的通用 `payload` 剥离保留字段，项目根字段仅由验证链写入。入箱正文或持久拒信与待 ACK 凭证同事务保存，凭证含认证配对、会话 ID、消息 ID 和队列序号。SQLite 瞬时失败时保留原队列记录，重放以配对、会话和消息 ID 幂等处理。[现有入箱和提交入口](../../../../src/main/runtime/rpc/methods/orchestration/federation/peer-mail-agent-store.ts) · [现有出队与确认](../../../../src/main/runtime/orchestration/federation/peer-mail/peer-mail-relay.ts)

## 授权代际和撤权同步

- Mini 在当前桌面 Profile 的存储目录维护 `cross-host-session-grants.json`。桌面修改前回传读取时的配对版本，主进程在异步写入发布前复核 Profile 与配对代际。每个已认证的服务器归属保存单调递增的 `revision`、`enabled` 与 `pendingRevokeRevision`。首次授权、关闭及重新授权分别分配新版本。关闭在本地同一次原子写中更新状态与待同步版本，这一写入是 Mini 拒绝新入箱的生效点。只有当前服务器绑定和待同步版本均与回执匹配时清除标志。发生重启时从文件恢复这一状态，若重新授权前旧撤权尚待同步，先同步旧撤权，再发送新版本快照。
- Dbox 在本机 Profile 的 `cross-host-session-revocations.json` 保存认证设备、凭据指纹与 installation 下的最高授权版本、撤权水位及待结案版本。文件以 `0600` 原子写入，只在授权版本或结案进度改变时更新。在线目录、快照序号和租约留在内存，续期不写盘。非复用 `listenerToken` 绑定 Dbox 启动和 Mini 项目监听实例。任一端重启、监听逐出或共享连接代际改变后，新实例重新取目录和令牌，旧令牌失效。`snapshot`、`unchanged`、`revoke` 绑定令牌与版本，同代快照和续期还带单调 `snapshotSeq`。Dbox 忽略迟到的旧序号，重传同一序号只接受同一内容且不续期。只有新序号合法接受时刷新 60 秒单调租约，旧 pull 的结束回调不修改项目租约。`unchanged` 不建立缺失的摘要。取令牌及重放待确认的撤权不依赖活跃摘要、当前启用状态或非空目录。
- Dbox 对同一配对归属串行处理。撤权先持久化水位与待结案版本，立即关闭对应代际的准入，再按既有队列事务结案，最后标记完成并返回版本回执。更低版本的快照无法越过水位，迟到撤权也不能清除更高版本的记录。跨机请求和长轮询等待不持锁，最终生成响应并标记可能派发前复核配对、令牌、版本与目录。重启先读水位、按当前设备登记核对旧配对，并按水位重扫 SQLite 未结案项，再接受新快照和出队。ACK 丢失后可用新令牌重放已完成的撤权版本，Dbox 返回该版本回执。结案按原消息 ID 幂等。水位文件不可用时停用项目分支，旧 Bot 路径独立运行。此处覆盖进程崩溃恢复，系统断电不在这一持久性承诺内。
- 撤权清理匹配的活跃摘要和项目离线元数据，只结案处于被关闭版本范围内的项目队列项。已确认入箱保持原事实，确认前可能已派发的标 `delivery_unverified`，明确尚未进入任何响应批次的标 `unauthorized`。从入队到首次派发前的证据由 Dbox 持有，旧记录无法证明从未派发时按未验证处理。撤权请求与普通 `leave` 分开，Bot 监听保持原有生命周期。更换认证配对后旧令牌、线程和待结案归属失效，以既有配对撤销事件扩展项目队列结案；同服务器公钥的重配可保留用户选择，须用新配对及新代际重建项目监听。关闭到 Dbox 收到撤权之间，Dbox 的旧展示在最后一次合法接受的项目刷新后最多持续 60 秒。Mini 从本地关闭提交起停止生成新摘要和接收入箱。[现有监听租约和回调归属](../../../../src/main/runtime/orchestration/federation/client-asks/client-ask-listeners.ts)

```mermaid
sequenceDiagram
    participant M as Mini 桌面和入箱
    participant T as 共享已认证连接
    participant D as Dbox 目录和队列
    M->>M: 人工授权，原子写版本 1
    M->>T: 读取 Dbox 当前项目目录
    T->>D: 取得目录、目录哈希和监听令牌
    M->>M: 按 Orca 现有归并规则求交集
    M->>D: 既有 pull，携令牌、版本 1 和项目摘要
    D->>D: 验证同组成员、目录版本和租约，首信入队
    D-->>M: 返回绑定双方项目成员和版本 1 的首信
    M->>M: 复核授权和收件项目，落库
    M->>D: 经现有 ACK 和 return 确认及回信
    M->>M: 人工关闭，原子写版本 2 及待同步标志
    M->>D: 在就绪连接上同步版本 2 撤权
    D->>D: 阻断旧快照，按行事务结案
    D-->>M: 返回版本 2 撤权回执
    M->>M: 只清除匹配的待同步标志
```

## 无连接时的出站行为

项目请求通过 `sharedReadyOnly` 选择共享连接的实际请求分派。既有 Bot 监听和工作区清理继续使用原有的 `readyOnly`。取当前已认证连接并固定配对版本、运行时身份及连接代际，在写入前复验；没有就绪连接或连接被替换时直接返回本次传输不可用。该分支不进入一次性连接、启动 WSL、重新连线、握手和退避。能力预检状态、目录读取、pull、确认、回传、撤权和项目 `leave` 均走同一分支。能力证据必须属于本次连接，缓存不命中时的 `status.get` 也使用该分支。同配对的 Bot 或 Run 可以因自身职责保持已有连接，项目请求不会继承它们的建连权限。只有已选中 `readyOnly` 的共享连接才能携带项目 `clientAsks` 扩展或项目回包，待发项目记录也不计入旧 Bot 保活谓词。[现有共享传输选项](../../../../src/main/runtime/orchestration/federation/environment-transport.ts) · [联邦调用与预检](../../../../src/main/runtime/orchestration/federation/runtime-orchestration-federation.ts)

利用共享层已认证连接的 `onReady` 恢复，登记观察者后同一连接所有者立即核对当前就绪态，避免漏掉连接已就绪事件。首次连接由用户在现有服务器界面执行“连接”，或源自既有独立 Bot 或 Run 连接。仅有项目授权且无人连接时，设置页可显示等待连接。项目登记不建连，也不启动旧 Bot 启动时枚举配对的 watcher。目录与授权重新验证后再发送新正文。落库但 ACK 丢失时按持久凭证补发精确确认，即使此时交集为空也无需重发正文。项目 ACK 和 return 扩展返回实际确认的项目队列项，按认证配对及原队列主键核对。旧 ACK 总数和旧 return `gone` 不作为项目已落库证据。项目移除后的待确认项按是否可能派发结案，仍接受能匹配原行的迟到 ACK。回传正文和撤权分别留在既有返回队列与 Mini sidecar，失联期间没有独立拨号定时器。

## 兼容性与验收

- 双端明确支持阶段二后才发项目摘要、创建项目线程或发送项目回执。已连接的旧版 Dbox 在服务器详情提示更新并禁用新授权，保存过的授权仍可关闭。阶段一首信与回复沿用既有协议。Mini 本机的 `orca project sessions-collab list` 只读返回各配对服务器的授权和待同步版本；授权变更继续由本机桌面执行。
- `peerMailPull` 用并列的可选 `projectSessions` 分支承载项目 `snapshot`、`unchanged` 或 `revoke`，每包带独立 installation 和实例身份。仅项目包不携带外层 Bot `clientAsks`，也不触发现有 Bot `started/ended`、`previousPairing` 和 `leave`。两类实际授权均在用时可通过同一个已就绪连接同时传输，服务端独立处理。非法的项目分支只拒绝项目动作，已有合法 Bot 字段仍独立处理。双端均限制摘要 100 条及 32 KiB UTF-8。
- 新版两端确认普通 PTY 能力后，完整快照携带 `takesPtyMail`。普通 PTY 使用 `term_*` 邮箱地址，收发均核对当前执行主机、面板、进程代际和已有规范会话 ID，托管 Worker 使用自身投递链路。任一端仍使用旧版项目邮件协议时，项目快照继续只发布原生会话。
- Mini 在目录事件发生时重算归并，Dbox 在目录变化时唤醒已在途的项目 pull 并返回 `resync`。正常续租复用版本无变化的目录与会话摘要，仅在项目交集范围内刷新进程证据。Dbox 可向已认证的 Mini 校验少量仍待处置的项目绑定，不附带邮件正文。只有确认改组、收件人已退出或已成为托管 Worker 时才按精确绑定结案；分页遗漏和执行状态不可验证仍保留原队列。Mini 的旧代回信在本地撤权后结案，明确未发送与可能已派发分别记录；回信单条失败不阻塞同一配对的其他会话。

```ts
type ProjectGrantVersion = { listenerToken: string; grantRevision: number }
type ProjectCatalogReply = {
  listenerToken: string
  projectSetHash: string
  members: ProjectGroupingMember[] // 阶段一共享归并入口使用的脱敏目录投影
}
type ProjectSession = {
  miniMemberRef: string
  dboxMatches: Array<{
    memberRef: string
    matchSource: 'project_id' | 'sidebar_name_group'
  }>
  address: string
  orcaSessionId?: string
  state: AgentStatusState
  updatedAt: number
  projectName?: string
  agentType?: string
  conversationName?: string
  taskTitle?: string
}
type ProjectSnapshotVersion = ProjectGrantVersion & {
  projectSetHash: string
  snapshotSeq: number
  digest: string
}
type ProjectClientPull = { installationId: string; instanceId: string } & ProjectClientAction
type ProjectClientAction =
  | (ProjectSnapshotVersion & {
      kind: 'snapshot'
      sessions: ProjectSession[]
      moreSessions: boolean
      takesPtyMail?: true
    })
  | (ProjectSnapshotVersion & { kind: 'unchanged' })
  | (ProjectGrantVersion & { kind: 'revoke' })
type ProjectClientPullReply =
  | (ProjectSnapshotVersion & { kind: 'accepted' })
  | { kind: 'resync'; projectSetHash: string }
  | (ProjectGrantVersion & { kind: 'revoked' })
```

`getProjectCatalog({ installationId, instanceId })` 只向已认证的配对端返回目录及绑定到该 installation 与实例的令牌。后续项目 pull 使用同一来源的安装 ID。重复取目录可复用同一实例的有效令牌，换实例或连接代际才作废旧令牌。`resync` 从当前目录重新取令牌与哈希，并按当前授权生成全量快照，或优先补达待撤权。源端只有收到同令牌、授权版本、目录哈希、序号及摘要都一致的 `accepted`，才可在下一次 `unchanged` 省略明细。`revoked` 回执同时由共享连接核验认证配对，Mini 再对照当前待撤权版本。

支持投递的 Mini 随项目摘要声明 `projectMail: true`。Dbox 在同一次 pull 的 `projectMailItems` 返回已通过实际派发校验的项目邮件。`peerMailAck` 与 `peerMailReturn` 使用可选的 `projectMail` 分支，带 installation 和逐条确认或回信。确认结果为 `projectMailAcknowledgments`，每条包含会话 ID、消息 ID、序号及落库或拒信结果。普通 Bot 继续使用原有的 `items` 与累计确认字段。正文响应按实际 JSON 字节分批，只有进入批次的队列项记录可能派发。

Dbox CLI 仅为声明可投递且租约在线的共享会话生成 `--on-client client:<installationId>` 命令。首信校验本机规范发件人和双方项目成员。续信按持久根绑定路由，随最新目录、连接和授权复核。

| 验收场景                                                                          | 可判定结果                                                                                                                                      |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 两端同名目录没有 Git remote，默认侧栏将它们合为一组                               | Dbox 查询能看到 Mini 同组的活跃会话，匹配来源为 `sidebar_name_group`，首信和回复都可按该组路由。                                                |
| 两端项目异名同仓，或多个成员经现有项目组继承后符合侧栏规则                        | 分组和会话范围与从 Dbox 执行现有项目查询一致。                                                                                                  |
| 两个 Folder Workspace 合成行显示名相同，父组 ID 不同                              | 项目归并保留真实父组范围。父组不同的两个合成行相互隔离，相同父组 ID 的跨机副本可见。同父组内同名的普通注册项目仍有自己的查询范围。              |
| 两个同名目录处在不同项目组，或者同仓检出在侧栏中被保护为独立组                    | 不在选中组的成员不上传，不可经裸地址绕过。仓库中其他符合原规则的分组仍可正常共享。                                                              |
| Dbox 删除项目或修改归并关系，同时有一包旧摘要在途                                 | Dbox 提交后立即拒绝安装、查询和派发旧映射。Mini 获得新目录后按新的分组发送，旧响应不能重新安装。                                                |
| 发首信后，Dbox 或 Mini 改 remote、改名或移动项目组，使实际工作区与对端分在不同组  | 即使旧线程和回包的引用一致，也不能送达正文。若变更后两端仍在同一组，现有线程可续信。                                                            |
| 已撤权项目续信缺可选标记，或标记与根绑定冲突；同一设备另有普通 Bot 续信           | 项目续信不能进入原生收件箱，拒信有可读原因码。普通 Bot 续信仍可入箱。                                                                           |
| `off` 之后到达旧全量摘要，`off/on/off` 后收到首次关闭的 ACK，任一端重启或监听逐出 | 旧摘要不能重建监听，旧 ACK 不能清当前待同步标志，已结案的项目消息不会恢复出队。                                                                 |
| 任一端降级后持有历史项目线程和待回传项                                            | 旧运行时不会按既有 Bot 或普通回复投递项目消息。兼容端恢复后按最新授权和版本决定持久记录的去向。                                                 |
| 在各类项目请求提交前断开，另有配对 Bot 流量                                       | 项目流量的建连接计数为零。普通 Bot pull 等待期间提交项目撤权，Bot 监听不被重置。恢复后已有正文不重复入库，ACK、回传及撤权按各自待处理状态续接。 |
| Mini 入箱后 ACK 丢失，随后目录移除该项目                                          | 共享连接恢复后仅补发原消息的逐项确认，Dbox 不再传出已退出交集的项目正文，剩余待处理项有明确结案结果。                                           |
| 只有 Mini 配对 Dbox，通过实际 SSH 或独立进程构造 Dbox 无法直连 Mini 的拓扑        | Dbox 能从真实项目入口发现 Mini 的共享会话、首发并收到回复。无关项目不出现在上传摘要里，关闭授权后两端按上述生效点停止项目协作。                 |

真实拓扑验收用两个隔离 Profile。从 Dbox 对 Mini 的运行时地址发起探测，确认无法建立连接，再从 Mini 配对及授权。用现有项目注册和 Folder Workspace 创建入口配置测试目录，在 Dbox 查询原始 JSON，同时记录两端实际收件箱、队列状态及发送请求的发起端。逐项覆盖以下几组数据：

- 同名无 remote 的普通 Folder 项目，以及同名 Folder 与 Git 混合项目。两种情况均能发现、发首信和回复，从 Folder 锚点查询的来源均为 `sidebar_name_group`。
- 同一 Git 仓库的不同名称、不同传输 URL。按权威 ID 归并，至少连续回复五次，重启一侧后在有效授权和同组条件下验证同一线程仍可用。
- 在同一父项目组创建多条 Folder Workspace，同时在另一父组或另一主机保留同名行。检查目录同时包含主机归属、可恢复的父组字段、显式无组和省略字段。验证无分组字段的项目按现有逻辑继承、显式无组维持原值。验证迁移产生的同父组 ID 副本可见，并检查不同父组、普通项目与 Folder Workspace 区域、受保护检出的隔离场景。CLI 的临时宽松选项不改变阶段二协作权限。
- 打开授权前、授权后、撤权后和再授权后各执行一次 Dbox 查询及发信。用在途消息、丢失回执、重启、目录改组、能力降级和普通 Bot 并发验证表中的结果。已到期线程、裸地址或旧摘要都不能复用新授权，已实际入箱的消息只出现一次。

## 变更记录

- 2026-12-10 阶段二已随 `Fartown/orca#199` 合入 `fork/integration`，完成 2026-12-10 上游同步后的 Linux 单向网络复验及边界补测，状态更新为 `ready`。
- 2026-12-06 根据两轮独立源码核对明确复用侧栏项目归并、持久线程和共享连接。以当前旧版实际 SQL 验证了回滚误确认的反例，并验证替代的持久会话形态避开已核对的旧扫描。跨机功能及完整降级轨迹仍需实现后验收。
