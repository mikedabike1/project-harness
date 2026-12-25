---
name: crap-analysis
description: >-
  Runs the JSON CRAP (Change Risk Anti-Patterns) analysis script, refactors high-risk
  hotspots with accompanying tests, verifies improvements, and writes a markdown report
  summarizing production code changes and rationale (excluding tests from the report).
  Use when the user asks to run CRAP analysis, reduce code complexity/risk, or generate
  a CRAP report.
---

# CRAP Analysis & Remediation Skill

Use this workflow to measure Change Risk Anti-Patterns (`CRAP(m) = CC(m)^2 * (1 - cov(m))^3 + CC(m)`),
remediate the highest-risk functions, verify with tests, and produce a concise markdown report.

## Steps

1. **Capture baseline CRAP JSON**
   Run the analysis script from the workspace root:
   ```bash
   node --disable-warning=ExperimentalWarning scripts/crap-analysis.js --out /tmp/crap-before.json
   ```
   (Or run via `npm run crap -- --out /tmp/crap-before.json`.)

2. **Inspect hotspots**
   Review the top entries in `functions` (especially `risk: "high"` where `crap >= 30`, and notable `"medium"` functions where `crap >= 15`). Note each hotspot's:
   - `file`, `name`, `line`–`endLine`
   - cyclomatic complexity (`cc`)
   - line coverage (`coverage`)
   - `crap` score

3. **Perform fixes (production code + tests)**
   - Refactor high-CRAP functions to reduce cyclomatic complexity (extract focused helpers, simplify branching, replace repeated conditional chains with lookup maps or early returns).
   - Add or expand unit/integration tests covering uncovered error paths and edge cases so risk drops without sacrificing correctness.
   - Keep external behavior and API contracts intact.

4. **Verify and capture updated CRAP JSON**
   ```bash
   npm test
   node --disable-warning=ExperimentalWarning scripts/crap-analysis.js --out /tmp/crap-after.json
   ```
   Confirm all tests pass and compare baseline vs. updated scores for the targeted functions and overall summary.

5. **Produce markdown report**
   Write `CRAP_REPORT.md` (or the path requested by the user) summarizing:
   - Overall baseline vs. updated metrics (line coverage, avg/max CRAP, risk tier counts)
   - Each **production code change** made, before/after CRAP/CC metrics, and **why** the change lowers risk
   - Any remaining hotspots worth future attention

   **Important:** Do **not** include test file additions, test descriptions, or test diffs in the markdown report. Keep the report focused strictly on the production code changes and their rationale.
