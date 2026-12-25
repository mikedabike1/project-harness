import { CLAUDE_TASK_STATUSES } from '../config.js';

const STAGE_TITLES = {
  in_planning: 'In Planning',
  implementation: 'Implementation',
  ready_for_review: 'Ready for Review',
};

const STAGE_INSTRUCTIONS = {
  in_planning:
    'Inspect the relevant files in this repository, identify any ambiguities or risks, and produce a concise step-by-step implementation plan for this task. Wait for confirmation before making code edits.',
  implementation:
    'Implement the changes required for this task cleanly, following existing repository conventions, and run the relevant tests or typechecks to verify your work.',
  ready_for_review:
    'Review the current implementation for this task: inspect git status/diff, run the test suite and checks, verify acceptance criteria and edge cases, and provide a concise readiness summary.',
};

const RESUME_INSTRUCTIONS = {
  in_planning:
    'This ticket moved back to In Planning. Re-evaluate the approach, inspect any recent changes, and update the implementation plan before editing code.',
  implementation:
    'This ticket has moved to Implementation. Proceed with executing the plan, writing the code changes, and verifying them with tests.',
  ready_for_review:
    'This ticket has moved to Ready for Review. Run tests/checks, audit the diff for regressions or edge cases, and summarize review readiness.',
};

export function isClaudeStage(status) {
  return CLAUDE_TASK_STATUSES.includes(status);
}

export function sanitizeSessionName(taskKey, suffix = '') {
  const base = String(taskKey || 'task')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-');
  return suffix ? `ph-${base}-${suffix}` : `ph-${base}`;
}

function formatContextLines(task, parentContext = {}) {
  const lines = [`Task: ${task.key || `TSK-${task.id}`} — ${task.title}`];
  if (parentContext.featureTitle) {
    lines.push(`Feature: ${parentContext.featureKey} — ${parentContext.featureTitle}`);
  }
  if (parentContext.pbiTitle) {
    lines.push(`Parent PBI: ${parentContext.pbiKey} — ${parentContext.pbiTitle}`);
  }
  if (parentContext.acceptanceCriteria) {
    lines.push(`PBI Acceptance Criteria:\n${parentContext.acceptanceCriteria}`);
  }
  if (task.description) {
    lines.push(`Task Description:\n${task.description}`);
  }
  if (task.priority) {
    lines.push(`Priority: ${task.priority}`);
  }
  return lines.join('\n\n');
}

export function buildStagePrompt(task, stage, { resume = false, parentContext = {} } = {}) {
  const stageLabel = STAGE_TITLES[stage] ?? stage;
  if (resume) {
    const instruction = RESUME_INSTRUCTIONS[stage] ?? STAGE_INSTRUCTIONS.implementation;
    return `[${task.key || `TSK-${task.id}`} · ${stageLabel}] ${task.title}\n\n${instruction}`;
  }

  const contextBlock = formatContextLines(task, parentContext);
  const instruction = STAGE_INSTRUCTIONS[stage] ?? STAGE_INSTRUCTIONS.implementation;
  return `${contextBlock}\n\nCurrent Workflow Stage: ${stageLabel}\nInstructions: ${instruction}`;
}

export function buildClaudeCliArgs({
  stage,
  sessionName,
  resume = false,
  prompt,
  extraArgs = [],
}) {
  const modeArgs =
    stage === 'in_planning'
      ? ['--permission-mode', 'plan']
      : resume
        ? ['--permission-mode', 'default']
        : [];

  const sessionArgs = resume ? ['--resume', sessionName] : ['--name', sessionName];
  return [...sessionArgs, ...modeArgs, ...extraArgs, prompt];
}
