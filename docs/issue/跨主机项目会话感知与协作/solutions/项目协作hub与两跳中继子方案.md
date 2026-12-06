---
title: '项目协作 Hub 与两跳中继子方案（Phase 2）'
document_type: technical-solution
status: superseded
created: 2026-12-04
updated: 2026-12-05
---

# 项目协作 Hub 与两跳中继子方案（已取代，仅作历史存档）

> **状态说明**：本子方案（独立 Hub 推送协议 + 私有 SQLite + 两跳中继）已由 `D-005` 取代。最新统一精简方案请直接查阅主方案 [跨主机项目会话感知与协作技术方案.md](跨主机项目会话感知与协作技术方案.md)（阶段 1 纯 CLI 聚合 + 阶段 2 轻量复用既有 `client-asks` 通道，零新库、零 Schema 变更）。以下内容仅保留作历史架构参考。

> 所属主方案：[跨主机项目会话感知与协作技术方案.md](跨主机项目会话感知与协作技术方案.md)（Phase 1）
>
> 关联需求：`REQ-004`（见 [requirements/跨主机项目会话感知与协作.md](../requirements/跨主机项目会话感知与协作.md)）
>
> 当前状态：`draft`（Phase 2 架构设计基线，待 Phase 1 落地后细化实施）

---

## 0. 摘要

Phase 1 解决了控制端（如 Mac-Mini）跨主机发现所有同项目会话并经原生 Peer Mail 与 Dbox 双向沟通的问题；Phase 2 进一步解决「仅被 Mini 配对的 Dbox-1 如何主动发现同项目在 Mini 和其他已配对 Dbox-2 上的会话，并在严格遵循 `server never dials back` 安全边界的前提下发起双向/两跳沟通」。

本子方案的核心架构设计包括六点：

1. **能力协商与独立拉取队列**：引入 `projectMesh.v1` 能力位与独立 `projectMesh.pull` / `projectMesh.ack` 通道，与既有普通 Peer Mail 队列解耦，支持零历史首次反发并保证新旧版本混跑安全。
2. **独立私有 SQLite 存储**：Mesh 队列与两跳路由统一落于 `<userDataPath>/project-mesh.db`，与上游 `orchestration.db` 物理隔离，支持独立迁移与无损回滚。
3. **独立 Sidecar 授权文件**：Hub 授权与别名配置落于 `<userDataPath>/project-mesh-grants.json`（绑定 `environmentId` + `peerFingerprint` + `grantGeneration`），不修改 `orca-environments.json`。
4. **双向安全绑定与实时 ACL 校验**：Dbox 侧按 `requireRuntimePairing(ctx)` + `hubFingerprint` 分桶隔离多 Hub 目录、校验单调 `snapshotVersion` 并支持撤权即刻清空；Hub 转发时实时校验双方授权、项目交集与目标配对 `fence`。
5. **可恢复两跳状态机与确定性消息 ID**：`hub_mail_routes` 以 `forward_id` 为主键持久化显式投递状态机，目标跳消息 ID 由 `(hubFingerprint, forwardId)` 确定性派生，崩溃重放命中目标机既有去重键，杜绝重发、丢信与退信循环。
6. **独立命名空间**：Hub 目录目标统一使用保留前缀 `hub:<hubAlias>/<peerAlias>`，与本地 `--on <envName>` 命名空间完全隔离，不输出无后端链路的 `readCommand`。

---

## 1. 与仓库既有 `client-asks` / `paired-server-asks` 复用对照

| 对比维度           | 仓库既有 `client-asks` / `paired-server-asks` (`client-ask-send.ts`, `peer-mail-methods.ts:170`, `peer-mail-return-method.ts`)                                     | Phase 2 `REQ-004` 目标需求                                                              | 复用结论                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 通信方向与安全模型 | Dbox 通过 `orchestration send --on-client` 写队列，配对桌面端经 `peerMailPull(clientAsks)` 在线长轮询拉取，回复走 `peerMailReturn`；严格 `server never dials back` | 同样的反向安全模型：Mini 在线时主动拉取，Dbox 永不回拨 NAT 后的 Mini                    | **直接复用认证与生命周期模式**：沿用 `requireRuntimePairing(ctx)`、在线监听即活、离线快失败（`requireListeningClient` 同类机制）与重配对结算 |
| 目标收件人范围     | 明确限定单机 `bot:<name>`（`client-ask-send.ts:54-60`），面向 Bot 对话                                                                                             | 需支持同项目任意活跃会话（`term_*`、`orca_session_id:*`、`bot:<name>`），且区分所属项目 | **不能直接复用发信入口**：避免破坏上游 `client-asks` 对 `--on-client` 的既有契约与校验                                                       |
| 拓扑跳数           | 仅 1 跳（Dbox → 监听的配对桌面端）                                                                                                                                 | 需支持 1 跳（Dbox-1 → Mini）与 2 跳（Dbox-1 → Mini Hub → Dbox-2）及双向回复             | **增量扩展**：在私有 `projectMesh.*` 通道上实现同项目目录推送 + 1/2 跳转发与路由表                                                           |
| 存储与版本隔离     | 深度耦合上游 `orchestration.db`（v52）的 `federation_relay_items` 与 `peer_mail_conversations`                                                                     | 需独立演进、可无损回滚且免疫 `sync/upstream-*` 迁移冲突                                 | **不写上游库表**：独立落 `<userDataPath>/project-mesh.db`                                                                                    |

---

## 2. 核心架构设计

### 2.1 能力协商与独立拉取队列

- 在 `RuntimeStatus.capabilities` 新增特性能力标识 `projectMesh.v1`（沿用仓库既有 capability 协商机制，见 `ORCHESTRATION_PEER_MAIL_RUNTIME_CAPABILITY`）。
- **推送门控**：Mini 在对已授权 Dbox 推送目录前，检查连接层 `lastVerifiedRuntimeStatus(status)?.capabilities` 是否包含 `projectMesh.v1`；若不含（或首次调用返回 `method_not_found`），将该环境按当前 `fence` 缓存为 `mesh_unsupported` 并停止一切推送与拉取，直到该主机升级或重新配对，避免无效重试。
- **独立拉取队列（支持零历史首次反发）**：
  - Dbox 侧将跨主机待转发消息写入本地私有库 `<userDataPath>/project-mesh.db` 的 `mesh_outbox` 表（按 `hub_fingerprint` 分区、单调 `sequence` 递增）；
  - Mini 侧为每个「已开启授权 + `inContact === true` + 支持 `projectMesh.v1`」的 Dbox 运行独立的 `ProjectMeshPullLoop`（按 `environmentId` 粒度，遵守 Remote Host Reads：**主机离线或撤权立即停循环，连接恢复事件 `onStatusChanged` 触发重启**），调用 `projectMesh.pull` / `projectMesh.ack`；
  - 即使 Mini 从未向 Dbox 发过普通 Peer Mail，Dbox 发出第一条跨主机消息也能被立即拉取，且旧版未升级的 Hub 不会拉取该队列，确保混版安全。

### 2.2 独立 Sidecar 授权存储

- **存储路径**：`<userDataPath>/project-mesh-grants.json`（与 `orca-environments.json` 同 profile 目录但物理分离）。
- **Zod 结构**：
  ```ts
  export const ProjectMeshGrantEntrySchema = z.object({
    environmentId: z.string().min(1),
    peerFingerprint: z.string().min(1), // 绑定当前配对指纹；re-pair 后旧授权自动失效
    grantGeneration: z.number().int().positive(),
    enabled: z.boolean(),
    hubAlias: z.string().min(1).max(64), // Mini 在该 Dbox 侧展示的 Hub 别名
    peerAlias: z.string().min(1).max(64), // 该 Dbox 在其他节点展示的别名
    updatedAt: z.number().int().nonnegative()
  })
  ```
- **撤权语义**：当 Mini 关闭某 Dbox 授权、移除该环境或指纹变更时：
  1. 递增 `grantGeneration` 并置 `enabled: false`；
  2. 立即停止对该 Dbox 的 `ProjectMeshPullLoop` 与目录推送；
  3. 若该 Dbox 当前在线，推送一次 `revoke: true` 的空快照清空 Dbox 本地对应 `hubFingerprint` 缓存。

### 2.3 双向安全绑定、多 Hub 分桶与命名空间

- **Dbox 接收端（`projectMesh.syncDirectory`）**：
  - 声明 `permission: 'workspace'`，并在 handler 入口强制调用 `const hubFingerprint = requireRuntimePairing(ctx)`（拒绝本机非配对调用、移动端与未认证连接）；
  - 目录缓存按 `hubFingerprint` 独立分桶（支持一台 Dbox 同时对接多个授权桌面 Hub，互不覆盖）；
  - 严格校验 `snapshotVersion` 单调递增（丢弃乱序旧快照）及 `grantGeneration`；
  - 接收时逐项目校验 Dbox 本地确实存在对应 `projectId`（仅保留交集项目，丢弃无关项目）；
  - 使用强类型 Zod 契约，对 `projects`（≤200）、`peerHosts`（≤64）、`peerSessions`（≤500）及单条字段长度设置 `.max()` 上限；
  - 响应返回明确回执 `{ accepted: true, appliedSnapshotVersion, acceptedProjectCount }` 或 `{ accepted: false, reason }`。
- **保留前缀命名空间（防 `--on` 冲突）**：
  - Hub 目录中的远端目标在 `orca project sessions` 输出时，其 `mailRoute.onServer` 统一使用保留前缀 `hub:<hubAlias>/<peerAlias>`（若同 Hub 下有重名则回退 `hub:<hubFingerprintPrefix>/<peerEnvId>`）；
  - `peer-mail-send.ts` 仅在 `--on` 以 `hub:` 开头时走 Mesh 发信路径，与本地 `orca-environments.json` 中的普通服务器名命名空间隔离；
  - Hub 发现的远端会话设 `readRoute: null`（跨 Hub 协作通过消息协商完成）。
- **Hub 转发实时 ACL 校验**：
  - Mini 拉取到 `mesh_outbox` 条目时，逐项校验：
    1. 认证来源 `srcEnvId` + `srcPeerFingerprint` 在 `project-mesh-grants.json` 中 `enabled === true`；
    2. `fromAddress` 由 Dbox 侧发信时从本地认证上下文（`peerMailLocalCaller`）签发写入；
    3. 实时查 Mini 当前聚合目录：源 `projectId` 同时存在于 `srcEnvId` 与目标主机（Mini 或 `dstEnvId`）且目标主机（若为 Dbox-2）同样 `enabled === true` 且配对 `fence` 未变更；
    4. 任一校验不通过，写结构化拒信（`rejected_acl` / `rejected_revoked`）回传发送方并确认源队列，绝不越权转发。

### 2.4 私有 SQLite 存储与可恢复两跳状态机

- **独立库路径**：`<userDataPath>/project-mesh.db`（由本 feature 独立管理 `user_version = 1` 及迁移脚本，与上游 `orchestration.db` 物理隔离）。
- **核心表结构**：
  - **Dbox 侧 `mesh_outbox`**：`(sequence INTEGER PRIMARY KEY AUTOINCREMENT, hub_fingerprint TEXT NOT NULL, forward_id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('forward','reply')), project_id TEXT NOT NULL, src_conv_id TEXT NOT NULL, src_msg_id TEXT NOT NULL, from_address TEXT NOT NULL, target_selector TEXT NOT NULL, target_address TEXT NOT NULL, payload_json TEXT NOT NULL, created_at INTEGER NOT NULL, acked_at INTEGER)`
  - **Mini Hub 侧 `hub_mail_routes`**：
    ```sql
    CREATE TABLE hub_mail_routes (
      forward_id TEXT PRIMARY KEY,           -- 全局幂等去重键
      hub_fingerprint TEXT NOT NULL,
      src_env_id TEXT NOT NULL,
      src_peer_fingerprint TEXT NOT NULL,
      src_conv_id TEXT NOT NULL,
      src_msg_id TEXT NOT NULL,
      src_party TEXT NOT NULL,
      project_id TEXT NOT NULL,
      dst_kind TEXT NOT NULL CHECK(dst_kind IN ('hub_local','paired_server')),
      dst_env_id TEXT,                       -- dst_kind='paired_server' 时非空
      dst_conv_id TEXT NOT NULL,             -- 稳定会话 ID
      dst_msg_id TEXT NOT NULL UNIQUE,       -- 由 deriveMeshTargetMessageId(hubFingerprint, forwardId) 确定性派生
      dst_party TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN (
        'pending_delivery',
        'dispatching',
        'delivered',
        'ambiguous_inflight',
        'bounced',
        'failed_permanent'
      )),
      is_system_bounce INTEGER NOT NULL DEFAULT 0,
      last_error_code TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    ```
- **可恢复投递状态机**：
  ```mermaid
  stateDiagram-v2
      [*] --> pending_delivery: Mini 拉取 mesh_outbox，ACL 复核通过并落库(forward_id UNIQUE)
      pending_delivery --> dispatching: 发起确定性 dst_msg_id 投递(本地或 deliverPeerMail 至 Dbox-2)
      dispatching --> delivered: 目标确认落库
      dispatching --> ambiguous_inflight: 网络超时/Hub 崩溃（回执未知）
      ambiguous_inflight --> dispatching: 重拉/恢复时用完全相同的 dst_msg_id 重放（命中目标机 UNIQUE 去重）
      dispatching --> bounced: 目标返回确定性永久失败（如终端已退出/受控 Worker）
      pending_delivery --> bounced: ACL 复核失败（且 is_system_bounce=0）
      bounced --> failed_permanent: 若原发送方亦不可达或 is_system_bounce=1（禁止退信死循环，留存可查）
      delivered --> [*]: 仅在终态持久化后推进 Dbox-1 projectMesh.ack
      bounced --> [*]: 退信写入源端或记录 bounce_unreadable 后推进 projectMesh.ack
      failed_permanent --> [*]: 记录终态并推进 projectMesh.ack
  ```
- **推送节流与表容量 GC**：
  - `ProjectMeshHubPublisher` 按目标 Dbox 裁剪后的目录计算 SHA-256 `contentHash`：内容未变时**仅按 45s 低频发轻量心跳续期（不发全量目录）**，消除 $O(N^2)$ 推送风暴；
  - `hub_mail_routes` 与 `mesh_outbox` 启动与每日低频清理超过 7 天的已终结/已确认记录（单批上限 1,000 行），严防表膨胀。

---

## 3. Phase 2 实施前置门禁与验收要求（动工前必过）

1. **前置依赖**：Phase 1 主方案已完成编码、CI 门禁与真机验收闭环。
2. **评审门禁**：在正式开工前，补齐本子方案的完整 Zod Schema 细节、模块级目录树、`config/fork-features.jsonc` 接入点与性能容量计算，并通过独立三路技术方案评审（结论为「通过」或「有条件通过且条件已清零」）。
3. **必备多机真机验收场景**：
   - **零历史首发**：从未由 Mini 先发过邮件的新配对 Dbox-1，向 Mini 会话 A 与 Dbox-2 会话 C 发出首条消息并完成双向回复；
   - **崩溃重放幂等**：模拟 Mini 投递 Dbox-2 成功后回执丢失/重启，验证恢复后 Dbox-2 只收到 1 条消息且无误退信；
   - **即时撤权隔离**：Mini 撤销 Dbox-1 授权后，验证 Dbox-1 目录即刻清空、在途或新发消息均被拒绝；
   - **新旧混版安全**：新版 Dbox-1 面对旧版 Mini Hub（无 `projectMesh.v1`）时，验证不发信或明确提示不支持，绝不静默丢信；
   - **多 Hub 隔离**：同一 Dbox 同时被两台 Mini 授权时，目录按 `hubFingerprint` 独立分桶，发信路由零串台。
