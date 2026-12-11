---
title: '本机事件源方案'
document_type: solution
status: approved
created: 2026-12-10
updated: 2026-12-10
---

# 本机事件源方案

## 1. 复用

- 轮询节奏、退避参数、「命中后起一次自动任务并按事件 key 去重」沿用 Google 触发器的做法（挂在自动任务的 tick 上，调 `runAutomationForEvent`）。
- 回合状态、投递记录、回帖目标沿用对话接缝已有的 `ConversationEvents` 和 `ChatDeliveries`，只是本机来源单独一份实例。
- 提供方用插件系统已有的命令机制，不新增插件 API。

## 2. 结构

```mermaid
flowchart LR
  P[插件：eventSource.describe / poll / post] -->|事件| C[LocalEventChecker]
  C -->|匹配规则| R[runAutomationForEvent]
  R -->|绑定线程| S[对话接缝：本机通道]
  S -->|回合结束| Q[LocalTurnPosts：先落盘]
  Q -->|post| P
```

- `src/shared/local-event-sources/`：提供方约定（输入输出的结构）、规则类型与匹配、对话 id（`provider:bot:thread`，每个 Bot 在同一线程里有自己的对话）。
- `src/main/local-event-sources/`：提供方桥（插件宿主）、轮询器、待发队列与状态文件、对话接缝的本机通道。
- `src/cli/local-event-sources/`：`--on "local.<provider>.<kind> …"` 的解析和回显。

## 3. 对话接缝的三处修正

1. 按来源选实例的入口补齐 `adoptRun`、`linkChat`、`unlinked`、`deliverToChat`、`answer`：自动任务绑定线程写的是本机那份投递记录，账号重置不清它。
2. `tellTurnEnd` 按对话来源选实例；重启切断的回合没人收时继续扣住，等本机监听开始。这类结束不带正文，交给提供方时种类是「被中断」，由提供方决定发什么话。
3. 本机那份事件实例每个接缝只建一次，用自己的订阅 id 跟随对话宿主；宿主重建时不重建实例，进行中的回合状态保留。

## 4. 每样东西归谁

| 东西                       | 所在机器                     |
| -------------------------- | ---------------------------- |
| 提供方（插件 worker）      | Bot 所在主机的 Orca          |
| 轮询、匹配、起任务         | Bot 所在主机的 Orca 主进程   |
| 游标与待发文件             | Bot 所在主机的 Orca 数据目录 |
| 提供方访问外部服务用的凭证 | 提供方自己管，Orca 不读不存  |

客户端经 SSH 或配对连接时不参与以上任何一步。

插件只在桌面 Orca 里运行，SSH 主机上的无界面运行时（orcad）没有插件服务。所以「Bot 所在主机」必须是桌面 Orca：本机，或配对的远端桌面 Orca（Bot 的工作区可以在 SSH 主机上，由提供方以外的已有机制访问）。在 orcad 上给 Bot 建本机规则时，主机保存规则的检查（`runtime-automation-target.ts` 的事件来源检查）直接拒绝并说明原因。
