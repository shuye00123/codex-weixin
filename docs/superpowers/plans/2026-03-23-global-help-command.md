# Global Help Command Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a top-level `/help` command that lists every supported chat command and make `/codex help` return the same unified help text.

**Architecture:** Keep command handling in `src/orchestrator.ts`. Reuse one help-text builder for both top-level and `/codex` help paths so behavior cannot drift. Cover the change with orchestrator-level tests and sync the README command list.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add regression tests for global help

**Files:**
- Modify: `src/orchestrator.test.ts`
- Test: `src/orchestrator.test.ts`

- [ ] **Step 1: Write the failing test**
Add tests asserting `/help` returns unified help text and `/codex help` returns the same text.

- [ ] **Step 2: Run test to verify it fails**
Run: `node node_modules/vitest/vitest.mjs run --config vitest.config.ts src/orchestrator.test.ts`
Expected: FAIL because `/help` is currently routed to Codex instead of help output.

- [ ] **Step 3: Write minimal implementation**
Update `src/orchestrator.ts` to build one global help string and route both `/help` and `/codex help` to it.

- [ ] **Step 4: Run test to verify it passes**
Run: `node node_modules/vitest/vitest.mjs run --config vitest.config.ts src/orchestrator.test.ts`
Expected: PASS

### Task 2: Sync command documentation

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update command docs**
Document `/help` as a top-level command and keep the supported command list aligned with runtime behavior.

- [ ] **Step 2: Run verification**
Run: `node node_modules/vitest/vitest.mjs run --config vitest.config.ts`
Expected: PASS
