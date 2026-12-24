# Fork 维护约束

本仓库是 `stablyai/orca` 的 fork(`Fartown/orca`),要长期跟随上游、同时带着自己的功能。这份文档定义分支模型、功能登记和同步流程;`AGENTS.md` 的 Fork 一节是给 agent 的摘要,以本文为准。

## 1. 分支模型

```mermaid
gitGraph
  commit id: "upstream main"
  branch fork/integration
  commit id: "merge: goals"
  commit id: "merge: issues"
  checkout main
  commit id: "upstream 新提交"
  checkout fork/integration
  merge main id: "sync upstream"
  branch feat/goals
  commit id: "goals 新改动"
  checkout fork/integration
  merge feat/goals id: "PR: goals"
```

| 分支                   | 作用                                          | 规则                                                                                                                                                |
| ---------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                 | 上游镜像                                      | 永不直接提交;只由 `pnpm sync:upstream` 或周同步工作流 fast-forward 到 `origin/main`,再推到 `Fartown/main`                                           |
| `fork/integration`     | 上游 + 全部 fork 功能;**fork 仓库的默认分支** | 打包和发布从这里出;只接受 merge(上游同步或功能 PR),不 rebase,不 squash。设为默认分支是因为 GitHub 的定时/手动工作流只从默认分支读取,PR 也默认指向它 |
| 功能分支(名字不限)     | 一次改动一条分支                              | 从 `fork/integration` 切出;每条分支一个 worktree;以关联 issue 的 PR 合回,PR 必须过门禁。分支名不再要求 `feat/<feature>`(2026-11-05)                 |
| `sync/upstream-<日期>` | 周同步工作流开出的合并分支                    | 门禁全绿则由工作流 fast-forward 到 `fork/integration` 并删除;有检查失败则保留下来,由人在本地修                                                      |

远程:同步上游的脚本认 `origin` = 上游 `stablyai/orca`、`Fartown` = fork,这两个名字写在 `config/fork-features.jsonc` 里。直接克隆 fork 得到的 `origin` 是 `Fartown/orca`,同步前先用 `git remote -v` 核对。

## 2. 功能登记:`config/fork-features.jsonc`

每个 fork 功能一条记录。它是“这个仓库比上游多了什么”的唯一清单,也是 agent 改代码前必须读的文件。

| 字段            | 含义                                                                  | 门禁怎么用                                                                                                                                      |
| --------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ownedPaths`    | 功能完全拥有的目录或文件 glob                                         | 每个 glob 至少匹配一个文件;所有匹配文件必须在上游差异预算里                                                                                     |
| `requiredFiles` | 入口文件                                                              | 必须逐个存在                                                                                                                                    |
| `seams`         | 功能挂进上游文件的注册点,以及能证明注册仍在的文本                     | 文件存在且包含 `mustContain`;文件必须在预算里                                                                                                   |
| `tests`         | 必须存在的测试文件                                                    | 逐个存在                                                                                                                                        |
| `checks`        | 同步上游之后要跑的命令                                                | `pnpm sync:upstream` 按顺序执行,失败即停                                                                                                        |
| `journal`       | `docs/issue/<需求>/journal.md`                                        | 必须存在                                                                                                                                        |
| `policyId`      | `config/architecture-policies.jsonc` 里管这个功能日常改动范围的策略   | 必须存在                                                                                                                                        |
| `dependsOn`     | 功能依赖的上游模块:owned 文件 import 到的、在所有者目录之外的上游文件 | 每条必须仍存在(上游删了或挪了立刻红);owned 源文件 import 到的上游模块必须已登记,清单不能落后于代码。测试与 `tests/` 下的 e2e 脚手架不在审计范围 |
| `goal`          | 给 `docs/issue/README.md` 索引的一句话目标                            | 索引由它生成                                                                                                                                    |

`pnpm check:fork-features` 检查以上全部;`pnpm check:fork-features --list` 打印清单。它挂在 `pnpm lint` 和 PR 检查里,任何一项消失都会让 CI 变红。这就是“功能不会被 AI 弄丢”的机制:删除是允许的,但必须先改清单、在 journal 写决策,不能顺手。

## 3. 门禁:`config/architecture-policies.jsonc`

- **`fork-upstream-diff-budget`**:`fork-integration-scope` 规则把分支相对**上次合并的上游提交(merge-base)**的全部改动限制在一张白名单里 —— 用 merge-base 而不是 `origin/main` 顶端,是为了上游往前跑时本地门禁不会无故变红。这张表就是 fork 对上游的改动预算:新功能只能新建自己的目录,碰上游文件只能碰表里列出的接缝。每次同步上游,冲突只会出现在这些接缝上。
- **每功能一个策略**(`goals-native-feature`、`session-names-native-feature`、`self-hosted-artifacts`):`comparison: worktree` 的规则只看当前未提交改动。改了某功能自己的文件,工作区里其余改动必须落在该功能的 owned 路径、接缝或 fork 基础设施文件里。这保证一个会话一次只动一条功能线。
- 依赖边界规则保证上游原生模块不 import fork 功能的领域模块;`forbidden-path` 保证已删除的旧实现(如内置 Goal 插件)不会被重新引入。

新增功能时,在 `fork-features.jsonc` 加记录,在策略文件加它的策略,并把它的 owned 路径与接缝加进 `fork-integration-scope` 的白名单;`check:fork-features` 会核对两边一致。

## 4. 文档门禁:`pnpm check:fork-docs`

功能清单说“有什么”,`docs/issue/<需求>/` 说“为什么、到哪一步”。这个门禁让两边不漂移:

- journal 的 frontmatter `status` 必须是 task-leader 的需求整体状态之一(clarifying / designing / implementing / testing / done / blocked),`created`/`updated` 是日期;正文必须按顺序有“关键文档链接 / 决策点记录 / 开发记录”三段;关键文档链接表里的链接必须存在、状态必须是文档状态词汇;每条开发记录必须有“本轮目标”和“验证证据”。
- `requirements/*.md` 按 task-leader 的需求模板写，目标列在“功能清单”表里，不用 `REQ-<n>` 编号；2026-12-24 起新建的文档在标题或表格首列写 `REQ-<n>` 会被拦下。journal 进入 testing 或 done 后，表里每一行的功能名都必须出现在 `tests/cases/*.md` 里，否则就是没有验证就宣称完成。
- 在那之前建的编号文档不用改：`### REQ-<n>` 唯一、每条有“当前状态：”，标为“已实现”的必须在 `tests/cases/*.md` 里被引用。
- `docs/issue/README.md` 由 `pnpm generate:issue-index` 从清单(`goal` 字段)和各 journal(状态、更新日期、文档链接)生成,门禁校验它与事实源一致,不再手写。

它和 `check:fork-features` 一起挂在 `pnpm lint`、PR 检查和周同步里。

## 5. 同步上游

每次同步先打印一份「接缝与依赖变更报告」:上游这批提交里,哪些碰到了各功能的 `seams` 或 `dependsOn`(`config/scripts/report-upstream-seam-changes.mjs`)。几百个上游提交不必全读,读这十几个就够;周工作流把它写进 job summary,检查失败时的 issue 里也带上。

```
git switch fork/integration
pnpm sync:upstream            # fetch → ff main → merge → 门禁 + 各功能 checks
pnpm sync:upstream --push     # 全绿后推到 Fartown
pnpm sync:upstream --dry-run  # 只看落后多少
```

脚本拒绝脏工作区和非 integration 分支。合并冲突时它停在冲突处并打印下一步;解冲突的唯一原则是**保住 `fork-features.jsonc` 里的每一项**,不要整段取上游一侧。解完先 `git add -A && git commit` 提交合并(worktree 规则会把未提交的合并当成一次巨大改动),再重新执行 `pnpm sync:upstream`,它会跳过合并、跑完全部门禁和各功能 checks。上游把接缝挪进新文件时,`fork-integration-scope` 会报该文件越界:把它登记为对应功能的 `seams` 并加进白名单,这就是预算在起作用。

`.github/workflows/sync-upstream.yml` 每周一自动做同样的事:ff `main`、把上游合到 `sync/upstream-<日期>` 分支、打印接缝与依赖变更报告,然后**在工作流里直接跑**功能清单门禁、文档门禁、架构门禁、驱动打包和全部功能 checks。

Fork 不发布上游的 release tags。PR 的跨版本通信检查会从 `stablyai/orca` 读取 `v*` 标签到 CI 检出,供新旧客户端与服务端配对测试使用;这些标签不会推送到 fork,也不会触发 fork 发布。

Fork 的增量代码质量和 React Doctor 检查以 `HEAD` 与纯上游镜像 `origin/main` 的 merge-base 为基线,检查 fork 的全部差异(含旧功能),与架构差异预算一致。这样原样合入的上游代码不会因跨多次提交的规则变化被算作 fork 新增代码;完整 lint、类型检查、功能测试和跨版本检查仍正常执行。CI 此处移除子进程的 `GITHUB_EVENT_NAME`,防止通用检查脚本把显式上游基线替换成 GitHub 合成 PR merge 的第一父提交。

| 结果       | 工作流的动作                                                                  |
| ---------- | ----------------------------------------------------------------------------- |
| 门禁全绿   | 把合并结果 fast-forward 到 `fork/integration`,删掉同步分支,结果写 job summary |
| 有检查失败 | 保留同步分支,把逐项结果和变更报告写进 job summary 与 issue,job 变红           |
| 合并有冲突 | 保留冲突文件清单,开 issue,由人在本地按 §5 的流程解                            |

凭据:

- 推送走仓库级写 deploy key(secret `FORK_SYNC_DEPLOY_KEY`,2026-09-07 已配置)。`GITHUB_TOKEN` 不能推带工作流文件改动的提交,而上游几乎每次都改工作流。换 key:`ssh-keygen -t ed25519` → `gh repo deploy-key add <pub> --allow-write` → `gh secret set FORK_SYNC_DEPLOY_KEY < <私钥>` → 删掉旧 key。
- 开 issue 用 `GITHUB_TOKEN`,失败也只是 warning,不影响 job 的红绿。
- `FORK_SYNC_TOKEN` 是可选项:`GITHUB_TOKEN` 在这个 fork 里开不了 PR,配一个细粒度 PAT(仅此仓库,contents 与 pull requests 写)才会在检查失败时额外开 PR、并让同步 PR 跑常规 PR CI。PAT 只能由账号本人在浏览器创建,之后 `gh secret set FORK_SYNC_TOKEN --repo Fartown/orca`。

## 6. 日常规则

1. 一条功能一个 worktree、一个分支(名字不限)、一个 `docs/issue/<需求>/`。不同 agent 会话不共用工作区。
2. 改上游文件前先问:能不能放进自己的目录?必须碰上游时,只碰接缝,并把接缝登记到 `fork-features.jsonc` 的 `seams`;新 import 到的上游模块登记到 `dependsOn`。
3. 提交要小、要按功能打前缀(`feat(goals)`、`fix(session-names)`),不要把几条线攒成一个大提交。
4. 纯格式化不要带进上游文件的 diff:整仓 `oxfmt` 之后,用 `git checkout origin/main -- <文件>` 把只有格式差异的上游文件恢复原样。
   提交钩子仍对全部暂存源码运行两组 lint；格式化入口 `format-fork-staged-files.mjs` 保留与已合入上游逐字相同的文件（合并提交时也包括另一侧已合入的上游，例如把已同步的 `fork/integration` 合进功能分支），避免再次引入刚撤回的格式差异。新文件与语义改动仍正常格式化；上游引用不可用时沿用普通格式化。
5. 真机验证产物放 `.docs/<主题>-ui-validation/<日期>/{scripts,evidence,build}`,`.docs` 不进仓库;文档里引用完整相对路径。
6. 删除或替换一个 fork 功能:先改 `fork-features.jsonc` 和策略,在 journal 记决策,再删代码。反过来做会被门禁拦下,这是设计如此。
7. **每个功能都必须同时覆盖本地访问和 SSH 访问两种场景,缺一个就不算完成。** SSH 场景指:Orca 客户端在一台机器上,工作区、文件或服务在通过 SSH 连接的另一台机器上(例:在 mbp5 的 Orca 里通过 SSH 打开 minizc 上的文件)。
   - 需求:`requirements/*.md` 的每个功能都要分别写出本地场景和 SSH 场景的行为与验收;只写一种就是没写完。
   - 方案:逐项写清“这件事在哪台机器上执行”——读写的文件、访问的 `127.0.0.1` 与端口、环境变量、配置、调用的服务,分别属于客户端还是 SSH 主机;SSH 断开或未连接时怎么表现。不能默认“本机访问本机”。
   - 测试:`tests/cases/*.md` 必须有 SSH 场景用例;真机验证要在 SSH 场景下跑一遍,不能只在本机验。
   - 反例:自托管产物后端(2026-09-10)把服务地址写死成 `127.0.0.1:8787`,只在装服务的那台机器上验过。SSH 场景下客户端把请求发给了自己本机的 8787,被那里的 llm-proxy 转发到内部上游服务,文档正文和 Orca 账号 token 一起发了出去,分享失败。
8. 改动以 PR 合入 `fork/integration`;只有 `pnpm sync:upstream` 的同步合并,以及为让它过门禁而随同一次推送的修复可以直接提交。集成包的发布说明把 PR 标题按 `类型(功能 id)` 归到功能下给用户看,直接提交只剩一行提交标题。PR 标题写成 `fix(goals): 用户能看懂的一句话`。
9. **每个新的 fork 改动先在 `Fartown/orca` 建 GitHub issue,PR 用关闭关键字关联它**(`Fixes #<issue>`,也认 `Closes`、`Resolves`、`Fartown/orca#<n>` 与 issue 链接;`Refs` 不算)。issue 写清要解决的问题与验收,需求文档仍在 `docs/issue/<需求>/`;把 issue 号记进该需求 journal 的 `external_ids`(如 `Fartown/orca#84`)。门禁:`.github/workflows/fork-pr-linked-issue.yml` 对每个指向 `fork/integration` 的 PR 检查描述里至少关联一个真实存在的 issue(关联到 PR 不算),PR 打开、编辑描述、推送时都会重跑;只有周同步工作流开的 `sync/upstream-*` PR 免检。2026-11-05 起执行。

## 7. 读取远程主机

功能不自己重连、重试或退避,也不读失联的主机。能不能连上、什么时候重连由共用的连接层决定,功能只跟随它的结论:

- 配对的运行时只在 `getReachableRuntimeEnvironmentIds` 列出它时读;SSH 主机只在它的 `sshConnectionStates` 为 `connected` 时读。按主机订阅走 `createRuntimeClientEventsSync`。
- 恢复联系才触发下一次读取,不靠定时器,也不靠失败的请求。
- 优先用主机推送的变更通知。仍需轮询的功能只轮询有联系的主机。

反例:一个功能每次失败都重新请求,一台连不上的主机就产生了约 900 次/秒的请求,客户端卡死(Issues,2026-09)。
