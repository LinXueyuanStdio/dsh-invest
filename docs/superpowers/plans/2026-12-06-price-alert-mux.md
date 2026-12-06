# Price Alert Mux + Agent Subscription Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** 增加 mux `alerts` kind、core 预警事件流、agent 经 executor session 订阅、浏览器推送 + 轮询兜底。

**Architecture:** core 提供通用 `ctx.investAlertStream`；mux `alerts` planner 订阅它；schedule 在命中/变更/状态转换时 publish。agent 用 executor session 现有 `subscribe` action；浏览器用 `ctx.invest.alerts`，store 收到事件后 refresh。

**Tech Stack:** TypeScript, Cordis, zod, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-price-alert-mux-design.md`

**Status:** implemented (2026-12-06).

## Tasks

- [x] **Core alert stream**：shared types + host pub/sub + provide/export；测试过滤/停止。
- [x] **Mux alerts kind**：`KIND_IDS`、planner、KindInfo、registry；planner 测试。
- [x] **Agent subscription test**：`MuxSessionSubscriptions` + fake broker，kind=alerts 投递/关闭。
- [x] **Schedule publish**：service 增加 `alertStream`，hit/changed/status publish；fake stream 测试。
- [x] **Client push**：`InvestAlertsApi`、mux port、`ctx.invest.alerts`、store.connect；测试 push→refresh。
- [x] **E2E/docs**：价格预警故事 5s 内出现首帧；README/action 描述；`check:all` + e2e。
