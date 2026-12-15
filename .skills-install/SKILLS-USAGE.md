# 技能使用清单

覆盖本轮装的 **ponytail（6 个）** 和 **mattpocock/skills（25 个）**。

## 0. 先搞懂机制（这步不做，后面全白搭）

DSH 的技能有两个独立开关，决定「谁能调用它」：

| | 模型可调用 | 仅用户可调用 |
|---|---|---|
| 谁会主动用它 | 模型自己判断任务匹配 | 只有你 |
| 模型能看到它吗 | 能（在会话技能目录里） | **看不到，完全不知道它存在** |
| 触发方式 | 说任务 / 点名 / `/名字` | **只有 `/名字`** |

- **ponytail 的 6 个**：全部两种入口都可用（上游没设 `disable-model-invocation`）。
- **mattpocock 的 25 个**：11 个模型可调用，**14 个仅用户可调用**。

**最可靠的入口：在输入框打 `/`**，菜单会同时列出宿主命令和技能，选一个即可。不用背名字。

三种调用方式：

| 方式 | 怎么做 | 对哪些技能有效 |
|---|---|---|
| `/` 菜单 | 打 `/` → 菜单里选 | 全部 31 个 |
| 手打 | 直接打 `/技能名`（任意位置、前后留空白） | 全部 31 个 |
| 自然语言 | 说出名字，或描述任务让它自己匹配 | 只有模型可调用的 17 个 |

三条硬规则：

1. 名字必须**完全一致**（kebab-case），`/grill-with-docs` 不能写成 `/grillWithDocs`。
2. 与宿主命令**同名时命令优先**，技能会被挡住。
3. **以 `/` 开头的行不会被当成普通提示词发给模型**——打错了不会"糊弄过去"，而是被拒绝。

> 想知道当前到底有哪些宿主命令，打一个 `/` 看菜单就是权威答案，别猜。

## 1. ponytail —— 让 agent 用最懒的方式写代码

### 立刻可用

```
/ponytail            # 开启，默认 full
/ponytail lite       # 只提示更懒的替代方案，不强制
/ponytail ultra      # YAGNI 极端主义，先质疑需求本身
/ponytail off        # 关掉
stop ponytail        # 同上，自然语言也行
normal mode          # 同上
```

也可以不说 `/ponytail`，直接说「**用 ponytail**」「**be lazy**」「**最简单的方案**」「**别过度设计**」「**yagni**」——模型可调用，它会自己接住。

核心是那把**梯子**：这需求真的需要存在吗 → 代码库里已经有了吗 → 标准库能做吗 → 平台原生功能覆盖了吗 → 已装的依赖能解决吗 → 能一行吗 → 才轮到写最小实现。

### 5 个一次性工具

| 命令 | 作用 | 输出 |
|---|---|---|
| `/ponytail-review` | 审查**本次 diff** 的过度设计 | 每行一条：位置、删什么、用什么替代 |
| `/ponytail-audit` | 审查**整个仓库** | 排序后的可删除清单 |
| `/ponytail-debt` | 收集所有 `ponytail:` 注释 | 技术债台账 |
| `/ponytail-gain` | ponytail 的实测收益 | 代码量/成本/速度记分牌 |
| `/ponytail-help` | 速查卡 | 参考表 |

前四个都是**只报告不改代码**。

### `ponytail:` 注释约定

ponytail 允许为了偷懒而故意留坑，但要求你在代码里标记，注明**天花板**和**升级路径**：

```js
// ponytail: 全局锁，单进程够用；要并发时换成按 key 的分片锁
```

`/ponytail-debt` 就是把这些收成台账，防止「以后再说」变成「永远不说」。

### ⚠️ 在 DSH 里失效的部分

上游 ponytail 是个**带 hooks 的插件**，靠 `hooks/` 在会话启动时自动激活、并提供 `/ponytail` 这套斜杠命令注册。**DSH 只装了 skills 层，hook 层没有对应实现**，所以：

- **不会在会话启动时自动激活**。想用就得先叫它（它的 description 触发词很宽，模型很容易自己接住，但那是另一回事）。
- **`PONYTAIL_DEFAULT_MODE` 环境变量和 `~/.config/ponytail/config.json` 完全无效**——那是 hook 层读的。要切档位就在对话里说。
- **没有状态栏、没有模式持久化**。说「lite」只对当前对话有效。
- `/ponytail` 能用，是因为它同时是**用户可调用技能**（走 `/名字` 那条路），不是因为上游注册了斜杠命令。

### 想让它全局常驻？

那是**另一件事**：把 ponytail 的规则写进 DSH 的 agent instructions，而不是装技能。要的话告诉我。

## 2. mattpocock/skills —— 一套完整的工程流程

### 第 0 步：先跑一次 setup（必须）

```
/setup-matt-pocock-skills
```

**每个仓库跑一次。** 它会问你三件事，然后写入 `docs/agents/`：

1. **议题存在哪** —— GitHub（默认，用 `gh`）/ GitLab（用 `glab`）/ 本地 markdown（`.scratch/<feature>/`）/ 其他
2. **triage 标签词表** —— 默认五个：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`
3. **领域文档放哪** —— 默认单上下文（根目录一个 `CONTEXT.md` + `docs/adr/`）

`/triage`、`/to-spec`、`/to-tickets` 都依赖这份配置。**不跑它，后面几个技能会缺前提。**

### 主流程：想法 → 上线

```
/grill-with-docs  →  [可选 /prototype 绕行]  →  /to-spec → /to-tickets → /implement（每票一次）
       ↑                                                                        ↓
   访谈打磨想法                                                          内部驱动 /tdd
   产出 CONTEXT.md + ADR                                                 收尾跑 /code-review
```

1. **`/grill-with-docs`** —— 访谈式打磨想法。**在有 git 仓库的目录里就用它**，因为它会把结论沉淀进 `CONTEXT.md` 和 ADR。不在仓库里就改用 `/grill-me`（同样的访谈，不留档案）。
2. **分支：有问题在对话里定不了吗？**（需要跑起来才知道的状态/业务逻辑/UI）→ `/handoff` 带出去 → 开新会话 → `/prototype` → `/handoff` 带回来。
3. **分支：这是跨多会话的工程吗？**
   - **是** → `/to-spec` 转成规格 → `/to-tickets` 拆成 tracer-bullet 票（每票声明 blocking edges）→ 每票单独 `/implement`，**票之间清空上下文**（每票自包含，上一票的上下文可以扔）
   - **否** → 就地 `/implement`
   - `/implement` 内部会驱动 `/tdd`（一次一个红绿切片），收尾自动跑 `/code-review`（Standards + Spec 双轴，并行子代理）

> **上下文卫生**：第 1～3 步保持在**同一个连续上下文窗口**里（到 `/to-tickets` 之前别清、别压缩），让访谈、规格、票建立在同一份思考上。`/implement` 才是每次重开。

### 三条 on-ramp（从别的起点汇入主流程）

| 情况 | 用 | 注意 |
|---|---|---|
| 议题堆积 | `/triage` | **只处理不是你创建的 issue**。`/to-tickets` 产出的票已经是 agent-ready，**别再 triage 一遍** |
| 有东西坏了 | `/diagnosing-bugs` | 它会先逼你建立**紧反馈回路**（一条已经能为这个 bug 变红的命令），再谈假设 |
| 巨大而模糊的工程（一个会话装不下） | `/wayfinder` | 最耗脑力的流程。产出**决策而非交付物**，清雾后**交棒给 `/to-spec`**，别直接跳 `/implement` |

### 维护 / 词汇层

| 命令 | 用途 |
|---|---|
| `/improve-codebase-architecture` | 扫出**深化机会**（deepening opportunities），HTML 报告。选中一个就生成想法，可以带进主流程 |
| `/domain-modeling` | 打磨**领域术语**：质疑模糊词、拆开一词多义、把难回退的决定记成 ADR |
| `/codebase-design` | **模块形状**的词汇（module/interface/depth/seam/adapter/leverage/locality）。`/tdd` 和上面那个都讲这套话 |

后两个是「词汇层」，跑在所有其他技能底下。**词不对的时候才单独叫它们**，否则让别的技能自己拉进来。

### standalone（不在主流程上）

| 命令 | 什么时候用 |
|---|---|
| `/grill-me` | 访谈，但**无状态**。手里没有仓库时用 |
| `/grilling` | 访谈原语本身。只在你想「就要访谈、不要包装」时直接叫 |
| `/resolving-merge-conflicts` | 正在合并/rebase 冲突中。按**意图**逐块解，追到两边的一手来源；**永远不会 `--abort`** |
| `/prototype` | 一个设计问题定不下来。写个用完就扔的小程序回答它。原型会留在 `prototype/<name>` 分支当一手来源 |
| `/research` | 读文档的活外包给**后台 agent**，出带引用的 markdown。你可以继续干别的 |
| `/to-questionnaire` | 卡住的答案在**别人脑子里**。它反过来访谈你「要发给谁、要拿回什么」，然后写份问卷 |
| `/wizard` | 只有**人**能做的步骤：开基础设施、配密钥、点不熟的后台、一次性迁移。生成交互式 bash 脚本 |
| `/wait-what` | **没听懂的时候立刻用**。它用你缺的背景、平实的语言重讲一遍 |
| `/teach` | 跨多次会话学一个概念，当前目录当工作区 |
| `/writing-for-agents` | 写给 agent 看的文档：skill、`AGENTS.md`、被指针指到的文档 |

### 相变边界（phase boundaries）

`ask-matt` 里的「相变边界」是**块与块之间**的决策，五个选项：继续 / 清空 / `/handoff` / 子代理 / `/compact`。

**`/handoff` 的适用面很窄**：只在**换 harness**、**换目录**、**给同事**、或**阶段中途分叉**时用。它买的是**可携带性**，不是省 token。

详细的决策树在 `ask-matt` 技能目录下的 `PHASE-BOUNDARIES.md`，需要时让我读给你。

### 不知道该用哪个？

```
/ask-matt
```

它就是这套技能的**路由表**，直接问它。

## 3. 场景速查表

| 我想…… | 用 |
|---|---|
| 让代码写得更少更简单 | `/ponytail` |
| 查这次改动有没有过度设计 | `/ponytail-review` |
| 查整个仓库有什么能删 | `/ponytail-audit` |
| 看 ponytail 留了哪些临时妥协 | `/ponytail-debt` |
| 打磨一个想法 | `/grill-with-docs`（有仓库）／`/grill-me`（没有） |
| 把当前对话变成规格 | `/to-spec` |
| 把规格拆成有依赖关系的票 | `/to-tickets` |
| 按票把功能做出来 | `/implement` |
| 先写测试再实现 | `/tdd` |
| 审查一个分支／PR | `/code-review` |
| 啃一个难缠的 bug | `/diagnosing-bugs` |
| 议题堆积如山 | `/triage` |
| 大而模糊、一个会话装不下的工程 | `/wayfinder` |
| 一个设计问题定不下来 | `/prototype` |
| 把读文档的活外包出去 | `/research` |
| 要问别人才知道答案 | `/to-questionnaire` |
| 解合并冲突 | `/resolving-merge-conflicts` |
| 只有人能做的一次性配置 | `/wizard` |
| 我没听懂它刚说了什么 | `/wait-what` |
| 系统学一个概念 | `/teach` |
| 写 `AGENTS.md` / skill 文档 | `/writing-for-agents` |
| 统一术语、记 ADR | `/domain-modeling` |
| 设计模块接口形状 | `/codebase-design` |
| 找重构机会 | `/improve-codebase-architecture` |
| 不知道该用哪个 | `/ask-matt` |
| 第一次在这个仓库用 | `/setup-matt-pocock-skills` |
| 把这段对话交接给另一个 agent／目录 | `/handoff` |

## 4. 坑

1. **`/setup-matt-pocock-skills` 没跑就用工程流**——`/triage`、`/to-spec`、`/to-tickets` 会缺前提。先跑。
2. **`/triage` 用在 `/to-tickets` 产出的票上**——别这么干，那些票已经 agent-ready 了。
3. **`/wayfinder` 清雾后直接跳 `/implement`**——会丢掉地图里链接起来的细节，应该走 `/to-spec`。
4. **第 1～3 步中途清上下文**——访谈→规格→票必须同一窗口，否则三者不建立在同一份思考上。
5. **在没仓库的目录里用 `/grill-with-docs`**——它要写 `CONTEXT.md`。没仓库就用 `/grill-me`。
6. **ponytail 的配置文件和环境变量**——在 DSH 里没用，见上面 §1。
7. **技能名和宿主命令撞名**——命令优先。用 `/` 菜单看菜单里到底有什么。
8. **`ask-matt` 里的 `/clear`、`/compact`** 是 Claude Code 的操作。DSH 里对应能力走 GUI 自己的控件（我没逐个验证 DSH 有哪些同名宿主命令，打一个 `/` 看菜单最准）。

## 5. 想按仓库独立装技能

DSH 的技能目录有优先级，**rank 越小越优先**：

| rank | 位置 | 说明 |
|---|---|---|
| 100 | `<仓库根>/.dsh/skills` | 项目级，**盖过全局** |
| 200 | `<仓库根>/.agents/skills` | |
| 300 | 自定义目录 | |
| 400 | `~/.dsh/skills` | **本轮装在这里** |
| 500 | `~/.agents/skills` | |

「仓库根」= 最近的含 `.git` 的祖先目录。所以当前工作区 `D:\桌面\AYA\aya` 有 `.git`，它的 `.dsh/skills` 会**优先于**全局那份。想给某个仓库单独钉一套技能，放这里就行。
