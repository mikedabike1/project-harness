// Strips ANSI CSI, OSC, and single-character escape sequences for clean pattern matching.
const ANSI_REGEX =
  // eslint-disable-next-line no-control-regex
  /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g;

const ERROR_PATTERNS = [
  { pattern: /\[claude-error\]/i, reason: 'Claude Code failed to start or encountered an error.' },
  { pattern: /\bAPI Error:\s*([^\r\n]+)/i, reason: 'Claude API error.' },
  { pattern: /\bAuthentication (?:error|failed)/i, reason: 'Claude authentication failed.' },
  { pattern: /\bInvalid API key\b/i, reason: 'Invalid Anthropic API key.' },
  { pattern: /\bCredit balance is too low\b/i, reason: 'Anthropic credit balance is too low.' },
  { pattern: /\bNot logged in\b/i, reason: 'Claude Code is not logged in (run /login).' },
  { pattern: /\bUnhandledPromiseRejection\b/i, reason: 'Unhandled runtime exception in session.' },
  { pattern: /\bError:\s*EACCES\b/i, reason: 'Filesystem permission error in session.' },
  { pattern: /\bSession error:/i, reason: 'Session reported an error.' },
];

const NEEDS_INPUT_PATTERNS = [
  { pattern: /Do you want to (?:proceed|make this edit|create|run|allow|delete|overwrite|execute)/i, reason: 'Waiting for tool permission approval.' },
  { pattern: /Would you like to proceed/i, reason: 'Waiting for plan or action approval.' },
  { pattern: /Allow Claude to\b/i, reason: 'Waiting for permission approval.' },
  { pattern: /Yes,\s*and don't ask again/i, reason: 'Waiting for permission selection.' },
  { pattern: /Yes,\s*allow/i, reason: 'Waiting for permission selection.' },
  { pattern: /\bApprove plan\b/i, reason: 'Waiting for plan approval.' },
  { pattern: /\bReady to code\?/i, reason: 'Waiting for plan confirmation.' },
  { pattern: /\bpermission (?:required|needed|prompt)\b/i, reason: 'Permission required in terminal.' },
  { pattern: /\bneeds your (?:permission|feedback|approval|input|confirmation)\b/i, reason: 'Waiting for user feedback or permission.' },
  { pattern: /\bwaiting for (?:your )?(?:input|feedback|permission|approval|confirmation)\b/i, reason: 'Waiting for user input.' },
  { pattern: /\[(?:y\/n|Y\/n|y\/N)\]/, reason: 'Waiting for yes/no confirmation.' },
  { pattern: /\((?:y\/n|Y\/n|y\/N)\)/, reason: 'Waiting for yes/no confirmation.' },
];

const MISSING_SESSION_REGEX = /No conversation found with session ID/i;

const IGNORED_IDLE_LINE_PREFIXES = ['? for shortcuts', 'esc to interrupt', 'ctrl+'];

export function stripAnsi(raw) {
  return String(raw ?? '')
    .replace(ANSI_REGEX, '')
    .replace(/\r/g, '');
}

export function isMissingResumedSession(rawOutput) {
  return MISSING_SESSION_REGEX.test(stripAnsi(rawOutput));
}

function matchFirstPattern(text, entries) {
  for (const entry of entries) {
    const match = text.match(entry.pattern);
    if (match) {
      return entry.reason;
    }
  }
  return null;
}

export function detectImmediateSignal(recentRawChunk) {
  const clean = stripAnsi(recentRawChunk);
  const errorReason = matchFirstPattern(clean, ERROR_PATTERNS);
  if (errorReason) return { state: 'error', reason: errorReason };

  const inputReason = matchFirstPattern(clean, NEEDS_INPUT_PATTERNS);
  if (inputReason) return { state: 'needs_input', reason: inputReason };

  return null;
}

function extractMeaningfulLines(cleanText) {
  return cleanText
    .split('\n')
    .map((line) => line.replace(/[─━╭╮╰╯│❯>]+/g, ' ').trim())
    .filter((line) => {
      if (!line) return false;
      const lower = line.toLowerCase();
      return !IGNORED_IDLE_LINE_PREFIXES.some((prefix) => lower.startsWith(prefix));
    });
}

export function detectIdleSignal(recentRawTail) {
  const immediate = detectImmediateSignal(recentRawTail);
  if (immediate) return immediate;

  const clean = stripAnsi(recentRawTail);
  if (!clean.trim()) return null;

  const lines = extractMeaningfulLines(clean);
  if (lines.length === 0) return null;

  const lastLine = lines[lines.length - 1];
  if (lastLine.endsWith('?')) {
    return { state: 'needs_input', reason: 'Claude asked a question and is waiting for feedback.' };
  }

  return { state: 'completed', reason: 'Claude finished the current stage turn.' };
}
