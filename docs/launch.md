# Launch material

Written to be posted, not admired. Everything here is checkable against the repo:
no invented users, no invented benchmarks. Where a number comes from the bench or
from npm, the source is named.

The one thing this project can say that almost no other tool can: **it refused its
author's own commit, and the author shipped it anyway.** That is the whole pitch.
Lead with it.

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

> 上个月我让 agent 重构一个模块。它选了 SQLite 做任务队列——这是三周前我们讨论过、并且明确否决的方案，理由写在某个 PR 评论里，早就沉了。它当然不知道。它读不到那次讨论，也不知道自己正在重开一局已经结束的争论。
>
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
| GitHub topics | `dsh-plugin` `coding-agents` `guardrail` `decision-log` `opencode` `mcp-alternative` | 待打（`gh` 或 REST API） |
| dshplugin.sh | 由 topic 自动收录，人工复核 | 打了 topic 等收录 |
| awesome-dsh-plugin | 同上 | 同上 |
| awesome-opencode / opencode 生态 | 需要 PR，格式待核对 | 未开始 |

列表文案（字段按各站实际表单再裁剪）：

- **Name**: mneme
- **Tagline**: The decision ledger for AI coding agents — a guardrail, not a memory layer
- **Category**: Developer Tools / Agent Safety
- **Description**: 记录被否决的方案与理由，在 agent 重提旧账时返回退出码 2。三个执行渠道：AGENTS.md 摘要、工具前钩子、git pre-commit。零依赖。
- **Install**: `npm i -g @xqli02/mneme && mneme init`
- **Requires**: Node >= 18，无其他依赖

---

## 发布顺序（一次只发一个地方）

1. **V2EX / 掘金**（中文，先发）— 48 小时内读完评论，改 README 里被误解的地方。
2. **打 `dsh-plugin` topic** — 零成本，等目录站收录。
3. **HN**（英文，一周后）— 用中文帖的评论区反馈重写第一段。

一篇帖子只讲一件事。同时在三个地方发，等于三个地方都敷衍。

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
