# AGENTS.md — 本仓库的协作规则

> 给在本仓库工作的自动化智能体的通用规则。人类贡献者也建议读一遍。

## 分支模型

```
dev ──┬─────────────────────────────────────────────────►  (长期)
      │
      ├─ feature/<name-a>              ← 集成分支：每个功能一条，可以几条并行
      │      ▲   ▲
      │      │   └────── feat/<slug-2>
      │      └────────── feat/<slug-1>
      ├─ feature/<name-b>
      └─ feat/<slug>                   ← 不属于某个功能的改动，直接提 PR 到 dev
prod  ← 由维护者从 dev/staging 晋升
```

- `dev` / `staging` / `prod` 是长期分支，**只能由维护者推动**。
- 每个功能从最新的 `dev` 新开一条集成分支 `feature/<name>`。几个功能可以同时各有一条，不设长期共用的集成分支。
- 子任务在 `feat/<slug>` 上做：从所属的 `feature/<name>` 拉出，PR base 也是这条集成分支，**不是** `dev`。
- 不属于某个功能的改动，`feat/<slug>` 可以直接从 `dev` 拉出、提 PR 到 `dev`。
- 子任务 PR（`feat/*` → `feature/<name>`）在本地门禁全过、所有评论处理完、`claude-review` 在最新提交上成功跑完后可以合并，
  智能体也可以合。`claude-review` 被跳过（skipped）不算成功；先等 `pr-agent-claude` 也跑完，再确认评论都已处理。
  集成分支没有分支保护，GitHub 不会拦，合并前自己确认。
- 合并到 `dev` / `staging` / `prod`、打 tag、改仓库设置，只由维护者做。

## 绝对不要做的事

1. **不要 push 到 `dev` / `staging` / `prod`**。
2. **不要自动把任何 PR 合并到 `dev`** —— 必须由维护者审核合并。
3. **不要修改 `.github/workflows/claude-review.yml`、`deepseek-review.yml`、`pr-agent.yml` 或 `pr-agent-claude.yml`**（评审基础设施；它们是 `Synchain-oss/ci-workflows@v2` 中央 workflow 的薄调用）。未经 owner 授权不得改动；2026-10-18 的迁移已获 owner 授权；新增 `pr-agent-claude.yml`（第二路 pr-agent，Claude Haiku 5.5，与 DeepSeek 那一路交叉验证）是维护者决定，已获授权。
4. **不要提交** `data/`、`.env`、`.browser-profile/`、`screenshots/`、任何 Minerva 页面 HTML 样本。
5. **不要在没有任务授权时修改 `package-lock.json`**。

## 本地门禁（提交前必跑）

```powershell
$env:npm_config_cache = "<repo 上一级的 .npm-cache>"
npm run lint
npm run typecheck
npm test
npm run build:web
```

全部必须通过。改动行为时要**新增**测试用例，不能只靠既有用例。

## 测试与国际化

- 单元测试：`vitest`。node 侧在 `packages/{shared,server}/src/**/*.test.ts`，web 侧在 `packages/web/src/**/*.test.tsx`。
- 用户可见文案**一律走 i18n**：`packages/web/src/i18n/index.ts` 里的 `en` / `zh` / `fr` 三份字典必须同步，`en` 是类型基准（`const zh: typeof en`）。
- 新增 i18n 键时只动自己功能命名空间下的键，避免与其他分支冲突。

## CI 触发矩阵（详见 `docs/CI.md`）

| PR base                            | 跑什么                                                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `dev` / `staging` / `prod`         | 全量 CI（lint / typecheck / prettier-changed / test / web build）+ branch gate；base=`dev` 时首次 opened 额外跑 preview e2e 与 Lighthouse |
| `feat/**` / `feature/**`（子支线） | **不跑全量 CI** —— 本地跑 gates；Claude review 与 `pr-agent-claude` 照常跑（`pr-agent` 只在 base=`dev` 时跑）                             |

## PR 要求

- 标题用 Conventional Commits：`feat(scope): ...` / `fix(scope): ...` / `ci: ...` / `docs: ...`。
- 描述必须写：改了什么、为什么、本地门禁结果、风险与回滚、reviewer 重点。
- 合并前必须处理完 PR 上的**所有**评论（含机器人），逐条回复处置结论。

## 标签

词表的唯一真源是 [.github/labels.json](./.github/labels.json)，各标签的判据见[组织标签标准](https://github.com/Synchain-oss/ci-workflows/blob/main/labels/README.md)。不要在 GitHub 上临时新建词表外的标签。

- agent 开 issue：恰好一个 `type/` 加一个 `prio/`，不打 `status/needs-triage`（它只由 issue 模板自动打）。
- 评审里留到以后做的意见，开 issue 时另加 `source/review`。
- PR 同样恰好一个 `type/` 加一个 `prio/`，有关联 issue 时沿用它的。

## 产品约定

- 本工具复用用户已登录的 Minerva 浏览器会话，是**单用户本地应用**。
- 所有浏览器操作之间要有人类化的随机间隔（见 `packages/server/src/util/pacing.ts`），这是反检测与尊重学校服务器的设计要求，**不要为了提高速度去掉它**。
- 涉及真实注册的代码路径必须保持 dry-run 可用。
