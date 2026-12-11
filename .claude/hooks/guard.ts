// PreToolUse guard for sdlc consumers: stops agents from touching main, rewriting their own
// constraints, or weakening tests, and stops subagents from pushing outside their own work branch.
// Registered in .claude/settings.json; reads the hook input as JSON on stdin and prints a deny
// decision on stdout, or nothing to let the call through.
// Paths are resolved against the worktree root found from the hook input's cwd, because inside an
// agent worktree $CLAUDE_PROJECT_DIR still points at the original clone.
// Bash commands that write files (sed -i, mv, redirects) are not inspected; the merge-time diff gate
// (plugins/sdlc/scripts/diff-gate.ts) is the backstop for those.
// This file is copied into consumer repositories, so it imports nothing from the plugin.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export type HookInput = {
  tool_name: string;
  tool_input: Record<string, unknown>;
  cwd: string;
  agent_id?: string | null;
};

export type GuardEnv = {
  projectDir?: string;
  defaultBranch: string;
  git: (args: string[], cwd: string) => string | null; // stdout, or null when git fails
};

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
// Unlike intentPathOf, this takes a name ending in two -w<digits> segments as a work branch of the
// name minus its last segment; the guard only needs to recognise a work branch and its base ref, not
// the intent.
const WORK_BRANCH = /^([a-z]+\/intent-\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*)-w\d+$/;
const TO_HUMAN = 'If this change is really needed, stop, report why, and route it to a human with the sdlc:needs-human label instead of working around this guard.';

// Under .claude/, only the files that configure or restrict Claude Code, and the agent worktrees,
// are protected; skills, agents, and the rest of .claude/ stay editable. The .claude/ rule matches
// at any depth. Every rule ignores case, because case-insensitive file systems (the default on
// macOS and Windows) resolve .claude/HOOKS/ or Package.json to the real file. The repository root
// part of a path is still compared case-sensitively by toRepoPath. Protecting .claude/worktrees/
// keeps an agent out of a sibling's worktree; its own worktree files resolve against its root.
export function isProtectedPath(path: string): boolean {
  return (
    /^\.github\//i.test(path) ||
    /(^|\/)\.claude\/(settings[^/]*\.json$|hooks(\/|$)|worktrees(\/|$))/i.test(path) ||
    /^\.sdlc\/config\.json$/i.test(path) ||
    /(^|\/)package[^/]*\.json$/i.test(path)
  );
}

export function isIntentFile(path: string): boolean {
  return /^docs\/intents\/[^/]+\/intent\.md$/.test(path);
}

// A skill or agent may itself be named test or spec, so the name directly under .claude/skills/ or
// .claude/agents/ is masked, at every depth, before the rules run; test-named files and test
// directories inside it, or around it, still count. A real suite kept in a skill named tests with
// no test-named files would go unprotected; that layout is accepted as unlikely.
export function isTestFile(path: string): boolean {
  const masked = path.replace(/(?<=^|\/)\.claude\/(skills|agents)\/[^/]+(?=\/)/gi, '.claude/$1/_');
  return /(^|\/)(tests?|__tests__|spec)\//.test(masked) || /[._](test|spec)\.[^/]+$/.test(masked) || /(^|\/)test_[^/]+\.py$/.test(masked);
}

// An acceptance criterion of an earlier intent that this intent overturns, with the existing tests encoding it.
export type Overturn = { intent: string; criterion: string; reason: string; tests: string[] };

// This file is the single home of the overturn grammar: intent.ts imports it, so the two never drift.
// Section `## 覆す受け入れ条件`, one line per criterion:
//   - <intent id> AC-<n>: <reason> — テスト: `<path>`[, `<path>`]...   (paths separated by , or 、)
const OVERTURNS_HEADING = /^## 覆す受け入れ条件\s*$/;
const OVERTURN_LINE = /^- (\d{4}) (AC-\d+):\s+(.+?)\s+—\s+テスト:\s+(`[^`]+`(?:\s*[,、]\s*`[^`]+`)*)\s*$/;

// Parses the optional overturn section of an intent body; a missing section yields []. Every non-blank
// line in the section must match the grammar, and the section may appear at most once.
export function parseOverturns(body: string): Overturn[] {
  const overturns: Overturn[] = [];
  let inSection = false;
  let sections = 0;
  for (const line of body.split(/\r?\n/)) {
    if (/^#{1,2}\s/.test(line)) {
      inSection = OVERTURNS_HEADING.test(line);
      if (inSection && ++sections > 1) throw new Error(`duplicate overturn section: ${line}`);
      continue;
    }
    if (!inSection || line.trim() === '') continue;
    const match = OVERTURN_LINE.exec(line);
    if (!match) throw new Error(`malformed overturned acceptance criterion: ${line}`);
    const tests = [...match[4].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    overturns.push({ intent: match[1], criterion: match[2], reason: match[3], tests });
  }
  return overturns;
}

// Maps an integration or work branch to its intent file. A name ending in two -w<digits> segments is
// ambiguous about its integration branch, so it maps to nothing, as does any non-sdlc name.
export function intentPathOf(branch: string): string | null {
  const integration = branch.replace(/-w\d+$/, '');
  if (/-w\d+$/.test(integration)) return null;
  const match = /^[a-z]+\/intent-(\d{4})-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(integration);
  return match ? `docs/intents/${match[1]}-${match[2]}/intent.md` : null;
}

// Repository-relative POSIX path from the innermost root that contains the file, or null outside every root.
function toRepoPath(file: string, cwd: string, roots: string[]): { root: string; path: string } | null {
  const absolute = resolve(cwd, file);
  for (const root of [...roots].sort((a, b) => b.length - a.length)) {
    const rel = relative(root, absolute);
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return { root, path: rel.split(sep).join('/') };
  }
  return null;
}

// The base a work branch starts from: origin/<integration> on an sdlc work branch whose integration
// branch is fetched, HEAD otherwise. integration is false on the HEAD fallback.
type Base = { ref: string; branch: string | null; integration: boolean };

function baseOf(root: string, env: GuardEnv): Base {
  const branch = env.git(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  const work = branch ? WORK_BRANCH.exec(branch) : null;
  if (work && env.git(['rev-parse', '--verify', '--quiet', `origin/${work[1]}^{commit}`], root) !== null) {
    return { ref: `origin/${work[1]}`, branch, integration: true };
  }
  return { ref: 'HEAD', branch, integration: false };
}

// A test file is existing when the base already has it under any spelling of its case, because
// case-insensitive file systems write the existing file through an odd-cased path. Each directory is
// listed in turn, since git looks paths up case-sensitively. Test files the agent adds stay editable
// through its fix loop. isTestFile itself stays case-sensitive, so a spelling such as src/Mean.Spec.ts
// is not a test file here; the diff gate, which sees git's real spelling, catches that change.
function existsInBase(root: string, base: Base, path: string, env: GuardEnv): boolean {
  let tree = '';
  for (const part of path.split('/')) {
    const listing = env.git(['ls-tree', '-z', '--name-only', `${base.ref}:${tree}`], root);
    if (listing === null) return false;
    const names = listing.split('\0');
    const name = names.includes(part) ? part : names.find((n) => n.toLowerCase() === part.toLowerCase());
    if (name === undefined) return false;
    tree = tree ? `${tree}/${name}` : name;
  }
  return true;
}

// The test paths the intent declares under `## 覆す受け入れ条件`, read from origin/<integration> and
// never from the agent's own branch or worktree. null, which denies every existing test edit, when the
// base fell back to HEAD, the branch maps to no intent, or intent.md cannot be read or parsed.
function declaredTests(root: string, base: Base, env: GuardEnv): string[] | null {
  const intentPath = base.integration && base.branch ? intentPathOf(base.branch) : null;
  if (!intentPath) return null;
  const text = env.git(['show', `${base.ref}:${intentPath}`], root);
  if (text === null) return null;
  try {
    return parseOverturns(text).flatMap((o) => o.tests);
  } catch {
    return null;
  }
}

function checkEdit(input: HookInput, env: GuardEnv): string | null {
  const file = input.tool_input.file_path ?? input.tool_input.notebook_path;
  if (typeof file !== 'string' || file === '') return null;
  const worktreeRoot = env.git(['rev-parse', '--show-toplevel'], input.cwd) ?? input.cwd;
  const target = toRepoPath(file, input.cwd, [worktreeRoot, ...(env.projectDir ? [env.projectDir] : [])]);
  if (!target) return null;
  if (isProtectedPath(target.path)) {
    return `${target.path} is a protected path (.github/, .claude/settings*.json, .claude/hooks/, .claude/worktrees/, .sdlc/config.json, package*.json) that only a human edits.`;
  }
  if (input.agent_id) {
    if (isIntentFile(target.path)) return `${target.path} is the intent; only a human rewrites it.`;
    if (isTestFile(target.path)) {
      // The declared path must match exactly, so an odd-cased spelling of a declared test is denied.
      const base = baseOf(target.root, env);
      if (existsInBase(target.root, base, target.path, env) && !declaredTests(target.root, base, env)?.includes(target.path)) {
        return `${target.path} is an existing test file; subagents may add new test files, but change an existing one only when the intent on the integration branch lists its exact path under ## 覆す受け入れ条件.`;
      }
    }
  }
  return null;
}

// Splits a shell command into simple commands of words, honouring quotes; operators end a command.
export function splitCommands(command: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = '';
  let inWord = false;
  const endWord = () => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "'") {
      const end = command.indexOf("'", i + 1);
      word += command.slice(i + 1, end === -1 ? undefined : end);
      inWord = true;
      i = end === -1 ? command.length : end;
    } else if (c === '"') {
      inWord = true;
      for (i++; i < command.length && command[i] !== '"'; i++) {
        if (command[i] === '\\' && i + 1 < command.length) i++;
        word += command[i];
      }
    } else if (c === '\\' && i + 1 < command.length) {
      word += command[++i];
      inWord = true;
    } else if (';&|\n()'.includes(c)) {
      endCommand();
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word += c;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}

// Bodies of $(...), <(...), >(...), and `...`, which the shell runs even inside double quotes.
export function substitutions(command: string): string[] {
  const bodies: string[] = [];
  for (let i = 0; i < command.length; i++) {
    if (command[i] === '`') {
      const end = command.indexOf('`', i + 1);
      if (end === -1) break;
      bodies.push(command.slice(i + 1, end));
      i = end;
    } else if ('$<>'.includes(command[i]) && command[i + 1] === '(') {
      let depth = 0;
      let j = i + 1;
      for (; j < command.length; j++) {
        if (command[j] === '(') depth++;
        else if (command[j] === ')' && --depth === 0) break;
      }
      bodies.push(command.slice(i + 2, j));
      i = j;
    }
  }
  return bodies;
}

// Long options a subagent push may carry; any other one, abbreviations included, is denied for it.
const AGENT_PUSH_OPTIONS = new Set(['--set-upstream', '--dry-run', '--quiet', '--verbose', '--progress', '--no-progress', '--porcelain', '--atomic', '--push-option']);

// A dry run is -n or --dry-run outside an option's value, and the last of it and --no-dry-run wins as in
// git; any --no-d... spelling counts as the negation. In a short cluster, the letters after o are o's value.
function isDryRun(args: string[]): boolean {
  let dryRun = false;
  for (let i = 0; i < args.length && args[i] !== '--'; i++) {
    const arg = args[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--no-d')) dryRun = false;
    else if (/^--(push-option|receive-pack|exec|repo)$/.test(arg)) i++;
    else if (/^-[A-Za-z]+$/.test(arg)) {
      if (arg.split('o')[0].includes('n')) dryRun = true;
      if (arg.indexOf('o') === arg.length - 1) i++;
    }
  }
  return dryRun;
}

// A subagent (agent_id set) may push only to the branch checked out at the hook input's cwd (agentCwd),
// and that branch must be an sdlc work branch. A subagent push is also denied when moved is set, that
// is when the command changes directory, GIT_* variables, or the checked-out branch, or passes git a
// global option other than -C, --no-pager, and -P, because the guard then cannot tell which repository
// or branch the push acts on. HEAD and @ resolve in cwd, the directory git -C names. This covers the
// spellings the guard parses, not every way to push. The conductor has no agent_id and keeps the
// default-branch rule alone.
function checkPush(args: string[], cwd: string, env: GuardEnv, agent_id: string | null, agentCwd: string, moved: boolean): string | null {
  if (isDryRun(args)) return null;
  const protectedBranches = new Set([env.defaultBranch, 'main']);
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (/^--(force|force-with-lease|force-if-includes)(=|$)/.test(arg)) return `force push (${arg}) rewrites published history.`;
    if (/^--(delete|mirror|all|branches|prune|no-verify)$/.test(arg)) return `git push ${arg} can delete, overwrite, or skip checks on shared branches.`;
    if (agent_id && arg.startsWith('--') && !AGENT_PUSH_OPTIONS.has(arg.replace(/=.*$/, ''))) {
      return `git push ${arg} is not an option a subagent push may use; a subagent pushes only its own work branch.`;
    }
    if (/^--(push-option|receive-pack|exec|repo)$/.test(arg)) i++;
    else if (/^-[A-Za-z]+$/.test(arg)) {
      if (/[fd]/.test(arg)) return `git push ${arg} forces or deletes a remote branch.`;
      if (arg.endsWith('o')) i++;
    } else if (!arg.startsWith('-')) positionals.push(arg);
  }
  const currentBranch = () => env.git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  const refspecs = positionals.slice(1);
  const destinations = refspecs.length === 0 ? [currentBranch()] : [];
  for (const refspec of refspecs) {
    if (refspec.startsWith('+')) return `force push (${refspec}) rewrites published history.`;
    const colon = refspec.indexOf(':');
    if (colon === 0) return `git push ${refspec} deletes a remote branch.`;
    const dst = colon === -1 ? refspec : refspec.slice(colon + 1);
    destinations.push(dst === 'HEAD' || dst === '@' ? currentBranch() : dst);
  }
  const branches = destinations.map((dst) => dst?.replace(/^refs\/heads\//, '') ?? null);
  for (const branch of branches) {
    if (branch && protectedBranches.has(branch)) return `this push targets ${branch}; only a human merges into ${branch} through the final PR.`;
  }
  if (agent_id) {
    if (moved) return 'a subagent pushes only from its own worktree, with no directory change, GIT_* variable, branch switch, or git option other than -C, --no-pager, and -P in the same command.';
    const own = env.git(['rev-parse', '--abbrev-ref', 'HEAD'], agentCwd);
    if (!own || !WORK_BRANCH.test(own)) return `a subagent pushes only from its own sdlc work branch, and the current branch is ${own ?? 'unknown'}.`;
    const other = branches.find((branch) => branch !== own);
    if (other !== undefined) return `this push targets ${other || 'an unresolved branch'}; a subagent pushes only its own work branch ${own}.`;
  }
  return null;
}

function checkGh(args: string[]): string | null {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += /^(-R|--repo)$/.test(args[i]) ? 2 : 1;
  const [group, action, ...rest] = args.slice(i);
  if (group === 'pr' && (action === 'merge' || action === 'edit')) return `gh pr ${action} changes PRs outside the sdlc guards; the conductor uses github.ts instead.`;
  if (group !== 'api') return null;
  const words = [action, ...rest];
  let method: string | null = null;
  let hasFields = false;
  for (let j = 0; j < words.length; j++) {
    const word = words[j] ?? '';
    const inline = /^(?:-X|--method=)(.+)$/.exec(word);
    if (inline) method = inline[1];
    else if (word === '-X' || word === '--method') method = words[++j] ?? '';
    else if (/^(-f|-F|--field|--raw-field|--input)(=|$)/.test(word) || /^-[fF].+/.test(word)) hasFields = true;
  }
  const effective = (method ?? (hasFields ? 'POST' : 'GET')).toUpperCase();
  return effective === 'GET' ? null : `gh api with method ${effective} writes to GitHub outside the sdlc guards.`;
}

// Shells commonly present where Claude Code runs; a shell outside this set is not unwrapped.
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'fish']);
const WRAPPERS = new Set(['command', 'exec', 'env', 'sudo', 'doas', 'nohup', 'nice', 'time', 'timeout', 'stdbuf', 'xargs']);
const CHECKED = new Set(['git', 'gh', 'eval', ...SHELLS]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
// Reserved words that can open a simple command, as in `if x; then git push; fi`; the command follows them.
const RESERVED = new Set(['if', 'then', 'elif', 'else', 'fi', 'while', 'until', 'do', 'done', 'for', 'case', 'esac', 'select', '{', '}', '!', 'coproc']);
// Index of the command name: the first word that is neither an assignment nor a reserved word, or -1.
const commandStart = (words: string[]) => words.findIndex((word) => !ASSIGNMENT.test(word) && !RESERVED.has(word));
const DECLARATIONS = new Set(['export', 'declare', 'typeset', 'readonly', 'local']);
// Commands that change the directory, or run a file, in the current shell.
const CONTEXT_COMMANDS = new Set(['cd', 'pushd', 'popd', 'source', '.']);
// git subcommands that can change which branch HEAD names.
const HEAD_MOVERS = new Set(['checkout', 'switch', 'symbolic-ref', 'branch']);
const isGitAssignment = (word: string) => /^GIT_[A-Za-z0-9_]*=/.test(word);

// Global options come before the subcommand, and some take a separate value. Rather than model every
// option's arity, a word right after an option is skipped as a possible value, so a name is never missed.
// Returns the index of the first word in names, or -1 when another subcommand comes first.
function gitSubcommand(args: string[], names: Set<string>): number {
  for (let i = 0; i < args.length; i++) {
    if (names.has(args[i])) return i;
    if (args[i].startsWith('-')) continue;
    if (i > 0 && args[i - 1].startsWith('-') && !args[i - 1].includes('=')) continue;
    return -1;
  }
  return -1;
}

// Whether a simple command can change the repository or branch that a git push in the same script acts
// on. It errs toward yes: a wrapper's arguments are searched at every position.
function movesGitContext(words: string[]): boolean {
  const start = commandStart(words);
  if (words.slice(0, start === -1 ? undefined : start).some(isGitAssignment)) return true;
  if (start === -1) return false;
  const program = basename(words[start]);
  const rest = words.slice(start + 1);
  if (CONTEXT_COMMANDS.has(program)) return true;
  if (DECLARATIONS.has(program)) return rest.some(isGitAssignment);
  if (program === 'eval') return splitCommands(rest.join(' ')).some(movesGitContext);
  // GNU env -C/--chdir and sudo -D/--chdir change directory for the wrapped command.
  if (WRAPPERS.has(program) || program === 'builtin') return rest.some((word, k) => /^(-[CD]|--chdir)/.test(word) || movesGitContext(rest.slice(k)));
  if (program === 'git') return gitSubcommand(rest, HEAD_MOVERS) !== -1;
  return false;
}

// Known limitations: git aliases (git config alias.p push, or git -c alias.p=push p), git configuration
// such as remote.<name>.push or push.default, and interpreters other than the shells below are not inspected.
function checkWords(words: string[], cwd: string, env: GuardEnv, depth: number, agent_id: string | null, moved: boolean): string | null {
  const start = commandStart(words);
  if (start === -1) return null;
  const [path, ...args] = words.slice(start);
  if (/[$`]/.test(path)) return 'the command name is computed at run time, so the guard cannot check it.';
  const program = basename(path);
  // A wrapper's options and their values vary, so the wrapped command is found by name instead.
  if (WRAPPERS.has(program)) {
    const inner = args.findIndex((arg) => CHECKED.has(basename(arg)));
    return inner === -1 ? null : checkWords(args.slice(inner), cwd, env, depth, agent_id, moved);
  }
  // A shell's argument, as in bash -c "...", holds a whole command; eval joins its arguments into one.
  const nestedScripts = program === 'eval' ? [args.join(' ')] : SHELLS.has(program) ? args.filter((arg) => !arg.startsWith('-')) : [];
  if (depth < 3) {
    for (const script of nestedScripts) {
      const nested = checkShell(script, cwd, env, depth + 1, agent_id, moved);
      if (nested) return nested;
    }
  }
  if (program === 'gh') return checkGh(args);
  if (program !== 'git') return null;
  const push = gitSubcommand(args, new Set(['push']));
  if (push === -1) return null;
  let gitCwd = cwd;
  let gitMoved = moved;
  for (let i = 0; i < push; i++) {
    if (args[i] === '-C') gitCwd = resolve(gitCwd, args[i + 1] ?? '');
    else if (args[i].startsWith('-') && !['--no-pager', '-P'].includes(args[i])) gitMoved = true;
  }
  return checkPush(args.slice(push + 1), gitCwd, env, agent_id, cwd, gitMoved);
}

// moved is set for the whole script when any of its commands changes the git context, wherever it sits,
// so a subagent push is judged conservatively without modelling the order the shell runs commands in.
function checkShell(command: string, cwd: string, env: GuardEnv, depth: number, agent_id: string | null, moved: boolean): string | null {
  const commands = splitCommands(command);
  const scriptMoved = moved || commands.some(movesGitContext);
  if (depth < 3) {
    for (const body of substitutions(command)) {
      const nested = checkShell(body, cwd, env, depth + 1, agent_id, scriptMoved);
      if (nested) return nested;
    }
  }
  for (const words of commands) {
    const reason = checkWords(words, cwd, env, depth, agent_id, scriptMoved);
    if (reason) return reason;
  }
  return null;
}

function checkBash(input: HookInput, env: GuardEnv): string | null {
  const command = input.tool_input.command;
  if (typeof command !== 'string') return null;
  if (input.agent_id && /github\.ts/.test(command) && /(^|[\s'"])pr-merge($|[\s'"])/.test(command)) {
    return 'github.ts pr-merge is reserved for the conductor session; a subagent reports back and lets the conductor merge.';
  }
  return checkShell(command, input.cwd, env, 0, input.agent_id ?? null, false);
}

// Returns the denial message for a tool call, or null to let it through.
export function decide(input: HookInput, env: GuardEnv): string | null {
  const reason = EDIT_TOOLS.has(input.tool_name) ? checkEdit(input, env) : input.tool_name === 'Bash' ? checkBash(input, env) : null;
  return reason ? `sdlc guard denied this call: ${reason} ${TO_HUMAN}` : null;
}

function readDefaultBranch(projectDir: string | undefined): string {
  try {
    return JSON.parse(readFileSync(resolve(projectDir ?? '.', '.sdlc/config.json'), 'utf8')).defaultBranch || 'main';
  } catch {
    return 'main';
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const input = JSON.parse(readFileSync(0, 'utf8')) as HookInput;
  const projectDir = process.env.CLAUDE_PROJECT_DIR;
  const env: GuardEnv = {
    projectDir,
    defaultBranch: readDefaultBranch(projectDir ?? input.cwd),
    git: (args, cwd) => {
      try {
        return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      } catch {
        return null;
      }
    },
  };
  const reason = decide(input, env);
  if (reason) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  }
}
