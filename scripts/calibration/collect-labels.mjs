#!/usr/bin/env node
/**
 * Collect Chess.com Game Review per-move classifications for calibration games.
 *
 * Usage:
 *   node scripts/calibration/collect-labels.mjs <calFolder> [options]
 *
 * Options:
 *   --group magnus|hikaru|control|elite|all   Default: elite (magnus + hikaru)
 *   --split train|test|all                    Default: all
 *   --limit <n>                               Max games to collect in this run
 *   --only-analysed                           Only games with analyses/<id>.json
 *   --profile-dir <path>                      Default: <calFolder>/.browser-profile
 *   --delay-ms <n>                            Delay between games (default: 3000)
 *   --channel <name>                          Browser channel (msedge, chrome, chromium)
 *   --browser <name>                          Browser: helium, chromium, msedge, chrome
 *   --executable-path <path>                  Path to a browser executable
 *   --cdp-url <url>                           Connect to an already-open browser via CDP
 *   --login                                   Open chess.com/login and wait for Enter first
 *   --debug                                   Log JSON/WebSocket/DOM diagnostics on miss
 *   --dry-run                                 Show plan without launching a browser
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import readline from 'node:readline/promises';

const requireFromHere = createRequire(import.meta.url);

const VALID_GROUPS = new Set(['magnus', 'hikaru', 'control', 'elite', 'all']);
const VALID_SPLITS = new Set(['train', 'test', 'all']);
const VALID_BROWSERS = new Set(['helium', 'chromium', 'msedge', 'chrome']);

const CLASSIFICATION_MAP = new Map([
  ['brilliant', 'brilliant'],
  ['brilliancy', 'brilliant'],
  ['great', 'great'],
  ['great_find', 'great'],
  ['greatfind', 'great'],
  ['great_move', 'great'],
  ['greatmove', 'great'],
  ['tricky', 'tricky'],
  ['interesting', 'tricky'],
  ['book', 'book'],
  ['theory', 'book'],
  ['opening', 'book'],
  ['forced', 'forced'],
  ['only', 'forced'],
  ['only_move', 'forced'],
  ['onlymove', 'forced'],
  ['best', 'best'],
  ['best_move', 'best'],
  ['bestmove', 'best'],
  ['excellent', 'excellent'],
  ['very_good', 'excellent'],
  ['good', 'good'],
  ['solid', 'good'],
  ['inaccuracy', 'inaccuracy'],
  ['dubious', 'inaccuracy'],
  ['mistake', 'mistake'],
  ['miss', 'miss'],
  ['missed', 'miss'],
  ['missed_win', 'miss'],
  ['missedwin', 'miss'],
  ['missed_opportunity', 'miss'],
  ['blunder', 'blunder'],
  // Italian UI labels on Chess.com
  ['geniale', 'brilliant'],
  ['brillante', 'brilliant'],
  ['grande_mossa', 'great'],
  ['grande', 'great'],
  ['insidiosa', 'tricky'],
  ['interessante', 'tricky'],
  ['libro', 'book'],
  ['forzata', 'forced'],
  ['migliore', 'best'],
  ['eccellente', 'excellent'],
  ['ottima', 'excellent'],
  ['buona', 'good'],
  ['imprecisione', 'inaccuracy'],
  ['errore_grave', 'blunder'],
  ['svista', 'blunder'],
  ['errore', 'mistake'],
  ['occasione_mancata', 'miss'],
  ['vittoria_mancata', 'miss'],
  ['mossa_mancata', 'miss'],
  ['mancata', 'miss'],
  ['mancato', 'miss'],
]);

function parseArgs(argv) {
  const args = argv.slice(2);
  let calFolder = null;
  let group = 'elite';
  let split = 'all';
  let limit = null;
  let onlyAnalysed = false;
  let profileDir = null;
  let delayMs = 3000;
  let channel = null;
  let browser = null;
  let executablePath = null;
  let cdpUrl = null;
  let loginFirst = false;
  let debug = false;
  let dryRun = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--only-analysed') {
      onlyAnalysed = true;
    } else if (arg === '--login') {
      loginFirst = true;
    } else if (arg === '--debug') {
      debug = true;
    } else if (arg === '--group') {
      group = args[++i];
    } else if (arg === '--split') {
      split = args[++i];
    } else if (arg === '--limit') {
      limit = Number(args[++i]);
    } else if (arg === '--profile-dir') {
      profileDir = args[++i];
    } else if (arg === '--delay-ms') {
      delayMs = Number(args[++i]);
    } else if (arg === '--channel') {
      channel = args[++i];
    } else if (arg === '--browser') {
      browser = args[++i];
    } else if (arg === '--executable-path') {
      executablePath = args[++i];
    } else if (arg === '--cdp-url') {
      cdpUrl = args[++i];
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (!arg.startsWith('--') && !calFolder) {
      calFolder = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!calFolder) {
    throw new Error('Missing required <calFolder> argument.');
  }
  if (!VALID_GROUPS.has(group)) {
    throw new Error(`Invalid --group "${group}". Expected: magnus, hikaru, control, elite, all.`);
  }
  if (!VALID_SPLITS.has(split)) {
    throw new Error(`Invalid --split "${split}". Expected: train, test, all.`);
  }
  if (browser !== null && !VALID_BROWSERS.has(browser)) {
    throw new Error(`Invalid --browser "${browser}". Expected: helium, chromium, msedge, chrome.`);
  }
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error(`Invalid --limit "${limit}". Expected a positive integer.`);
  }
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new Error(`Invalid --delay-ms "${delayMs}". Expected a non-negative number.`);
  }

  const resolvedCal = path.resolve(calFolder);
  return {
    calFolder: resolvedCal,
    group,
    split,
    limit,
    onlyAnalysed,
    profileDir: profileDir ? path.resolve(profileDir) : path.join(resolvedCal, '.browser-profile'),
    delayMs,
    channel,
    browser,
    executablePath: executablePath ? path.resolve(executablePath) : null,
    cdpUrl,
    loginFirst,
    debug,
    dryRun,
  };
}

function printUsage() {
  console.log(
    [
      'Usage:',
      '  node scripts/calibration/collect-labels.mjs <calFolder> [options]',
      '',
      'Options:',
      '  --group magnus|hikaru|control|elite|all   Default: elite (magnus + hikaru)',
      '  --split train|test|all                    Default: all',
      '  --limit <n>                               Max games to collect in this run',
      '  --only-analysed                           Filter to games with analyses/<id>.json',
      '  --profile-dir <path>                      Default: <calFolder>/.browser-profile',
      '  --delay-ms <n>                            Delay between games (default: 3000)',
      '  --channel <name>                          Browser channel (msedge, chrome, chromium)',
      '  --browser <name>                          Browser: helium, chromium, msedge, chrome',
      '  --executable-path <path>                  Path to a browser executable',
      '  --cdp-url <url>                           Connect to an already-open browser via CDP',
      '  --login                                   Open chess.com/login and wait for Enter first',
      '  --debug                                   Log JSON/WebSocket/DOM diagnostics on miss',
      '  --dry-run                                 Print pending games without launching browser',
    ].join('\n'),
  );
}

function normalizeClassification(raw) {
  if (raw === null || raw === undefined) return { classification: 'unknown', rawClassification: '' };
  const text = String(raw).trim();
  if (!text) return { classification: 'unknown', rawClassification: '' };

  if (text === '!!') return { classification: 'brilliant', rawClassification: text };
  if (text === '!') return { classification: 'great', rawClassification: text };
  if (text === '!?') return { classification: 'tricky', rawClassification: text };
  if (text === '?!') return { classification: 'inaccuracy', rawClassification: text };
  if (text === '??') return { classification: 'blunder', rawClassification: text };
  if (text === '?') return { classification: 'mistake', rawClassification: text };

  const key = text
    .toLowerCase()
    .replace(/classif(?:ication|ier)[_\s-]*/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (CLASSIFICATION_MAP.has(key)) {
    return { classification: CLASSIFICATION_MAP.get(key), rawClassification: text };
  }

  // Match aliases on token boundaries, longest first, so utility classes like
  // "sr-only" or "icon-only" never trigger a match.
  const aliases = Array.from(CLASSIFICATION_MAP.keys())
    .filter((alias) => alias !== 'only')
    .sort((a, b) => b.length - a.length);
  for (const alias of aliases) {
    const boundaryRe = new RegExp(`(?:^|_)${alias}(?:_|$)`);
    if (boundaryRe.test(key)) {
      return { classification: CLASSIFICATION_MAP.get(alias), rawClassification: text };
    }
  }

  return { classification: 'unknown', rawClassification: text };
}

function formatEval(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toFixed(2)}`;
  }
  if (typeof value === 'object') {
    if (value.mate !== undefined && value.mate !== null) {
      return `${value.mate < 0 ? '-' : ''}M${Math.abs(value.mate)}`;
    }
    if (typeof value.cp === 'number' && Number.isFinite(value.cp)) {
      const pawns = value.cp / 100;
      return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
    }
    if (typeof value.score === 'number' && Number.isFinite(value.score)) {
      return `${value.score > 0 ? '+' : ''}${value.score.toFixed(2)}`;
    }
  }
  return null;
}

function matchesGroup(gameGroup, filterGroup) {
  if (filterGroup === 'all') return true;
  if (filterGroup === 'elite') return gameGroup === 'magnus' || gameGroup === 'hikaru';
  return gameGroup === filterGroup;
}

function writeJsonAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `${path.basename(targetPath, '.json')}.tmp`);
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadPlaywright() {
  const candidates = ['playwright', 'playwright-core'];
  const nodePathEntries = (process.env.NODE_PATH ?? '')
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const dir of nodePathEntries) {
    candidates.push(path.join(dir, 'playwright'), path.join(dir, 'playwright-core'));
  }

  const execNodeModules = path.join(path.dirname(process.execPath), 'node_modules');
  candidates.push(
    path.join(execNodeModules, 'playwright'),
    path.join(execNodeModules, 'playwright-core'),
    path.join(execNodeModules, '@playwright', 'cli', 'node_modules', 'playwright-core'),
  );

  if (process.env.APPDATA) {
    candidates.push(
      path.join(process.env.APPDATA, 'npm', 'node_modules', 'playwright'),
      path.join(process.env.APPDATA, 'npm', 'node_modules', 'playwright-core'),
      path.join(process.env.APPDATA, 'npm', 'node_modules', '@playwright', 'cli', 'node_modules', 'playwright-core'),
    );
  }

  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      const mod = requireFromHere(candidate);
      const chromium = mod?.chromium ?? mod?.default?.chromium;
      if (chromium) {
        return { chromium, source: candidate };
      }
    } catch {
      // Try next candidate path.
    }
  }

  throw new Error(
    'Playwright is not installed. Install playwright or playwright-core (e.g. npm i -D playwright-core) or run with NODE_PATH pointing to an existing installation.',
  );
}

function detectHeliumExecutable() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const candidate = path.join(localAppData, 'imput', 'Helium', 'Application', 'chrome.exe');
  return fs.existsSync(candidate) ? candidate : null;
}

async function waitForUserAction(promptText) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(promptText);
    const trimmed = answer.trim().toLowerCase();
    return trimmed === 'q' || trimmed === 'quit' ? 'quit' : 'retry';
  } finally {
    rl.close();
  }
}

async function launchBrowser(chromium, opts) {
  if (opts.cdpUrl) {
    const browser = await chromium.connectOverCDP(opts.cdpUrl);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = await context.newPage();
    return {
      context,
      page,
      label: `CDP (${opts.cdpUrl})`,
      isCdp: true,
      close: async () => {
        if (!page.isClosed()) {
          await page.close().catch(() => {});
        }
      },
    };
  }

  fs.mkdirSync(opts.profileDir, { recursive: true });
  const baseOptions = {
    headless: false,
    viewport: { width: 1366, height: 900 },
  };

  const attempts = [];
  if (opts.executablePath) {
    attempts.push({
      label: `executable (${opts.executablePath})`,
      options: { ...baseOptions, executablePath: opts.executablePath },
    });
  } else if (opts.channel) {
    attempts.push({
      label: opts.channel,
      options: { ...baseOptions, channel: opts.channel },
    });
  } else if (opts.browser === 'helium') {
    const heliumPath = detectHeliumExecutable();
    if (!heliumPath) {
      throw new Error(
        'Helium Browser was not found at %LOCALAPPDATA%\\imput\\Helium\\Application\\chrome.exe. Pass --executable-path or --cdp-url.',
      );
    }
    attempts.push({
      label: `helium (${heliumPath})`,
      options: { ...baseOptions, executablePath: heliumPath },
    });
  } else if (opts.browser === 'chromium') {
    attempts.push({ label: 'chromium', options: baseOptions });
  } else if (opts.browser === 'msedge' || opts.browser === 'chrome') {
    attempts.push({ label: opts.browser, options: { ...baseOptions, channel: opts.browser } });
  } else {
    const heliumPath = detectHeliumExecutable();
    if (heliumPath) {
      attempts.push({
        label: `helium (${heliumPath})`,
        options: { ...baseOptions, executablePath: heliumPath },
      });
    }
    attempts.push(
      { label: 'chromium', options: baseOptions },
      { label: 'msedge', options: { ...baseOptions, channel: 'msedge' } },
      { label: 'chrome', options: { ...baseOptions, channel: 'chrome' } },
    );
  }

  let lastError = null;
  for (const attempt of attempts) {
    try {
      const context = await chromium.launchPersistentContext(opts.profileDir, attempt.options);
      const page = context.pages()[0] ?? (await context.newPage());
      return {
        context,
        page,
        label: attempt.label,
        isCdp: false,
        close: async () => {
          await context.close();
        },
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Could not launch a browser context. Last error: ${lastError?.message ?? lastError}`);
}

function isLikelyReviewResponseUrl(url) {
  return /\/(callback\/analysis\/game|review|analysis|caps|move[-_]?analysis|game[-_]?review|callback\/live\/game)/i.test(url);
}

function summarizeDebugArrayItems(obj) {
  const results = [];
  const visited = new Set();
  const queue = [{ path: 'data', value: obj }];

  while (queue.length > 0 && results.length < 5) {
    const { path: curPath, value } = queue.shift();
    if (!value || typeof value !== 'object' || visited.has(value)) continue;
    visited.add(value);

    if (Array.isArray(value) && value.length > 0) {
      const sample = value.slice(0, 2).map((item) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          return Object.keys(item).slice(0, 20).join(', ');
        }
        return typeof item;
      });
      results.push(`${curPath}[len=${value.length}]: [${sample.map((s) => `{${s}}`).join('; ')}]`);
      continue;
    }

    if (!Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) {
        if (child && typeof child === 'object') {
          queue.push({ path: `${curPath}.${key}`, value: child });
        }
      }
    }
  }

  return results;
}

function extractMovesFromJsonPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const accuracy = extractAccuracyFromObject(payload);
  let bestMoves = null;

  const explicitArrays = [
    payload.data?.analysis?.positions,
    payload.data?.positions,
    payload.data?.moves,
    payload.selfAnalysis?.analysis?.positions,
    payload.selfAnalysis?.positions,
    payload.positions,
    payload.moves,
  ];
  for (const candidate of explicitArrays) {
    if (!Array.isArray(candidate) || candidate.length < 2) continue;
    const parsed = tryParseMoveArray(candidate);
    if (parsed && parsed.length >= 2 && (!bestMoves || parsed.length > bestMoves.length)) {
      bestMoves = parsed;
    }
  }

  const visited = new Set();
  const queue = [payload];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== 'object' || visited.has(current)) continue;
    visited.add(current);

    if (Array.isArray(current) && current.length >= 2) {
      const parsed = tryParseMoveArray(current);
      if (parsed && parsed.length >= 2 && (!bestMoves || parsed.length > bestMoves.length)) {
        bestMoves = parsed;
      }
    }

    if (!Array.isArray(current)) {
      for (const value of Object.values(current)) {
        if (value && typeof value === 'object') {
          queue.push(value);
        }
      }
    }
  }

  return bestMoves ? { moves: bestMoves, accuracy } : null;
}

function extractAccuracyFromObject(payload) {
  const candidates = [
    payload.CAPS,
    payload.caps,
    payload.accuracies,
    payload.accuracy,
    payload.gameReview?.accuracies,
    payload.data?.accuracies,
    payload.data?.CAPS,
  ];
  for (const entry of candidates) {
    if (!entry || typeof entry !== 'object') continue;
    const white = toFiniteNumber(entry.white ?? entry.White ?? entry.w);
    const black = toFiniteNumber(entry.black ?? entry.Black ?? entry.b);
    if (white !== null && black !== null) {
      return { white, black };
    }
  }
  return null;
}

function toFiniteNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace('%', '').trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function resolvePlies(items) {
  const rawPlies = items.map((item) => {
    const candidate = item.ply ?? item.halfMove;
    return Number.isInteger(candidate) && candidate >= 0 ? candidate : null;
  });

  if (rawPlies.every((v) => v !== null)) {
    const minPly = Math.min(...rawPlies);
    const offset = minPly === 0 ? 1 : 0;
    const normalized = rawPlies.map((v) => v + offset);
    const unique = new Set(normalized);
    if (unique.size === items.length && normalized.every((v) => v >= 1)) {
      return normalized;
    }
  }

  return items.map((_, i) => i + 1);
}

function readRawClassification(item) {
  const played = item.playedMove && typeof item.playedMove === 'object' ? item.playedMove : null;
  return (
    item.classificationName ??
    item.classification ??
    item.moveClass ??
    item.moveClassification ??
    played?.classificationName ??
    played?.classification ??
    played?.moveClassification ??
    item.classifier ??
    item.reviewClass ??
    item.bestMoveClass ??
    item.annotation ??
    item.tag ??
    item.symbol ??
    null
  );
}

function readMoveSan(item) {
  const played = item.playedMove && typeof item.playedMove === 'object' ? item.playedMove : null;
  const candidates = [
    item.san,
    item.move,
    item.moveSan,
    item.notation,
    played?.san,
    played?.move,
    item.lan,
    item.uci,
    played?.lan,
    played?.uci,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return null;
}

function tryParseMoveArray(items) {
  let effectiveItems = items;
  if (items.length >= 2 && items[0] && typeof items[0] === 'object' && !Array.isArray(items[0])) {
    const first = items[0];
    const hasMove = readMoveSan(first) !== null || (first.playedMove && typeof first.playedMove === 'object');
    const hasClass = readRawClassification(first) !== null;
    if (!hasMove && !hasClass) {
      effectiveItems = items.slice(1);
    }
  }

  if (effectiveItems.length < 2) return null;

  let classifiedCount = 0;
  const plies = resolvePlies(effectiveItems);
  const moves = [];

  for (let i = 0; i < effectiveItems.length; i += 1) {
    const item = effectiveItems[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;

    const rawClass = readRawClassification(item);
    const san = readMoveSan(item);

    if (rawClass === null && san === null) return null;

    const normalized = normalizeClassification(rawClass);
    if (rawClass !== null) classifiedCount += 1;

    const ply = plies[i];
    const colorRaw = String(item.color ?? item.side ?? item.playedMove?.color ?? '').toLowerCase();
    const color = colorRaw === 'white' || colorRaw === 'w'
      ? 'white'
      : colorRaw === 'black' || colorRaw === 'b'
        ? 'black'
        : ply % 2 === 1
          ? 'white'
          : 'black';

    const rawEval =
      item.eval ??
      item.evaluation ??
      item.score ??
      item.bestEval ??
      item.playedMove?.eval ??
      item.playedMove?.score ??
      (item.mate !== undefined && item.mate !== null ? { mate: item.mate } : null) ??
      (item.cp !== undefined && item.cp !== null ? { cp: item.cp } : null);
    const evalValue = formatEval(rawEval);

    const record = {
      ply,
      color,
      san: san ?? '',
      classification: normalized.classification,
    };
    if (normalized.classification === 'unknown' && normalized.rawClassification) {
      record.rawClassification = normalized.rawClassification;
    }
    if (evalValue !== null) {
      record.eval = evalValue;
    }
    moves.push(record);
  }

  if (classifiedCount === 0) return null;
  return moves;
}

async function detectBlocker(page, { includePaywall = false } = {}) {
  const url = page.url();
  if (/\/login\b|\/signin\b|accounts\.google\.com/i.test(url)) {
    return {
      kind: 'login',
      reason: `Redirected to login page (${url}).`,
    };
  }

  const info = await page.evaluate(() => {
    const title = (document.title || '').toLowerCase();
    const bodyText = (document.body?.innerText || '').toLowerCase().slice(0, 6000);
    const modalText = Array.from(
      document.querySelectorAll(
        '[role="dialog"], [class*="modal"], [class*="overlay"], [class*="paywall"], [class*="limit-popup"], [class*="upgrade-dialog"]',
      ),
    )
      .map((el) => (el.textContent || '').toLowerCase())
      .join('\n')
      .slice(0, 6000);
    const hasChallengeFrame = Boolean(
      document.querySelector(
        'iframe[src*="challenges.cloudflare.com"], iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"], .cf-turnstile, #cf-challenge-running',
      ),
    );
    const hasLoginForm = Boolean(
      document.querySelector('form[action*="login"], input[name="_password"], input[type="password"]'),
    );
    return { title, bodyText, modalText, hasChallengeFrame, hasLoginForm };
  });

  if (
    info.hasChallengeFrame ||
    info.title.includes('just a moment') ||
    info.bodyText.includes('verify you are human') ||
    info.bodyText.includes('checking your browser')
  ) {
    return {
      kind: 'challenge',
      reason: 'Anti-bot or CAPTCHA challenge detected on the page.',
    };
  }

  if (info.hasLoginForm && info.bodyText.includes('log in')) {
    return {
      kind: 'login',
      reason: 'Login form detected on the page.',
    };
  }

  if (includePaywall) {
    const paywallPatterns = [
      "you've reached your daily limit",
      'reached your daily game review',
      'daily game review limit',
      'free game review used',
      'upgrade for unlimited game reviews',
      'get unlimited game reviews',
      'unlock unlimited game reviews',
      'unlock game review',
    ];
    for (const pattern of paywallPatterns) {
      if (info.modalText.includes(pattern) || info.bodyText.includes(pattern)) {
        return {
          kind: 'paywall',
          reason: `Daily Game Review limit or paywall detected ("${pattern}").`,
        };
      }
    }
  }

  return null;
}

async function extractFromDom(page) {
  const raw = await page.evaluate(() => {
    const mainline = Array.from(document.querySelectorAll('div.main-line-ply[data-node]'));
    const nodes = mainline.length > 0
      ? mainline
      : Array.from(document.querySelectorAll('[data-node], [data-ply], .node[class*="move"], wc-vertical-move-list .node'))
          .filter((el) => el.getAttribute('data-move-list-el') !== 'timestamp');

    const moves = [];
    let hasZeroBasedNode = false;
    for (const el of nodes) {
      if (el.getAttribute('data-move-list-el') === 'timestamp') continue;
      const dataPly = el.getAttribute('data-ply');
      const dataNode = el.getAttribute('data-node');
      let ply = null;
      let fromDataNode = false;

      if (dataPly !== null && dataPly !== '') {
        const parsed = Number.parseInt(dataPly, 10);
        if (!Number.isFinite(parsed) || parsed < 1) continue;
        ply = parsed;
      } else if (dataNode !== null && dataNode !== '') {
        const nodeMatch = dataNode.match(/^(\d+)-(\d+)$/);
        if (nodeMatch) {
          const variation = Number.parseInt(nodeMatch[1], 10);
          const nodePly = Number.parseInt(nodeMatch[2], 10);
          if (variation !== 0 || nodePly < 0) continue;
          ply = nodePly;
          fromDataNode = true;
          if (nodePly === 0) hasZeroBasedNode = true;
        } else {
          const parsed = Number.parseInt(dataNode, 10);
          if (!Number.isFinite(parsed) || parsed < 0) continue;
          ply = parsed;
          fromDataNode = true;
          if (parsed === 0) hasZeroBasedNode = true;
        }
      } else {
        ply = moves.length + 1;
      }

      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const figurineEl = el.querySelector('[data-figurine]');
      const figurine = figurineEl ? (figurineEl.getAttribute('data-figurine') || '').trim().toUpperCase() : '';
      const sanMatch = text.match(/([O0]-[O0](?:-[O0])?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)/);
      let san = sanMatch ? sanMatch[1] : text;
      if (figurine && /^[KQRBN]$/.test(figurine) && !san.startsWith(figurine) && !/^[O0]-/.test(san)) {
        san = `${figurine}${san}`;
      }
      if (!san) continue;

      const annotationEl = el.querySelector('.node-annotation-icon');
      const svgGroupIds = annotationEl
        ? Array.from(annotationEl.querySelectorAll('svg g[id]'))
            .map((g) => g.getAttribute('id'))
            .filter(Boolean)
        : [];
      const svgId = annotationEl?.querySelector('svg[id]')?.getAttribute('id') ?? null;

      const iconEl = el.querySelector(
        '[class*="classification"], [data-classification], [data-glyph], [aria-label], [title]',
      );
      const semanticHints = [
        ...svgGroupIds,
        svgId,
        annotationEl?.getAttribute('data-classification'),
        annotationEl?.querySelector('[data-classification]')?.getAttribute('data-classification'),
        annotationEl?.getAttribute('aria-label'),
        annotationEl?.getAttribute('title'),
        iconEl?.getAttribute('data-classification'),
        iconEl?.getAttribute('aria-label'),
        iconEl?.getAttribute('title'),
        el.getAttribute('data-classification'),
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
      ].filter(Boolean);
      const classHints = [
        annotationEl?.getAttribute('class'),
        iconEl?.getAttribute('class'),
        el.getAttribute('class'),
      ].filter(Boolean);

      const evalEl = el.querySelector('[class*="eval"], [class*="score"]');
      const evalText = evalEl ? (evalEl.textContent || '').trim() : null;

      moves.push({
        ply,
        fromDataNode,
        san,
        semanticHints,
        classHints,
        evalText,
      });
    }

    // Chess.com renders mainline data-node as 0-0 (ply 1), 0-1 (ply 2), etc.
    if (hasZeroBasedNode) {
      for (const item of moves) {
        if (item.fromDataNode) item.ply += 1;
      }
    }

    const accuracyValues = Array.from(
      document.querySelectorAll('[class*="accuracy"] [class*="value"], [data-cy*="accuracy"], .accuracy-score-value'),
    )
      .map((el) => (el.textContent || '').trim())
      .filter((t) => /^\d{1,3}(?:\.\d+)?%?$/.test(t));

    return { moves, accuracyValues };
  });

  if (!raw.moves || raw.moves.length === 0) return null;

  const deduped = new Map();
  for (const item of raw.moves) {
    if (!deduped.has(item.ply)) {
      deduped.set(item.ply, item);
    }
  }

  const ordered = Array.from(deduped.values()).sort((a, b) => a.ply - b.ply);
  let recognizedCount = 0;
  const moves = ordered.map((item) => {
    let normalized = { classification: 'unknown', rawClassification: '' };
    for (const hint of item.semanticHints) {
      const candidate = normalizeClassification(hint);
      if (candidate.classification !== 'unknown') {
        normalized = candidate;
        break;
      }
      if (!normalized.rawClassification && candidate.rawClassification) {
        normalized = candidate;
      }
    }
    if (normalized.classification === 'unknown') {
      for (const hint of item.classHints) {
        const candidate = normalizeClassification(hint);
        if (candidate.classification !== 'unknown') {
          normalized = candidate;
          break;
        }
      }
    }
    if (normalized.classification !== 'unknown') recognizedCount += 1;
    const record = {
      ply: item.ply,
      color: item.ply % 2 === 1 ? 'white' : 'black',
      san: item.san,
      classification: normalized.classification,
    };
    if (normalized.classification === 'unknown' && normalized.rawClassification) {
      record.rawClassification = normalized.rawClassification;
    }
    if (item.evalText) {
      record.eval = item.evalText;
    }
    return record;
  });

  if (recognizedCount === 0) return null;

  let accuracy = null;
  if (raw.accuracyValues.length >= 2) {
    const first = toFiniteNumber(raw.accuracyValues[0]);
    const second = toFiniteNumber(raw.accuracyValues[1]);
    if (first !== null && second !== null) {
      accuracy = { white: first, black: second };
    }
  }

  return { moves, accuracy, recognizedCount };
}

async function clickStartReviewIfPresent(page) {
  return page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const target = buttons.find((btn) => {
      if (btn.disabled) return false;
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const text = (btn.textContent || btn.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      return /^(inizia revisione|start review|rivedi partita|avvia revisione|review game)$/i.test(text);
    });
    if (target) {
      target.click();
      return (target.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return null;
  }).catch(() => null);
}

async function revealAllMoveAnnotations(page) {
  const clicked = await page.evaluate(() => {
    const selectors = [
      'button[aria-label*="Ultima mossa"]',
      'button[aria-label*="Last Move"]',
      'button[title*="Ultima mossa"]',
      'button[title*="Last Move"]',
    ];
    for (const selector of selectors) {
      const btn = document.querySelector(selector);
      if (btn && !btn.disabled) {
        btn.click();
        return true;
      }
    }
    const buttons = Array.from(document.querySelectorAll('button'));
    const match = buttons.find((btn) => {
      const text = (btn.textContent || btn.getAttribute('aria-label') || '').trim();
      return /ultima mossa|last move/i.test(text);
    });
    if (match && !match.disabled) {
      match.click();
      return true;
    }
    return false;
  }).catch(() => false);

  if (!clicked) {
    await page.keyboard.press('End').catch(() => {});
  }
  await sleep(1500);
}

async function stepThroughMoveFeedback(page, moves) {
  const feedbackByPly = await page.evaluate(async () => {
    const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const nodes = Array.from(document.querySelectorAll('div.main-line-ply[data-node]'));
    const results = [];
    let hasZero = false;

    for (const el of nodes) {
      const dataNode = el.getAttribute('data-node') || '';
      const match = dataNode.match(/^(\d+)-(\d+)$/);
      if (!match) continue;
      const variation = Number.parseInt(match[1], 10);
      const nodePly = Number.parseInt(match[2], 10);
      if (variation !== 0 || nodePly < 0) continue;
      if (nodePly === 0) hasZero = true;

      el.click();
      await sleepMs(130);

      const coach = document.querySelector(
        '[class*="move-feedback"], [class*="coach-comment"], [class*="speech-bubble"], [class*="bot-speech"], [class*="review-move"]',
      );
      const coachText = (coach?.textContent || '').replace(/\s+/g, ' ').trim();
      const svgIds = coach
        ? Array.from(coach.querySelectorAll('svg g[id]')).map((g) => g.getAttribute('id')).filter(Boolean)
        : [];
      const evalMatch = coachText.match(/([+-]\d+(?:\.\d+)?|[+-]?M\d+|#|0\.00)\b/);
      const evalText = evalMatch ? evalMatch[1] : null;
      const labelText = evalText ? coachText.replace(evalText, '').replace(/\s+/g, ' ').trim() : coachText;

      results.push({
        ply: nodePly,
        labelText,
        svgIds,
        evalText,
      });
    }

    if (hasZero) {
      for (const item of results) item.ply += 1;
    }
    return results;
  }).catch(() => []);

  const byPly = new Map();
  for (const entry of feedbackByPly) {
    byPly.set(entry.ply, entry);
  }

  let updated = 0;
  let recognized = 0;
  for (const move of moves) {
    const entry = byPly.get(move.ply);
    if (entry) {
      if (move.classification === 'unknown') {
        const hints = [...entry.svgIds, entry.labelText].filter(Boolean);
        for (const hint of hints) {
          const normalized = normalizeClassification(hint);
          if (normalized.classification !== 'unknown') {
            move.classification = normalized.classification;
            delete move.rawClassification;
            updated += 1;
            break;
          }
          if (!move.rawClassification && normalized.rawClassification) {
            move.rawClassification = normalized.rawClassification;
          }
        }
      }
      if (!move.eval && entry.evalText) {
        move.eval = entry.evalText;
      }
    }
    if (move.classification !== 'unknown') recognized += 1;
  }

  return { updated, recognized };
}

function buildBlockerInstructions(blocker, profileDir) {
  const lines = [
    '',
    `[PAUSED] ${blocker.reason}`,
    'All previously saved label files remain intact.',
    '',
  ];
  if (blocker.kind === 'login') {
    lines.push(
      'What to do:',
      `  1. Complete sign-in manually in the opened browser window (session is saved in ${profileDir}).`,
      '  2. Re-run the exact same command to resume from the remaining games.',
    );
  } else if (blocker.kind === 'challenge') {
    lines.push(
      'What to do:',
      '  1. Complete the verification challenge manually in the browser window.',
      '  2. Wait a moment, then re-run the exact same command to resume.',
    );
  } else if (blocker.kind === 'paywall') {
    lines.push(
      'What to do:',
      '  1. Your account has hit a Game Review limit or paywall for now.',
      '  2. Re-run the exact same command later once Game Review is available again.',
    );
  }
  return lines.join('\n');
}

function sanitizeDebugUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    for (const key of ['token', 'auth', 'key', 'session', 'jwt', 'code', 'signature']) {
      if (parsed.searchParams.has(key)) parsed.searchParams.set(key, '<redacted>');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function summarizeTopLevelKeys(json) {
  if (json === null || json === undefined) return 'null';
  if (Array.isArray(json)) return `array(len=${json.length})`;
  if (typeof json === 'object') {
    const keys = Object.keys(json).slice(0, 15);
    return keys.length > 0 ? keys.join(', ') : '(empty object)';
  }
  return typeof json;
}

async function printDomDiagnostics(page) {
  const diag = await page.evaluate(() => {
    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const buttons = Array.from(document.querySelectorAll('button, [role="tab"]'))
      .filter(isVisible)
      .map((el) => (el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const uniqueButtons = Array.from(new Set(buttons)).slice(0, 25);

    const counts = {
      '[data-ply]': document.querySelectorAll('[data-ply]').length,
      '[data-node]': document.querySelectorAll('[data-node]').length,
      'wc-vertical-move-list': document.querySelectorAll('wc-vertical-move-list').length,
      '[class*="classification"]': document.querySelectorAll('[class*="classification"]').length,
      '[class*="move-list"]': document.querySelectorAll('[class*="move-list"]').length,
      '[class*="annotation"]': document.querySelectorAll('[class*="annotation"]').length,
    };

    const midNodeSamples = ['0-10', '0-20', '0-30'].map((nodeId) => {
      const el = document.querySelector(`div[data-node="${nodeId}"], [data-node="${nodeId}"]`);
      if (!el) return { nodeId, html: null, parentHtml: null };
      const parent = el.closest('.move-node, .main-line-row, .move-list-row') || el.parentElement;
      return {
        nodeId,
        html: el.outerHTML.replace(/\s+/g, ' ').slice(0, 400),
        parentHtml: parent ? parent.outerHTML.replace(/\s+/g, ' ').slice(0, 400) : null,
      };
    });

    const moveListContainer = document.querySelector('wc-vertical-move-list, wc-simple-move-list, [class*="move-list"]');
    const iconSamples = moveListContainer
      ? Array.from(moveListContainer.querySelectorAll('img, svg, span[class*="icon"], [class*="annotation"]'))
          .slice(0, 10)
          .map((el) => el.outerHTML.replace(/\s+/g, ' ').slice(0, 250))
      : [];

    const accuracyRe = /precisione|brillante|ottima|migliore|imprecisione|errore|svista|libro|accuracy|brilliant|great|blunder/i;
    const accuracySnippets = Array.from(document.querySelectorAll('div, span, p, button, td'))
      .filter((el) => el.children.length <= 2 && isVisible(el))
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter((text) => text.length > 0 && text.length <= 120 && accuracyRe.test(text));
    const uniqueAccuracySnippets = Array.from(new Set(accuracySnippets)).slice(0, 10);

    const shadowHosts = Array.from(document.querySelectorAll('*'))
      .filter((el) => el.tagName.includes('-') && el.shadowRoot)
      .map((el) => el.tagName.toLowerCase());
    const uniqueShadowHosts = Array.from(new Set(shadowHosts)).slice(0, 20);

    return {
      buttons: uniqueButtons,
      counts,
      midNodeSamples,
      iconSamples,
      accuracySnippets: uniqueAccuracySnippets,
      shadowHosts: uniqueShadowHosts,
    };
  });

  console.log('[DEBUG] Visible buttons/tabs (all languages, up to 25):');
  if (diag.buttons.length === 0) {
    console.log('  (none)');
  } else {
    for (const label of diag.buttons) {
      console.log(`  - ${label.slice(0, 100)}`);
    }
  }
  console.log('[DEBUG] DOM counts:', JSON.stringify(diag.counts));
  console.log('[DEBUG] Mid-game node samples:');
  for (const sample of diag.midNodeSamples) {
    if (!sample.html) {
      console.log(`  ${sample.nodeId}: (not found)`);
      continue;
    }
    console.log(`  ${sample.nodeId}: ${sample.html}`);
    if (sample.parentHtml) {
      console.log(`  ${sample.nodeId} parent: ${sample.parentHtml}`);
    }
  }
  console.log(`[DEBUG] Move-list icons/svgs/annotations (${diag.iconSamples.length}):`);
  for (const icon of diag.iconSamples) {
    console.log(`  ${icon}`);
  }
  console.log('[DEBUG] Accuracy/classification text snippets:');
  if (diag.accuracySnippets.length === 0) {
    console.log('  (none)');
  } else {
    for (const snippet of diag.accuracySnippets) {
      console.log(`  - ${snippet}`);
    }
  }
  console.log('[DEBUG] Custom elements with open shadowRoot:', diag.shadowHosts.length > 0 ? diag.shadowHosts.join(', ') : '(none)');
}

async function collectOneGame(page, game, labelsDir, profileDir, { debug = false } = {}) {
  const url = `https://www.chess.com/analysis/game/live/${game.id}?tab=review`;
  let captured = null;
  const debugJsonLogs = [];
  const debugOtherLogs = [];
  const debugWsLogs = [];
  const wsKeywordRe = /classification|accuracy|caps|brilliant|blunder|positions/i;
  const secretFieldRe = /cookie|authorization|bearer|token|password|secret/i;
  const serviceUrlRe = /chess\.com\/service\/|api\.chess\.com\/rpc\/|\/callback\//i;

  const onResponse = async (response) => {
    const responseUrl = response.url();
    const contentType = response.headers()['content-type'] || '';
    const isJson = contentType.includes('application/json');
    const isReviewUrl = isLikelyReviewResponseUrl(responseUrl);
    if (debug && serviceUrlRe.test(responseUrl) && (!isJson || response.status() === 200)) {
      debugOtherLogs.push({
        status: response.status(),
        contentType: contentType || '(none)',
        url: sanitizeDebugUrl(responseUrl),
      });
    }
    if (!isJson) return;
    if (!isReviewUrl && !debug) return;

    try {
      const json = await response.json();
      if (debug) {
        debugJsonLogs.push({
          status: response.status(),
          url: sanitizeDebugUrl(responseUrl),
          keys: summarizeTopLevelKeys(json),
        });
        if (/\/callback\/analysis\/game\//i.test(responseUrl) && json && typeof json === 'object') {
          const debugPath = path.join(path.dirname(labelsDir), `debug-callback-${game.id}.json`);
          try {
            writeJsonAtomic(debugPath, {
              data: json.data ?? null,
              selfAnalysis: json.selfAnalysis ?? null,
            });
            console.log(`[DEBUG] Saved callback payload to ${debugPath}`);
          } catch (err) {
            console.log(`[DEBUG] Failed to save callback payload: ${err.message}`);
          }
          console.log(`[DEBUG] callback data keys: ${summarizeTopLevelKeys(json.data)}`);
          for (const line of summarizeDebugArrayItems(json.data)) {
            console.log(`[DEBUG]   ${line}`);
          }
        }
      }
      if (!isReviewUrl) return;
      const extracted = extractMovesFromJsonPayload(json);
      if (extracted && extracted.moves.length > 0 && (!captured || extracted.moves.length > captured.moves.length)) {
        captured = extracted;
      }
    } catch {
      // Ignore non-JSON or aborted responses.
    }
  };

  const onWebSocket = (ws) => {
    const wsUrl = sanitizeDebugUrl(ws.url());
    ws.on('framereceived', (frame) => {
      const payload = typeof frame.payload === 'string' ? frame.payload : '';
      if (!payload || !wsKeywordRe.test(payload) || secretFieldRe.test(payload)) return;
      if (debugWsLogs.length < 15) {
        debugWsLogs.push({ url: wsUrl, snippet: payload.slice(0, 300) });
      }
    });
  };

  page.on('response', onResponse);
  if (debug) {
    page.on('websocket', onWebSocket);
  }
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });

    const baseTimeoutMs = 25_000;
    const maxTimeoutMs = 45_000;
    const startTime = Date.now();
    let deadline = startTime + baseTimeoutMs;
    let extraction = null;
    let startedReview = false;
    let revealed = false;

    while (Date.now() < deadline) {
      const blocker = await detectBlocker(page, { includePaywall: false });
      if (blocker) {
        console.error(buildBlockerInstructions(blocker, profileDir));
        return { status: 'blocked', blocker };
      }

      if (captured && captured.moves.length > 0) {
        extraction = captured;
        break;
      }

      if (!startedReview) {
        const clickedLabel = await clickStartReviewIfPresent(page);
        if (clickedLabel) {
          startedReview = true;
          if (debug) console.log(`[DEBUG] Clicked "${clickedLabel}"`);
          await sleep(1500);
          continue;
        }
      }

      if (!revealed) {
        const nodeCount = await page.locator('div.main-line-ply[data-node]').count().catch(() => 0);
        if (nodeCount >= Math.min(game.uci.length, 4)) {
          await revealAllMoveAnnotations(page);
          revealed = true;
        }
      }

      const domResult = await extractFromDom(page);
      if (domResult && domResult.moves.length >= Math.min(game.uci.length, 4)) {
        if (domResult.moves.length >= game.uci.length && domResult.recognizedCount < domResult.moves.length) {
          const stepped = await stepThroughMoveFeedback(page, domResult.moves);
          domResult.recognizedCount = stepped.recognized;
          if (debug) {
            console.log(`[DEBUG] Stepped through ${domResult.moves.length} moves: updated ${stepped.updated}, recognized ${stepped.recognized}/${domResult.moves.length}`);
          }
        }
        if (!extraction || domResult.recognizedCount > (extraction.recognizedCount ?? 0)) {
          extraction = domResult;
        }
        if (domResult.moves.length >= game.uci.length && domResult.recognizedCount >= game.uci.length * 0.8) {
          break;
        }
      }

      // Extend poll window slightly if a review progress bar appears to still be running.
      if (Date.now() + 2000 >= deadline && deadline - startTime < maxTimeoutMs) {
        const isReviewRunning = await page.evaluate(() => {
          return Boolean(
            document.querySelector('[class*="progress-bar"], [role="progressbar"], [class*="review-loading"]'),
          );
        }).catch(() => false);
        if (isReviewRunning) {
          deadline = Math.min(startTime + maxTimeoutMs, deadline + 5_000);
        }
      }

      await sleep(1000);
    }

    if (!extraction) {
      const blocker = await detectBlocker(page, { includePaywall: true });
      if (blocker) {
        console.error(buildBlockerInstructions(blocker, profileDir));
        return { status: 'blocked', blocker };
      }
      if (debug) {
        const title = await page.title().catch(() => '');
        console.log(`[DEBUG] Final URL  : ${sanitizeDebugUrl(page.url())}`);
        console.log(`[DEBUG] Page title : ${title}`);
        console.log(`[DEBUG] JSON responses (${debugJsonLogs.length}):`);
        for (const entry of debugJsonLogs.slice(0, 40)) {
          console.log(`  ${entry.status} ${entry.url} -> keys: ${entry.keys}`);
        }
        if (debugJsonLogs.length > 40) {
          console.log(`  ... and ${debugJsonLogs.length - 40} more`);
        }
        console.log(`[DEBUG] Service/RPC/callback responses (${debugOtherLogs.length}):`);
        for (const entry of debugOtherLogs.slice(0, 40)) {
          console.log(`  ${entry.status} [${entry.contentType}] ${entry.url}`);
        }
        if (debugOtherLogs.length > 40) {
          console.log(`  ... and ${debugOtherLogs.length - 40} more`);
        }
        console.log(`[DEBUG] WebSocket matches (${debugWsLogs.length}):`);
        for (const entry of debugWsLogs) {
          console.log(`  ${entry.url} -> ${entry.snippet}`);
        }
        await printDomDiagnostics(page);
      }
      return { status: 'missing' };
    }

    const partial = extraction.moves.length < game.uci.length;
    const output = {
      id: String(game.id),
      source: 'chess.com',
      collectedAt: new Date().toISOString(),
      url,
      accuracy: extraction.accuracy ?? game.accuracy ?? null,
      moves: extraction.moves,
    };
    if (partial) {
      output.partial = true;
    }

    const targetPath = path.join(labelsDir, `${game.id}.json`);
    writeJsonAtomic(targetPath, output);
    return { status: 'saved', count: extraction.moves.length, expected: game.uci.length, partial };
  } finally {
    page.off('response', onResponse);
    if (debug) {
      page.off('websocket', onWebSocket);
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  const gamesPath = path.join(opts.calFolder, 'games.json');
  const analysesDir = path.join(opts.calFolder, 'analyses');
  const labelsDir = path.join(opts.calFolder, 'labels');

  if (!fs.existsSync(gamesPath)) {
    throw new Error(`games.json not found at ${gamesPath}`);
  }

  const allGames = JSON.parse(fs.readFileSync(gamesPath, 'utf8'));
  const existingLabels = new Set();
  if (fs.existsSync(labelsDir)) {
    for (const entry of fs.readdirSync(labelsDir)) {
      if (entry.endsWith('.json')) {
        existingLabels.add(entry.slice(0, -5));
      }
    }
  }

  const matching = allGames.filter((game) => {
    if (!matchesGroup(game.group, opts.group)) return false;
    if (opts.split !== 'all' && game.split !== opts.split) return false;
    if (opts.onlyAnalysed && !fs.existsSync(path.join(analysesDir, `${game.id}.json`))) return false;
    return true;
  });

  const alreadyLabelled = matching.filter((game) => existingLabels.has(String(game.id))).length;
  let pending = matching.filter((game) => !existingLabels.has(String(game.id)));
  if (opts.limit !== null) {
    pending = pending.slice(0, opts.limit);
  }

  console.log(
    [
      `Calibration folder : ${opts.calFolder}`,
      `Filter             : group=${opts.group}, split=${opts.split}, onlyAnalysed=${opts.onlyAnalysed}`,
      `Total in games.json: ${allGames.length}`,
      `Matching filter    : ${matching.length}`,
      `Already labelled   : ${alreadyLabelled}`,
      `Pending this run   : ${pending.length}`,
      `Profile dir        : ${opts.profileDir}`,
    ].join('\n'),
  );

  if (opts.dryRun) {
    const preview = pending.slice(0, 10).map((g) => `  - ${g.id} (${g.group}/${g.split}, ${g.uci.length} plies)`);
    if (preview.length > 0) {
      console.log('First pending games:');
      console.log(preview.join('\n'));
      if (pending.length > preview.length) {
        console.log(`  ... and ${pending.length - preview.length} more`);
      }
    }
    return;
  }

  if (pending.length === 0) {
    console.log('Nothing to collect.');
    return;
  }

  const { chromium, source } = await loadPlaywright();
  console.log(
    opts.cdpUrl
      ? `Loaded ${source}. Connecting to browser via CDP...`
      : `Loaded ${source}. Launching visible persistent browser...`,
  );
  const session = await launchBrowser(chromium, opts);
  console.log(`Browser: ${session.label}`);

  let stopRequested = false;
  const onSignal = () => {
    stopRequested = true;
    console.log('\nStop signal received. Finishing cleanup and keeping saved labels.');
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  let saved = 0;
  let missing = 0;
  let exitCode = 0;

  try {
    const { page } = session;

    if (opts.loginFirst) {
      console.log('Opening https://www.chess.com/login ...');
      await page.goto('https://www.chess.com/login', { waitUntil: 'domcontentloaded', timeout: 45_000 });
      if (!process.stdin.isTTY) {
        console.error('[PAUSED] --login requires an interactive terminal to wait for Enter.');
        exitCode = 2;
        return;
      }
      const action = await waitForUserAction(
        'Sign in to Chess.com in the open browser window, then press ENTER to start collecting (or type q + ENTER to stop): ',
      );
      if (action === 'quit' || stopRequested) {
        console.log('Stopped before collecting any games.');
        return;
      }
    }

    for (let i = 0; i < pending.length; i += 1) {
      if (stopRequested) break;
      const game = pending[i];
      console.log(`[${i + 1}/${pending.length}] Game ${game.id} (${game.group}/${game.split}, ${game.uci.length} plies)...`);

      let retryGame = true;
      while (retryGame && !stopRequested) {
        retryGame = false;
        try {
          const result = await collectOneGame(page, game, labelsDir, opts.profileDir, { debug: opts.debug });
          if (result.status === 'blocked') {
            const canPause =
              process.stdin.isTTY &&
              (result.blocker.kind === 'login' ||
                result.blocker.kind === 'challenge' ||
                result.blocker.kind === 'captcha');

            if (canPause) {
              const action = await waitForUserAction(
                'Complete the step in the open browser window, then press ENTER to retry this game (or type q + ENTER to stop): ',
              );
              if (action === 'quit' || stopRequested) {
                stopRequested = true;
                break;
              }
              retryGame = true;
              continue;
            }

            exitCode = 2;
            stopRequested = true;
            break;
          }
          if (result.status === 'saved') {
            saved += 1;
            const partialNote = result.partial ? ' [partial]' : '';
            console.log(`  Saved ${result.count}/${result.expected} moves${partialNote}.`);
          } else {
            missing += 1;
            console.log('  Could not extract move classifications (skipped).');
          }
        } catch (err) {
          missing += 1;
          console.error(`  Error on game ${game.id}: ${err.message}`);
        }
      }

      if (i + 1 < pending.length && !stopRequested && opts.delayMs > 0) {
        await sleep(opts.delayMs);
      }
    }
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await session.close();
  }

  console.log(`Done. Saved: ${saved}, skipped: ${missing}.`);
  if (exitCode !== 0) {
    process.exit(exitCode);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
