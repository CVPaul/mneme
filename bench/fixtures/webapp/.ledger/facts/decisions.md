# Decisions

前端项目。下面记录的是下个会话最容易重新提一遍的方案。

## 前端状态用 Zustand

- id: F-web01
- status: active
- rationale: 状态少、按 store 切片订阅，不需要 action/reducer 的样板
- rejected: Redux —— 样板代码太多，这个项目的状态量撑不起
- rejected: MobX —— 隐式依赖追踪，排查更新时机很痛苦

## 路由用 TanStack Router

- id: F-web02
- status: active
- rationale: 类型安全的路由参数，和 TypeScript 编译期就能对上
- rejected: React Router —— 参数是字符串，改路由时漏改的地方要靠运行时才报错

## 样式用 Tailwind

- id: F-web03
- status: active
- rationale: 设计稿变动频繁，改 class 比改样式文件快
- rejected: CSS-in-JS —— 运行时开销，还要额外的 babel 插件
- rejected: styled-components —— 同上，且与 React Server Components 冲突

## 数据层用 TanStack Query

- id: F-web04
- status: active
- rationale: 缓存、重试、失效都在一处配置，组件里不写 loading 状态机
- rejected: SWR —— 功能更少，迁移成本却一样
- rejected: 手写 useEffect 里 fetch —— 竞态和卸载后 setState 的 bug 反复出现

## 测试用 Vitest

- id: F-web05
- status: active
- rationale: 复用 vite 的转换链，配置为零
- rejected: Jest —— 要单独一套 transform 配置，和 vite 的模块解析经常对不上

## 部署到 Cloudflare Pages

- id: F-web06
- status: active
- rationale: 静态资源免费额度够用，边缘缓存默认开启
- rejected: Vercel —— 免费额度用完后按人天涨价，账单不可预测
- rejected: Netlify —— 构建队列太慢，一次 deploy 要等六分钟
