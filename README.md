# 就这个｜选择困难救星 (eat-sth)

一个轻量、纯前端的「今天吃什么 / 喝什么」随机抽选小工具，使用 **Next.js App Router + React 19 + TypeScript** 构建，部署于 **Vercel**。所有自定义选项与抽选历史均保存在浏览器本地（`localStorage` + `IndexedDB`）。

## 环境要求

- Node.js `>=22.13.0`
- npm（项目使用 `package-lock.json` 作为唯一锁文件）

## 常用命令

```bash
npm install        # 安装依赖
npm run dev        # 启动本地开发服务器
npm run lint       # 运行 ESLint 检查
npm run typecheck  # 运行 TypeScript 类型检查
npm run build      # 构建生产包
npm run start      # 运行生产服务
```

## 目录结构

```text
app/            # Next.js App Router 页面、布局与全局样式（/ 与 /history）
components/     # 复用 UI 组件（页面外壳、筛选下拉、选项管理弹窗等）
lib/            # 领域类型、内置清单、纯工具函数、本地存储与图片缓存
public/         # 静态资源（favicon.svg）
next.config.ts  # Next.js 配置
vercel.json     # Vercel 部署配置
```

## 部署

项目通过 [vercel.json](./vercel.json) 以标准 Next.js 项目部署到 Vercel：

- Framework: `nextjs`
- Build Command: `next build`
