# Launch material

Written to be posted, not admired. Everything here is checkable against the repo:
no invented users, no invented benchmarks. Where a number comes from the bench or
from npm, the source is named.

The one thing this project can say that almost no other tool can: **it refused its
author's own commit, and the author shipped it anyway.** That is the whole pitch.
Lead with it.

---

## 决定（2026-12-11 定，不再重新讨论）

用户没有发布经验，交给我定。我的判断：

**发，但只发一个地方，本周二（12-15）晚上 21:00 北京时间的 V2EX「分享创造」。**

理由：

1. **不发是错的。** 现在的问题不是"没准备好"，是"没人知道"。等真实用户出现再发，是死循环——用户只能从发布来。
2. **首发不选 HN。** HN 奖励"已经有人在用"的项目。一个自评 91%/23 条探针、零确认外部用户的东西，会被正确地当成启发式脚本，然后被更会写英文的人按在地上。V2EX 对"我做了个东西"的容忍度高得多，评论也更具体。
3. **不选掘金。** 掘金是内容分发型，读者期待教程，反馈信号弱，且算法奖励标题党。
4. **周二 21:00。** 工作日晚上是 V2EX 流量高峰，且帖子能在榜上停留到第二天早上。
5. **只发一个地方。** 同时发等于两个地方都敷衍；没有第一批真实反馈就写不出第二版。

发之前必须先过的三关（已过）：

- `npx @xqli02/mneme demo` 在空目录 1.9 秒跑完、零残留 —— 帖子第一句话就是让人这么试
- `mneme init --yes` 从 **274 秒**降到 **15.4 秒**（0.5.9），失败时不再吓人
- 仓库 description 和 topics 已经是"decision ledger / guardrail"，不再卖记忆

**我做不到的一件事**：注册账号、点"发布"。这两步必须你做。其余全部就绪。

---

## 发帖时你要做的，只有三步

1. 打开 v2ex.com，注册（如需）并进入「分享创造」节点，点"创建新主题"
2. 标题 + 正文从下面 **V2EX 正文** 一节整段复制
3. 发布后，把前 10 条评论**原样贴回给我**，我逐条帮你定怎么回

发布后 48 小时内只做一件事：**回评论 + 改 README**。不追 star，不追转发。

---

## 一句话

**中文**：mneme 是一道闸门，不是一层记忆——它把"我们为什么不那么做"写成文件，然后在 agent 又要那么做时返回退出码 2。

**English**: mneme is a guardrail, not a memory layer — it writes down *why* you rejected an approach, then returns exit code 2 when an agent proposes it again.

不要用的表述："AI 记忆系统"、"第二大脑"、"长期记忆"。那是另一个赛道，而且大上下文在那个赛道赢。见 README 的 *What mneme is not*。

---

## V2EX / 掘金 长文

标题候选（按点击诚实度排序）：

1. `我做了一个会拒绝我自己提交的工具，然后它真的拒绝了`
2. `Agent 需要的不是更大的上下文，是一份"这个我们试过了"的清单`
3. `AI 写代码最贵的错误不是写错，是把已经否决的方案又提了一遍`

正文：

> 上个月我让 agent 重构一个模块。它选了 SQLite 做任务队列——这是三周前我们讨论过、并且明确否决的方案，理由写在某个 PR 评论里，早就沉了。它当然不知道。它读不到那次讨论，也不知道自己正在重开一局已经结束的争论。>
> 这不是上下文窗口的问题。我把窗口开到最大，同样的事还是会发生：**被否决的方案，按定义就不在任何文档里**。文档记录的是我们做了什么；决定记录的是我们**没做什么，以及为什么**。后者才需要被继承。
>
> 所以我写了 mneme。它很小：一个 CLI、零依赖、Node 内置模块，把决定存成普通 Markdown 文件——
>
> ```markdown
> ## Task claiming uses PostgreSQL advisory locks
> - id: F-arch02
> - rationale: Row locks serialize claims without an external queue
> - rejected: SQLite — single-writer lock; SQLITE_BUSY under concurrent agents
> - rejected: in-process mutex — does not survive multiple processes
> ```
>
> 关键是最后两行。没有它们，这条事实只是一个主张；有了它们，它才是一条**决定**——因为下一次 agent 打出"s 用 SQLite 做任务队列"时，`mneme check` 能认出这是旧账，`exit 2`。
>
> 最诚实的证据：上线前我自己用了一次真实的提交，它把我的改动拒了。我当时想绕过，因为我知道自己是对的——那一刻我意识到，这道闸门的价值不在于它总是对的，而在于**它逼我把理由写下来才能过去**。
>
> 三个渠道可以让它生效，从软到硬：
> - `AGENTS.md` 里的四条摘要（它读得到，但可以不理）
> - 工具调用前的钩子（`exit 2`，agent 撞墙）
> - git `pre-commit`（`mneme guard`，人撞墙）
>
> 只有第二个和第三个算数。第一个是建议，建议不是护栏。
>
> 现状我很清楚：npm 上每周几十次下载，我核对过曲线，基本是机器人 + 我自己，**没有确认的真实外部用户**。bench 里 23 个探针抓到 21 个、12 个反例 0 误报——这个数字只对那 23 条话术成立，不是"91% 准确率"。
>
> 如果你也遇到过"agent 重提了一个你早就否决的方案"，这就是给你做的。装完 `mneme init`，把一条你真正在乎的决定写成事实，然后故意让 agent 去违反它——看它拦不拦。
>
> 仓库：github.com/CVPaul/mneme　npm：@xqli02/mneme

**（发帖前把这段插到正文第二段，它决定有没有人真的去试）**：

> 不想装东西也能看：`npx @xqli02/mneme demo`，两秒，在一个临时目录里演示拦下三次提案，不碰你的仓库、不写任何文件。

结尾不要加"求 star"。加一句**具体的提问**，比如："你们把否决理由存在哪？PR 评论、Slack、还是根本没存？"——评论区的答案比 star 有用。

---

## Hacker News (English, Show HN)

Title: `Show HN: mneme – a decision ledger that makes coding agents exit 2`

Body:

> I kept hitting the same failure: an agent proposes an approach we rejected three
> weeks ago. The reasoning exists somewhere — a PR comment, a Slack thread — but
> not anywhere an agent reads, and not anywhere I'd find it in six months either.
>
> A bigger context window doesn't fix this. The rejected option is, by definition,
> absent from the docs; docs record what we built, not what we ruled out.
>
> mneme stores decisions as plain Markdown with the alternatives that were turned
> down and why. Then `mneme check "<what you're about to do>"` matches a new
> proposal against those rejected alternatives and exits 2. Three enforcement
> channels, from softest to hardest: a digest in AGENTS.md, a pre-tool hook, and a
> git pre-commit hook. Only the last two are enforcement.
>
> Zero dependencies, Node built-ins, one CLI. Works with pi / opencode / claude
> code / codex / dsh.
>
> The part I'd want to read in someone else's post: it blocked my own commit
> during the release, and I shipped that as the headline. The tool's value isn't
> that it's always right — it's that it makes you write the reason down before you
> go around it.
>
> Numbers, honestly: bench of 23 probes, 21 caught, 0 false positives out of 12
> adversarial near-misses. The threshold is calibrated with a documented 0.08 gap
> between the nearest false positive and the nearest miss, and I declined to move
> it. npm downloads are a bot floor — I have no confirmed external users.
>
> Repo: https://github.com/CVPaul/mneme

HN 注意：不要写 "AI memory"，会被立刻归类到那堆 RAG 项目里并挨骂。第一段必须是**具体事故**，不是架构。

---

## 目录站 / 插件市场

现有的 DSH 插件目录会自动扫 GitHub 上打了 `dsh-plugin` topic 的仓库，人也过一遍。所以最省力的一步是：**给仓库打 topic**，而不是到处填表。

| 位置 | 动作 | 状态 |
|---|---|---|
| GitHub topics | `dsh-plugin` `coding-agents` `guardrail` `decision-log` `opencode` `ai-agents` `nodejs` | ✅ 已打（2026-12-11） |
| dshplugin.sh | 由 topic 自动收录，人工复核 | 等收录，无需操作 |
| awesome-dsh-plugin | 同上 | 等收录，无需操作 |
| awesome-opencode / opencode 生态 | 需要 PR，格式待核对 | 未开始，优先级最低 |

列表文案（字段按各站实际表单再裁剪）：

- **Name**: mneme
- **Tagline**: The decision ledger for AI coding agents — a guardrail, not a memory layer
- **Category**: Developer Tools / Agent Safety
- **Description**: 记录被否决的方案与理由，在 agent 重提旧账时返回退出码 2。三个执行渠道：AGENTS.md 摘要、工具前钩子、git pre-commit。零依赖。
- **Install**: `npm i -g @xqli02/mneme && mneme init`
- **Requires**: Node >= 18，无其他依赖

---

## 发布顺序（一次只发一个地方）

1. **12-15（周二）21:00 — V2EX 分享创造**，只发这一处。
2. **48 小时只回评论、改 README**。不改代码，不加功能，不开新战场。
3. **看信号再决定第二步**：
   - 有 ≥3 个人说"我遇到过这个" → 一周后重写第一段，上 HN（英文）
   - 只有客套 star、没有具体回复 → 说明定位没打中，别发 HN，先改第一段
   - 有人跑了 demo 并指出具体问题 → 那是最值钱的反馈，先修，再发别处
4. **HN 只在有真实用户评论之后发。** HN 只有一次初印象，用在一个没人认识的工具上不划算。

一篇帖子只讲一件事。同时在三个地方发，等于三个地方都敷衍。

---

## 前 24 小时的回复原则

用户没有发布经验，所以这里给的是**能照做的话术**，不是姿态。

1. **先说"对，这个确实没做"**，再解释。评论区里指出问题的人，是在免费帮你做 QA；辩赢了没有奖品。
2. **每条回复不超过三行。** 长回复等于防御。
3. **遇到"为什么不直接用 X"** → 承认 X 更好，然后说清楚 mneme 管的不是同一件事（记录被否决的方案 vs 检索已有的文档）。不要贬低任何替代品。
4. **遇到"这不就是 AGENTS.md 吗"** → 这是最可能的评论，也是 README 第 100 行要改的地方。回答完顺手去改 README。
5. **遇到有人贴出自己的场景** → 追问细节（他们团队把否决理由存在哪），不要顺势推销。
6. **不回复纯情绪评论。** 一句"谢谢"足够。
7. **当天不做任何代码改动**，只记录。情绪中改代码，第二天一定后悔。

---

## 会被问到的问题，先想好

| 问题 | 回答要点 |
|---|---|
| 这和 CLAUDE.md / AGENTS.md 有什么区别 | AGENTS.md 是建议，agent 可以不理；`check` 返回 exit 2，钩子和 pre-commit 会真的拦住。摘要只是最软的那层 |
| 为什么不直接放进大上下文 | 被否决的方案不在任何文档里，窗口再大也读不到。这是记录缺失，不是召回不足 |
| 91% 准确率？ | 不说这个数字，说"23 条探针抓到 21 条，12 条近似反例 0 误报"——只对这份语料成立 |
| 谁来维护这些事实 | 提议由 agent 做，批准只能是人（`mneme review --approve`）。这是设计，不是限制 |
| 会不会误拦 | 会。文档里写了 `--no-verify` 和 `MNEME_CONFLICT_THRESHOLD`，以及最近误报的分数（0.25）——误拦时你能算出它为什么拦 |
| 为什么零依赖 | 要在客户机、CI、锁定环境里跑；一个 `npm i` 带来的传递依赖比这个工具的代码还多 |
