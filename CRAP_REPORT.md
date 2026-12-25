# CRAP Analysis Report

**Formula:** `CRAP(m) = CC(m)^2 * (1 - cov(m))^3 + CC(m)`  
**Risk thresholds:** High ≥ 30 · Medium ≥ 15 · Low < 15

## Summary

| Metric | Before | After | Delta |
| :--- | :---: | :---: | :---: |
| Files analyzed | 11 | 12 | +1 |
| Functions analyzed | 137 | 165 | +28 |
| Average CRAP | 10.55 | 5.31 | -5.24 |
| Max CRAP | 342.00 | 26.00 | -316.00 |
| High-risk functions | 6 | 0 | -6 |
| Medium-risk functions | 14 | 12 | -2 |
| Low-risk functions | 117 | 153 | +36 |

## Targeted Hotspot Reductions

| File | Function | CC (Before → After) | CRAP (Before → After) | Risk |
| :--- | :--- | :---: | :---: | :---: |
| `src/utilities/seed.js` | `seedDatabase` | 18 → 2 | 342.00 → 2.00 | high → low |
| `src/api.js` | `handleApiRequest` | 44 → 13 | 111.86 → 13.00 | high → low |
| `src/adapters/jira.js` | `searchOptions` | 23 → 2 | 80.12 → 2.00 | high → low |
| `src/adapters/gitlab.js` | `searchOptions` | 17 → 2 | 61.56 → 2.00 | high → low |
| `src/adapters/jira.js` | `buildFieldsPayload` | 27 → 5 | 50.48 → 5.00 | high → low |
| `src/db.js` | `buildTreeFromCollections` | 41 → 6 | 41.01 → 6.00 | high → low |

## Production Code Changes & Rationale

### 1. Shared Adapter Option Helpers (`src/adapters/options.js`)
- **What changed:** Added a new module centralizing `ALLOWED_OPTION_FIELDS`, `filterOptionsByQuery`, `getStaticStatusOptions`, `getPriorityOptions`, and `unsupportedOptionsFieldError`.
- **Why:** Both the Jira and GitLab adapters duplicated query filtering, static status lists, priority option formatting, and unsupported-field error construction. Centralizing these removes divergence risk and keeps adapter `searchOptions` implementations concise.

### 2. Data-Driven API Routing (`src/api.js`)
- **What changed:** Replaced repeated Feature/PBI/Task route branches inside `handleApiRequest` with a `RESOURCE_CONFIGS` descriptor table and focused helpers (`handleGetOptions`, `handleGetTree`, `handleResourceRequest`, `handleApiError`).
- **Why:** `handleApiRequest` had a cyclomatic complexity of 44 due to duplicated CRUD handling across three resources. Driving collection and item routes from a single handler eliminates copy-paste drift between endpoints and reduces the function to straightforward dispatch logic (CC 13).

### 3. Tree Assembly Decomposition (`src/db.js`)
- **What changed:** Split `buildTreeFromCollections` into cohesive helpers: `groupTasksByPbi`, `groupPbisByFeature`, `createItemFilter`, `filterFeaturePbis`, `collectUniqueValues`, and `computeWorkspaceStats`.
- **Why:** Although already well-exercised, `buildTreeFromCollections` combined grouping, search/attribute filtering, metric aggregation, and unique metadata collection in a single 155-line function (CC 41). Decomposing each phase makes filtering semantics and rollup calculations easier to reason about and modify safely (CC 6).

### 4. Jira Adapter Simplification (`src/adapters/jira.js`)
- **What changed:**
  - Split `searchOptions` into dedicated methods (`searchAssigneeOptions`, `searchIterationOptions`, `searchTeamOptions`, `searchStatusOptions`) dispatched via a lookup map and reusing `src/adapters/options.js`.
  - Split `buildFieldsPayload` into `resolveIssueTypeName`, `applyJiraRelations`, and `applyKindSpecificFields`.
- **Why:** Both methods mixed branching for multiple fields/item types with async resolution logic, pushing their complexity to 23 and 27. Separating lookup dispatch from payload field mapping isolates Jira-specific quirks and makes each path independently readable (CC 2 and CC 5).

### 5. GitLab Adapter Simplification (`src/adapters/gitlab.js`)
- **What changed:** Split `searchOptions` into `searchAssigneeOptions`, `searchIterationOptions`, and `searchTeamOptions` dispatched via a lookup map, reusing `src/adapters/options.js` for query filtering, static statuses, priorities, and error creation.
- **Why:** Removes branching density (CC 17 → 2) and aligns GitLab's option-search contract directly with Jira's.

### 6. Seed Script Decomposition (`src/utilities/seed.js`)
- **What changed:** Extracted prepared statement creation and nested insertion closures from `seedDatabase` into module-level helpers (`createSeedStatements`, `insertTaskRecord`, `insertPbiRecord`, `insertFeatureHierarchy`).
- **Why:** Nested closures with nullish-coalescing defaults inside `seedDatabase` inflated its complexity (CC 18). Extracting them leaves `seedDatabase` focused on the guard check and orchestration of sample data (CC 2).

## Remaining Medium-Risk Hotspots

No high-risk functions remain. The top remaining medium-risk candidates for future cleanup are:

| File | Function | CC | CRAP |
| :--- | :--- | :---: | :---: |
| `src/adapters/gitlab.js` | `mapIssue` | 26 | 26.00 |
| `src/adapters/gitlab.js` | `listTasks` | 5 | 24.66 |
| `src/adapters/jira.js` | `listTasks` | 5 | 24.66 |
| `src/adapters/jira.js` | `matchesTransition` | 19 | 24.64 |
| `src/adapters/gitlab.js` | `buildIssuePayload` | 23 | 23.80 |
