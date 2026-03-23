# Compact Thread List Formatting Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `/codex threads` show a compact thread summary by truncating thread preview text and long working directories.

**Architecture:** Keep the change inside `src/orchestrator.ts`, because `/codex threads` formatting already lives there. Add focused helpers to shorten thread titles to the first 20 characters and shorten long `cwd` values by preserving the start and end with an ellipsis in the middle. Lock the behavior with orchestrator tests.

**Tech Stack:** TypeScript, Vitest, Node.js

---

### Task 1: Add regression tests for compact thread output

**Files:**
- Modify: `src/orchestrator.test.ts`
- Test: `src/orchestrator.test.ts`

- [ ] **Step 1: Write the failing test**
Add a `/codex threads` test case with long `title` and `cwd` values and assert the formatted output uses a 20-character title preview and a middle-ellipsis path.

- [ ] **Step 2: Run test to verify it fails**
Run: `npm test -- src/orchestrator.test.ts`
Expected: FAIL because `/codex threads` currently prints the full title and full cwd.

- [ ] **Step 3: Write minimal implementation**
Update `src/orchestrator.ts` with small helpers that compact the thread title and cwd before building the response text.

- [ ] **Step 4: Run test to verify it passes**
Run: `npm test -- src/orchestrator.test.ts`
Expected: PASS

### Task 2: Verify the changed command surface

**Files:**
- Modify: `README.md` if command behavior description needs clarification

- [ ] **Step 1: Verify current docs**
Only update docs if the new compact display changes user-facing expectations enough to be worth mentioning.

- [ ] **Step 2: Run full verification**
Run: `npm test`
Expected: PASS
