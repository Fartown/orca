---
title: TRAE会话命名测试
document_type: test-case-list
status: ready
created: 2026-12-13
updated: 2026-12-13
issue: 会话命名与身份保护
---

# TRAE会话命名测试

关联 REQ-025、REQ-028 的 TRAE 范围（Fartown/orca#264）。TRAE CLI 是 Codex 的分支，以下每例都和 Codex 同场景对照；本地、SSH、手机三种访问方式都要覆盖。真机步骤见 `.docs/trae-agent-parity-ui-validation/2026-12-13/validation-session-names.md`。

## TC-268 TRAE 原生改名同步到各入口

- 关联需求：REQ-025；优先级：P0；类型：读取链路自动回归与真机验收。
- 前置：TRAE 会话的 rollout 位于 `$TRAECLI_HOME/sessions/`，未设置时为 `~/.trae/cli/sessions/`。
- 步骤：在 Orca 里新开 TRAE 标签，发一条任务后执行 `/rename 新名字`；本地、SSH 工作区、手机会话列表分别检查。
- 预期：TRAE 把名字追加到 `$TRAECLI_HOME/session_index.jsonl`，顶部标签、Workspace 左侧、Dashboard、手机会话列表都显示新名字；再改一次随之更新；用户在 Orca 里给的手动名仍排在原生名前。
- 自动回归：`src/main/session-names/provider-name-file-chain.test.ts` 的 TRAE 用例，从文件读到标签显示。

## TC-269 TRAE 内部标题任务与嵌套调用不接管 pane

- 关联需求：REQ-028；优先级：P0；类型：接收层与 Hook 脚本回归、真机验收。
- 前置：pane 上已有带 transcript 的 TRAE 会话 A。
- 步骤：A 的工具里运行 `codex exec` 或 `traecli`，其 Hook 继承 `TRAECLI_THREAD_ID`；另送入不带 transcript 的 TRAE 标题任务事件；再在同一 pane 正常启动新的 TRAE 会话 C。
- 预期：嵌套调用的 Hook 不发 HTTP、不写 spool；标题任务不替换 A；C 能接管 pane。Orca 自己新开的 PTY 清掉宿主继承的 `TRAECLI_THREAD_ID`，否则从 TRAE 工具里启动的 Orca 会丢掉全部 Hook。Codex 与 TRAE 的会话彼此不互相拒绝。
- 自动回归：`src/main/codex-session-ownership/codex-nested-hook-guard.test.ts`、`codex-tool-caller-environment.test.ts`、`codex-title-task-admission.test.ts`。

## TC-270 旧配对主机不连累同批名字

- 关联需求：REQ-025；优先级：P1；类型：路由回归与真机验收。
- 前置：手机、桌面或浏览器客户端连到尚未支持 TRAE 的配对主机，同一工作区同时有 Claude、Codex、TRAE 标签。
- 步骤：触发名字读取。
- 预期：TRAE 单独一批，旧主机拒绝时只有 TRAE 的名字记为暂不可用；Claude、Codex 的原生名照常显示，TRAE 标签保留已有名字或回退名。浏览器客户端与桌面共用同一分批（`src/shared/session-names/runtime-title-agent-batches.ts`）。桌面对失败批逐会话附带暂不可用的命名证据；浏览器的失败批回空结果，不附带证据，避免标签重投影时丢掉旧格式的已有标题。两端都保留已显示的名字。
- 自动回归：`src/main/session-names/host-session-name-unification.test.ts` 的旧主机用例。
