#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_HIGH_THRESHOLD = 30;
const DEFAULT_MEDIUM_THRESHOLD = 15;

const DECISION_KEYWORDS = new Set(['if', 'for', 'while', 'case', 'catch']);
const SKIP_METHOD_NAMES = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'throw',
  'new',
  'typeof',
  'delete',
  'void',
  'await',
  'super',
  'function',
]);

function parseArgs(argv) {
  const opts = {
    root: ROOT_DIR,
    include: ['src'],
    exclude: ['test', 'node_modules', 'scripts'],
    highThreshold: DEFAULT_HIGH_THRESHOLD,
    mediumThreshold: DEFAULT_MEDIUM_THRESHOLD,
    out: null,
    lcov: null,
    failAbove: null,
    pretty: true,
    top: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      opts.out = path.resolve(argv[++i]);
    } else if (arg === '--lcov' && argv[i + 1]) {
      opts.lcov = path.resolve(argv[++i]);
    } else if (arg === '--include' && argv[i + 1]) {
      opts.include = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--high' && argv[i + 1]) {
      opts.highThreshold = Number(argv[++i]);
    } else if (arg === '--medium' && argv[i + 1]) {
      opts.mediumThreshold = Number(argv[++i]);
    } else if (arg === '--fail-above' && argv[i + 1]) {
      opts.failAbove = Number(argv[++i]);
    } else if (arg === '--top' && argv[i + 1]) {
      opts.top = Number(argv[++i]);
    } else if (arg === '--compact') {
      opts.pretty = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/crap-analysis.js [options]

Options:
  --out <path>        Write JSON report to a file (still prints summary to stderr)
  --lcov <path>       Read an existing LCOV file instead of running node --test
  --include <dirs>    Comma-separated directories to analyze (default: src)
  --high <num>        CRAP threshold for high risk (default: 30)
  --medium <num>      CRAP threshold for medium risk (default: 15)
  --top <num>         Limit functions array to top N hotspots
  --fail-above <num>  Exit non-zero if any function exceeds this CRAP score
  --compact           Emit minified JSON
`);
      process.exit(0);
    }
  }
  return opts;
}

function collectJsFiles(root, dirs, excludeDirs) {
  const results = [];
  const excluded = new Set(excludeDirs.map((d) => path.resolve(root, d)));

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    const resolved = path.resolve(dir);
    if (excluded.has(resolved)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && /\.(?:mjs|cjs|js)$/.test(entry.name)) {
        results.push(fullPath);
      }
    }
  }

  for (const rel of dirs) {
    walk(path.resolve(root, rel));
  }
  return results.sort();
}

function runTestCoverage(root) {
  const testDir = path.join(root, 'test');
  const testFiles = collectJsFiles(root, ['test'], []).filter((f) => f.endsWith('.test.js'));
  if (!fs.existsSync(testDir) || testFiles.length === 0) {
    throw new Error('No test files found under test/*.test.js');
  }

  const relTests = testFiles.map((f) => path.relative(root, f));
  const res = spawnSync(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      '--test',
      '--experimental-test-coverage',
      '--test-reporter=lcov',
      ...relTests,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    }
  );

  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`Test coverage run failed (exit ${res.status}):\n${detail.slice(0, 2000)}`);
  }
  return res.stdout;
}

function parseLcov(lcovText, root) {
  const files = new Map();
  let current = null;

  for (const rawLine of lcovText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('SF:')) {
      const filePath = line.slice(3).trim();
      const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(root, filePath);
      const relPath = path.relative(root, absPath).split(path.sep).join('/');
      current = {
        file: relPath,
        lines: new Map(), // lineNo -> hitCount
        branches: [], // { lineNo, hits }
        functions: [], // { lineNo, name, hits }
      };
      files.set(relPath, current);
    } else if (line === 'end_of_record') {
      current = null;
    } else if (!current) {
      continue;
    } else if (line.startsWith('DA:')) {
      const [lineStr, hitStr] = line.slice(3).split(',');
      const lineNo = Number(lineStr);
      const hits = Number(hitStr);
      if (Number.isFinite(lineNo)) {
        current.lines.set(lineNo, (current.lines.get(lineNo) ?? 0) + (Number.isFinite(hits) ? hits : 0));
      }
    } else if (line.startsWith('BRDA:')) {
      const parts = line.slice(5).split(',');
      const lineNo = Number(parts[0]);
      const hits = parts[3] === '-' ? 0 : Number(parts[3]);
      if (Number.isFinite(lineNo)) {
        current.branches.push({ lineNo, hits: Number.isFinite(hits) ? hits : 0 });
      }
    } else if (line.startsWith('FN:')) {
      const comma = line.indexOf(',');
      if (comma !== -1) {
        const lineNo = Number(line.slice(3, comma));
        const name = line.slice(comma + 1) || '<anonymous>';
        current.functions.push({ lineNo, name, hits: 0 });
      }
    } else if (line.startsWith('FNDA:')) {
      const comma = line.indexOf(',');
      if (comma !== -1) {
        const hits = Number(line.slice(5, comma));
        const name = line.slice(comma + 1);
        const fn = current.functions.find((item) => item.name === name);
        if (fn && Number.isFinite(hits)) {
          fn.hits += hits;
        }
      }
    }
  }

  return files;
}

/**
 * Lightweight JS tokenizer that strips comments and string/template contents
 * while preserving line numbers so function spans and decision points can be
 * accurately measured without third-party AST dependencies.
 */
function tokenize(source) {
  const tokens = [];
  const len = source.length;
  let i = 0;
  let line = 1;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }

    // Strings
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      const startLine = line;
      i += 1;
      while (i < len && source[i] !== quote) {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 1;
      tokens.push({ type: 'string', value: '""', line: startLine });
      continue;
    }

    // Template literals (skip static text, keep expressions simplified as token)
    if (ch === '`') {
      const startLine = line;
      i += 1;
      let exprDepth = 0;
      while (i < len) {
        const tc = source[i];
        if (tc === '\\') {
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (tc === '\n') line += 1;
        if (tc === '`' && exprDepth === 0) {
          i += 1;
          break;
        }
        if (tc === '$' && source[i + 1] === '{') {
          exprDepth += 1;
          i += 2;
          continue;
        }
        if (tc === '{' && exprDepth > 0) {
          exprDepth += 1;
        } else if (tc === '}' && exprDepth > 0) {
          exprDepth -= 1;
        }
        i += 1;
      }
      tokens.push({ type: 'string', value: '``', line: startLine });
      continue;
    }

    // Regex literal heuristic
    if (ch === '/') {
      const prev = tokens[tokens.length - 1];
      const canStartRegex =
        !prev ||
        prev.type === 'punct' &&
          !new Set([')', ']', '}']).has(prev.value) ||
        (prev.type === 'ident' &&
          new Set(['return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await']).has(
            prev.value
          ));
      if (canStartRegex) {
        const startLine = line;
        let j = i + 1;
        let inClass = false;
        let closed = false;
        while (j < len) {
          const rc = source[j];
          if (rc === '\n') break;
          if (rc === '\\') {
            j += 2;
            continue;
          }
          if (rc === '[') inClass = true;
          else if (rc === ']') inClass = false;
          else if (rc === '/' && !inClass) {
            j += 1;
            while (j < len && /[a-z]/i.test(source[j])) j += 1;
            closed = true;
            break;
          }
          j += 1;
        }
        if (closed) {
          i = j;
          tokens.push({ type: 'regex', value: '/re/', line: startLine });
          continue;
        }
      }
    }

    // Multi-char operators
    const three = source.slice(i, i + 3);
    if (three === '===' || three === '!==' || three === '...') {
      tokens.push({ type: 'punct', value: three, line });
      i += 3;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (
      two === '=>' ||
      two === '&&' ||
      two === '||' ||
      two === '??' ||
      two === '?.' ||
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>='
    ) {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(source[i])) i += 1;
      tokens.push({ type: 'ident', value: source.slice(start, i), line });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[0-9a-fA-FxXoObB._]/.test(source[i])) i += 1;
      tokens.push({ type: 'number', value: source.slice(start, i), line });
      continue;
    }

    tokens.push({ type: 'punct', value: ch, line });
    i += 1;
  }

  return tokens;
}

function findMatchingBrace(tokens, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i += 1) {
    if (tokens[i].value === '{') depth += 1;
    else if (tokens[i].value === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return tokens.length - 1;
}

function findMatchingParen(tokens, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i += 1) {
    if (tokens[i].value === '(') depth += 1;
    else if (tokens[i].value === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function detectFunctionAt(tokens, idx) {
  const tok = tokens[idx];

  // function [name](...) { ... }
  if (tok.type === 'ident' && tok.value === 'function') {
    let cursor = idx + 1;
    if (tokens[cursor]?.value === '*') cursor += 1;
    let name = '<anonymous>';
    if (tokens[cursor]?.type === 'ident') {
      name = tokens[cursor].value;
      cursor += 1;
    }
    if (tokens[cursor]?.value !== '(') return null;
    const closeParen = findMatchingParen(tokens, cursor);
    if (closeParen === -1 || tokens[closeParen + 1]?.value !== '{') return null;
    return {
      name,
      line: tok.line,
      bodyStart: closeParen + 1,
      bodyEnd: findMatchingBrace(tokens, closeParen + 1),
    };
  }

  // Class / object method: name(...) { ... }
  if (
    tok.type === 'ident' &&
    !SKIP_METHOD_NAMES.has(tok.value) &&
    tokens[idx + 1]?.value === '('
  ) {
    const prev = tokens[idx - 1];
    const isMethodContext =
      !prev ||
      prev.value === '{' ||
      prev.value === '}' ||
      prev.value === ';' ||
      prev.value === ',' ||
      (prev.type === 'ident' &&
        (prev.value === 'async' || prev.value === 'static' || prev.value === 'get' || prev.value === 'set'));

    if (!isMethodContext) return null;
    const closeParen = findMatchingParen(tokens, idx + 1);
    if (closeParen === -1 || tokens[closeParen + 1]?.value !== '{') return null;
    return {
      name: tok.value,
      line: tok.line,
      bodyStart: closeParen + 1,
      bodyEnd: findMatchingBrace(tokens, closeParen + 1),
    };
  }

  return null;
}

function extractFunctions(source) {
  const tokens = tokenize(source);
  const functions = [];
  let i = 0;

  while (i < tokens.length) {
    const detected = detectFunctionAt(tokens, i);
    if (detected) {
      functions.push({
        name: detected.name,
        line: detected.line,
        endLine: tokens[detected.bodyEnd]?.line ?? detected.line,
        cc: computeComplexity(tokens, detected.bodyStart + 1, detected.bodyEnd),
      });
      // Advance past header; keep scanning inside to catch nested functions
      i = detected.bodyStart + 1;
      continue;
    }
    i += 1;
  }

  // Deduplicate exact same line+name
  const seen = new Set();
  return functions.filter((fn) => {
    const key = `${fn.name}:${fn.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function computeComplexity(tokens, startIdx, endIdx) {
  let cc = 1;
  for (let i = startIdx; i < endIdx; i += 1) {
    const tok = tokens[i];
    if (tok.type === 'ident' && DECISION_KEYWORDS.has(tok.value)) {
      cc += 1;
    } else if (
      tok.type === 'punct' &&
      (tok.value === '&&' || tok.value === '||' || tok.value === '??' || tok.value === '?')
    ) {
      cc += 1;
    }
  }
  return cc;
}

function calculateCrap(cc, coverageFraction) {
  const cov = Math.max(0, Math.min(1, coverageFraction));
  return Math.round((cc * cc * Math.pow(1 - cov, 3) + cc) * 100) / 100;
}

function classifyRisk(crap, highThreshold, mediumThreshold) {
  if (crap >= highThreshold) return 'high';
  if (crap >= mediumThreshold) return 'medium';
  return 'low';
}

function measureSpanCoverage(lcovEntry, startLine, endLine) {
  if (!lcovEntry) {
    return { linesTotal: 0, linesCovered: 0, lineCoverage: 0, branchesTotal: 0, branchesCovered: 0 };
  }

  let linesTotal = 0;
  let linesCovered = 0;
  for (const [lineNo, hits] of lcovEntry.lines.entries()) {
    if (lineNo >= startLine && lineNo <= endLine) {
      linesTotal += 1;
      if (hits > 0) linesCovered += 1;
    }
  }

  let branchesTotal = 0;
  let branchesCovered = 0;
  for (const br of lcovEntry.branches) {
    if (br.lineNo >= startLine && br.lineNo <= endLine) {
      branchesTotal += 1;
      if (br.hits > 0) branchesCovered += 1;
    }
  }

  const lineCoverage = linesTotal > 0 ? linesCovered / linesTotal : 1;
  return { linesTotal, linesCovered, lineCoverage, branchesTotal, branchesCovered };
}

function round(val) {
  return Math.round(val * 10000) / 10000;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const lcovText = opts.lcov ? fs.readFileSync(opts.lcov, 'utf8') : runTestCoverage(opts.root);
  const coverageMap = parseLcov(lcovText, opts.root);
  const sourceFiles = collectJsFiles(opts.root, opts.include, opts.exclude);

  const functionResults = [];
  const fileResults = [];

  for (const absPath of sourceFiles) {
    const relPath = path.relative(opts.root, absPath).split(path.sep).join('/');
    const source = fs.readFileSync(absPath, 'utf8');
    const lcovEntry = coverageMap.get(relPath) ?? null;
    const fns = extractFunctions(source);

    const fileEntries = [];
    for (const fn of fns) {
      const cov = measureSpanCoverage(lcovEntry, fn.line, fn.endLine);
      const effectiveCov = lcovEntry ? cov.lineCoverage : 0;
      const crap = calculateCrap(fn.cc, effectiveCov);
      const entry = {
        file: relPath,
        name: fn.name,
        line: fn.line,
        endLine: fn.endLine,
        cc: fn.cc,
        coverage: round(effectiveCov),
        linesCovered: cov.linesCovered,
        linesTotal: cov.linesTotal,
        branchesCovered: cov.branchesCovered,
        branchesTotal: cov.branchesTotal,
        crap,
        risk: classifyRisk(crap, opts.highThreshold, opts.mediumThreshold),
      };
      functionResults.push(entry);
      fileEntries.push(entry);
    }

    const totalLines = lcovEntry ? lcovEntry.lines.size : 0;
    const coveredLines = lcovEntry
      ? Array.from(lcovEntry.lines.values()).filter((h) => h > 0).length
      : 0;
    const maxCrap = fileEntries.reduce((m, e) => Math.max(m, e.crap), 0);
    const avgCrap =
      fileEntries.length > 0
        ? Math.round((fileEntries.reduce((s, e) => s + e.crap, 0) / fileEntries.length) * 100) / 100
        : 0;

    fileResults.push({
      file: relPath,
      functions: fileEntries.length,
      linesCovered: coveredLines,
      linesTotal: totalLines,
      lineCoverage: totalLines > 0 ? round(coveredLines / totalLines) : 0,
      maxCrap,
      avgCrap,
      highRiskCount: fileEntries.filter((e) => e.risk === 'high').length,
    });
  }

  functionResults.sort((a, b) => b.crap - a.crap || b.cc - a.cc || a.file.localeCompare(b.file));
  fileResults.sort((a, b) => b.maxCrap - a.maxCrap || a.file.localeCompare(b.file));

  const totalLinesAll = fileResults.reduce((s, f) => s + f.linesTotal, 0);
  const coveredLinesAll = fileResults.reduce((s, f) => s + f.linesCovered, 0);
  const avgCrapAll =
    functionResults.length > 0
      ? Math.round((functionResults.reduce((s, f) => s + f.crap, 0) / functionResults.length) * 100) / 100
      : 0;
  const maxCrapAll = functionResults.length > 0 ? functionResults[0].crap : 0;

  const report = {
    generatedAt: new Date().toISOString(),
    formula: 'CRAP(m) = CC(m)^2 * (1 - cov(m))^3 + CC(m)',
    thresholds: {
      high: opts.highThreshold,
      medium: opts.mediumThreshold,
    },
    summary: {
      filesAnalyzed: fileResults.length,
      functionsAnalyzed: functionResults.length,
      lineCoverage: totalLinesAll > 0 ? round(coveredLinesAll / totalLinesAll) : 0,
      linesCovered: coveredLinesAll,
      linesTotal: totalLinesAll,
      avgCrap: avgCrapAll,
      maxCrap: maxCrapAll,
      riskCounts: {
        high: functionResults.filter((f) => f.risk === 'high').length,
        medium: functionResults.filter((f) => f.risk === 'medium').length,
        low: functionResults.filter((f) => f.risk === 'low').length,
      },
    },
    files: fileResults,
    functions: opts.top ? functionResults.slice(0, opts.top) : functionResults,
  };

  const json = JSON.stringify(report, null, opts.pretty ? 2 : 0);

  if (opts.out) {
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, `${json}\n`, 'utf8');
    console.error(
      `CRAP report written to ${opts.out} (${report.summary.functionsAnalyzed} functions, max=${maxCrapAll}, high=${report.summary.riskCounts.high})`
    );
  } else {
    process.stdout.write(`${json}\n`);
  }

  if (opts.failAbove !== null && maxCrapAll > opts.failAbove) {
    console.error(`CRAP threshold exceeded: max=${maxCrapAll} > ${opts.failAbove}`);
    process.exit(1);
  }
}

main();
