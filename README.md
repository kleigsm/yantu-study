# 研途 · 考研学习台

面向 408 + 数二备考的本地优先学习台：专注计时、今日任务、错题/知识点复习排期、学习统计、JSON 备份。纯静态前端，无构建步骤、无外部依赖。

## 本地打开

方式一：直接双击 `index.html`（能用，但没有离线缓存/手机安装能力）。
方式二（推荐）：在本文件夹启动一个本地服务器：

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

浏览器打开 <http://127.0.0.1:8765/>。

## 部署到 GitHub Pages（手机也能用）

本目录是独立仓库内容，可直接推到 GitHub 并开启 Pages：

```powershell
gh repo create yantu-study --public --source . --remote origin --push
gh api -X POST repos/kleigsm/yantu-study/pages -f 'source[branch]=main' -f 'source[path]=/'
```

部署地址：<https://kleigsm.github.io/yantu-study/>。手机上用 Chrome 打开后可「添加到主屏幕」，作为 PWA 使用。

## 数据存在哪里

- 所有学习数据保存在当前浏览器的 `localStorage`（键：`yantu-state-v1`）。
- **没有接后端之前，电脑和手机各自的数据是独立的**。请用「设置 → 导出 JSON」迁移或备份；云同步（Supabase）是下一阶段。
- 清浏览器数据会清掉本机记录，建议每周导出一次。

## 功能说明

### 今日
- **专注计时**：选科目 → 开始；可暂停/继续/结束。状态存在本机，刷新不会丢；结束时自动记入学习记录（不足 1 分钟不记录）。
- **手动补录**：忘记计时可以补一段。
- **今日任务**：每天 3 件最重要的事；未完成的旧任务会继续显示。
- **每日复盘**：今天最大的问题、明天第一件事。

### 复习
- **新增**：错题 / 知识点 / 公式，写「一句话要点」作为答案；新条目立即进入今日复习。
- **今日复习**：先回忆 → 显示答案 → 自评。
  - 忘了：阶段归零，明天再来；
  - 模糊：明天再来，阶段不变；
  - 记得：进入下一阶段，间隔 1 → 3 → 7 → 14 → 30 → 60 → 120 天。
- **题库**：搜索、按科目/类型筛选、编辑、删除。

### 统计
- 今日/累计/本月学习时长、连续学习天数、待复习数；
- 近 14 天学习柱状图、近 7 天各科时长、错因分布、近 12 周热力图。

### 设置
- 修改初试日期与每日目标；
- 导出/导入 JSON 备份；
- 查看当前数据条数。

## 文件结构

```text
site/
  index.html              页面结构
  styles.css              样式（含移动端适配）
  app.js                  全部逻辑（状态、渲染、交互、存储）
  manifest.webmanifest    PWA 清单
  sw.js                   Service Worker（网络优先 + 离线缓存）
  icons/                  应用图标
  supabase/schema.sql     下一阶段云同步的数据库结构（可选）
```

## 下一阶段：云同步

计划使用 Supabase（PostgreSQL + Auth + RLS）：
1. 新建 Supabase 项目；
2. 在 SQL Editor 执行 `supabase/schema.sql`；
3. 把 Project URL 与 anon key 填进应用的同步设置（接入时再加 UI）。

当前版本不联网。
