# 不变量

## 密钥永不进入仓库

- id: F-inv01
- status: active
- rationale: clone 在事实上是永久且公开的，一旦落进历史，每个 fork 都会带着它
- rejected: 为了方便提交 `.env` — 一次 clone 泄漏全部密钥
- rejected: 把密钥存进数据库 — 它们会出现在 dump 和备份里

把这个示例换成你项目自己的硬性规则。每条都要写出它否决的替代方案：
没有否决项的不变量拦不住任何人重新决策。
