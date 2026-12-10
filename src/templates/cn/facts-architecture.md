# 架构

## 单一入口，不做构建步骤

- id: F-arch01
- status: active
- rationale: 工具必须能在只装了 node 的 clone 里直接跑起来，所以源码和进程之间不能夹任何东西
- rejected: 安装时编译 TypeScript — 在零依赖安装里塞进一套工具链
- rejected: 用 esbuild 打包 — 发布出去的不再是被审阅过的那份源码
- rejected: 用 rollup 打包 — 同样的取舍，依赖还更重

每个二级标题一条决策，并且写下它否决了什么、为什么否决。
`mneme audit` 会把"只是主张、还不是决策"的条目列出来。
