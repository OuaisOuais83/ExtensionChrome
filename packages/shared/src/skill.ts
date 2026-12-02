// The one shared rule of what a skill may be (plan 09-01; decisions E2-E6, S2, S3 of phase 9).
// A skill of tranche A is a single SKILL.md: an UTF-8 text with a small YAML header and a body.
// validateSkill refuses everything outside the standard Agent Skills subset the product accepts and
// names the first rule that fails; canonicalSkillMarkdown is the canonical form (version 3) every
// hash, seal and archive of a skill is computed from. Pure functions, no dependency: the header is
// read by a strict line-based parser (09-RESEARCH.md section 3), not by a YAML library, because
// refusing every feature outside the subset (anchors, tags, comments, flow collections, multi-line
// quotes) is itself the security rule (E3). Erasable TypeScript only (no enum, namespace or
// parameter property): Node type-stripping runs the shared package directly.
//
// A refusal is { rule, line?, field? }: a closed rule code, the number of the offending line, and
// the name of a power field taken from the fixed POWER_FIELDS list. It never carries a character of
// the submitted text beyond that fixed name (T-09-05), so it can be shown to Claude, a page or a
// log line without echoing attacker-written text. Every per-line pattern below is anchored and
// linear; the whole input is bounded to 100 000 bytes before any line is read (T-09-06).
import {
  codePointLength,
  hasControlCharacter,
  normaliseNewlines,
} from "./brief.ts";

// Bounds of a skill (E4). fileBytes counts the UTF-8 bytes of the canonical text, so the 100 Ko of
// Anthropic is applied as 100 000 bytes (stricter than 100 KiB). Name, description, license,
// compatibility and metadata values count Unicode code points like every other bound of the
// product. headerMaxLines: the closing --- line must be at line 200 at the latest.
export const SKILL_LIMITS = {
  fileBytes: 100_000,
  headerMaxLines: 200,
  name: { min: 1, max: 64 },
  description: { min: 1, max: 1024 },
  license: { max: 200 },
  compatibility: { max: 500 },
  metadata: { maxEntries: 20, keyMax: 64, valueMax: 500 },
} as const;

// The only keys the header may carry (E3).
export const STANDARD_FIELDS = [
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
] as const;

// Fields that give a skill powers on a local Claude Code install (E3, T-09-01). Refused by name,
// before the value is read, so `allowed-tools: [Bash]` is a power field and not a syntax error.
export const POWER_FIELDS = [
  "allowed-tools",
  "disallowed-tools",
  "hooks",
  "shell",
  "context",
  "agent",
  "model",
  "effort",
  "disable-model-invocation",
  "user-invocable",
  "paths",
  "arguments",
  "background",
] as const;

// E5: a name that starts with one of these, or is exactly one of the built-in names, is refused.
export const RESERVED_SKILL_PREFIXES = [
  "anthropic",
  "claude",
  "hopbrief",
] as const;
export const RESERVED_SKILL_NAMES = [
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "skill-creator",
] as const;

// The rule codes of the validator, in the order the checks run (UI-SPEC « Rule sentences »).
// pas_skill_md (a file that is not SKILL.md) is a rule of the web deposit only: it lives in the
// server, not here.
export const SKILL_RULES = [
  "encodage",
  "controle",
  "vide",
  "trop_gros",
  "entete_absent",
  "entete_non_supporte",
  "champ_double",
  "champ_de_pouvoir",
  "champ_non_standard",
  "nom_invalide",
  "nom_reserve",
  "description_invalide",
  "licence_invalide",
  "compatibilite_invalide",
  "metadata_invalide",
  "commande_au_chargement",
  "substitution",
  "mention",
] as const;

export type SkillRule = (typeof SKILL_RULES)[number];
export type PowerField = (typeof POWER_FIELDS)[number];

// Stored with every skill message (message.canon_v). A change of the layout of the canonical form
// needs a new value. Briefs are 1 and replies 2 (both untouched).
export const SKILL_CANON_VERSION = 3;

export interface SkillRefusal {
  rule: SkillRule;
  // 1-based line of the canonical text, when a single line is at fault.
  line?: number;
  // Only for champ_de_pouvoir: one of POWER_FIELDS, never a submitted string.
  field?: PowerField;
}

export interface ParsedSkill {
  name: string;
  // Block scalars folded into the value the page and the length rule use.
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  // The canonical text (canonicalSkillMarkdown of the input): what is hashed, sealed and zipped.
  text: string;
  // Line number of the closing --- of the header.
  headerEndLine: number;
}

export type SkillValidation =
  | { ok: true; skill: ParsedSkill }
  | { ok: false; refusal: SkillRefusal };

// The canonical form (S2): CRLF and CR become LF, one leading U+FEFF is removed, and one final LF
// is added when it is missing. Nothing else changes: trailing blank lines and every other
// character are the author's. validateSkill refuses a text that still starts with U+FEFF after
// this (two leading marks), so every text it accepts is a fixed point of this function.
export function canonicalSkillMarkdown(text: string): string {
  let out = normaliseNewlines(text);
  if (out.charCodeAt(0) === 0xfeff) {
    out = out.slice(1);
  }
  return out.endsWith("\n") ? out : `${out}\n`;
}

const encoder = new TextEncoder();

function refuse(
  rule: SkillRule,
  line?: number,
  field?: PowerField,
): { ok: false; refusal: SkillRefusal } {
  const refusal: SkillRefusal = { rule };
  if (line !== undefined) {
    refusal.line = line;
  }
  if (field !== undefined) {
    refusal.field = field;
  }
  return { ok: false, refusal };
}

function isPowerField(key: string): key is PowerField {
  return (POWER_FIELDS as readonly string[]).includes(key);
}

function isStandardField(key: string): boolean {
  return (STANDARD_FIELDS as readonly string[]).includes(key);
}

type Scalar = { ok: true; value: string } | { ok: false };

// A plain scalar may not start with one of these (flow collections, anchors, aliases, tags, block
// indicators, directives, reserved indicators, comments, separators). Quotes are handled apart.
const PLAIN_FORBIDDEN_FIRST = "[]{}&*!|>%@`#,";

function trimEndBlank(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) {
    end -= 1;
  }
  return text.slice(0, end);
}

function onlyBlank(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== " " && text[index] !== "\t") {
      return false;
    }
  }
  return true;
}

// '...' with '' for a quote; nothing but blanks may follow the closing quote.
function parseSingleQuoted(raw: string): Scalar {
  let value = "";
  let index = 1;
  while (index < raw.length) {
    const character = raw[index] as string;
    if (character === "'") {
      if (raw[index + 1] === "'") {
        value += "'";
        index += 2;
        continue;
      }
      return onlyBlank(raw.slice(index + 1))
        ? { ok: true, value }
        : { ok: false };
    }
    value += character;
    index += 1;
  }
  return { ok: false };
}

// "..." with only \" and \\ as escapes; nothing but blanks may follow the closing quote.
function parseDoubleQuoted(raw: string): Scalar {
  let value = "";
  let index = 1;
  while (index < raw.length) {
    const character = raw[index] as string;
    if (character === '"') {
      return onlyBlank(raw.slice(index + 1))
        ? { ok: true, value }
        : { ok: false };
    }
    if (character === "\\") {
      const next = raw[index + 1];
      if (next !== '"' && next !== "\\") {
        return { ok: false };
      }
      value += next;
      index += 2;
      continue;
    }
    value += character;
    index += 1;
  }
  return { ok: false };
}

// raw: the text after « key: » (or « key: » of a metadata pair), left-trimmed and not empty.
function parseScalar(raw: string): Scalar {
  const first = raw[0] as string;
  if (first === "'") {
    return parseSingleQuoted(raw);
  }
  if (first === '"') {
    return parseDoubleQuoted(raw);
  }
  if (PLAIN_FORBIDDEN_FIRST.includes(first)) {
    return { ok: false };
  }
  const value = trimEndBlank(raw);
  // « - x », « ? x » and « : x » open a sequence, a complex key or a mapping.
  if (
    (first === "-" || first === "?" || first === ":") &&
    (value.length === 1 || value[1] === " " || value[1] === "\t")
  ) {
    return { ok: false };
  }
  // A colon followed by a blank would nest a mapping; a space before # starts a comment.
  if (/:[ \t]/.test(value) || value.endsWith(":") || /[ \t]#/.test(value)) {
    return { ok: false };
  }
  return { ok: true, value };
}

// Folding of a block scalar. Leading and trailing blank lines are dropped. Folded (>): lines are
// joined with one space and a blank line is a newline; literal (|): newlines are kept. Clip keeps
// one final newline, strip (-) none.
function foldBlock(lines: string[], style: "|" | ">", strip: boolean): string {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start] === "") {
    start += 1;
  }
  while (end > start && lines[end - 1] === "") {
    end -= 1;
  }
  const body = lines.slice(start, end);
  if (body.length === 0) {
    return "";
  }
  let out = "";
  if (style === "|") {
    out = body.join("\n");
  } else {
    let pending = 0;
    for (const line of body) {
      if (line === "") {
        pending += 1;
        continue;
      }
      if (out === "") {
        out = line;
      } else {
        out += (pending === 0 ? " " : "\n".repeat(pending)) + line;
      }
      pending = 0;
    }
  }
  return strip ? out : `${out}\n`;
}

const BLOCK_HEADERS: ReadonlySet<string> = new Set(["|", ">", "|-", ">-"]);
const METADATA_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
// A metadata pair that starts like a YAML feature other than a plain key.
const MAP_INDICATOR_FIRST = "&*!|>'\"%@`#,[]{}?";

interface BlockState {
  key: "description" | "license" | "compatibility";
  style: "|" | ">";
  strip: boolean;
  indent: number | null;
  lines: string[];
  line: number;
}

function validName(value: string): boolean {
  const { min, max } = SKILL_LIMITS.name;
  if (value.length < min || value.length > max) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] as string;
    const code = value.charCodeAt(index);
    const alnum =
      (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39);
    if (character === "-") {
      if (
        index === 0 ||
        index === value.length - 1 ||
        value[index - 1] === "-"
      ) {
        return false;
      }
    } else if (!alnum) {
      return false;
    }
  }
  return true;
}

function isReservedName(value: string): boolean {
  return (
    (RESERVED_SKILL_NAMES as readonly string[]).includes(value) ||
    RESERVED_SKILL_PREFIXES.some((prefix) => value.startsWith(prefix))
  );
}

// A command Claude Code runs when the skill loads (security review, finding HIGH of 2026-12-02). Its
// CLI extracts a block with /```!\s*\n?([\s\S]*?)\n?```/g and an inline command with
// /(?<!\w|\$|`)!`([^`]+)`/g, with no line anchor: a fence in a list item, a quote, the middle of a
// sentence or a single line runs as well as one at the start of a line. A match of either pattern
// holds « ```! » or « !` » on one line (the canonical text has LF only and neither form spans a
// line), so refusing every line that holds one is a superset of what the two patterns extract. The
// rule is wider still: a run of three backticks or tildes followed, after any spaces (Unicode ones
// included) or format characters, by a bang, anywhere on the line; and the same tests on the NFKC
// form of the line, so a full-width bang or backtick (U+FF01, U+FF40) is refused too. Linear: each
// character is read a bounded number of times (the blank run after a fence is skipped once, from the
// end of the fence run), on the line and on its NFKC form.
const BLANK_RUN = /[\s\p{Cf}]*/uy;

function fenceThenBang(line: string): boolean {
  let index = 0;
  while (index < line.length) {
    const fence = line[index];
    if (fence !== "`" && fence !== "~") {
      index += 1;
      continue;
    }
    let run = 0;
    while (line[index] === fence) {
      run += 1;
      index += 1;
    }
    if (run < 3) {
      continue;
    }
    BLANK_RUN.lastIndex = index;
    BLANK_RUN.exec(line);
    const after = BLANK_RUN.lastIndex;
    if (line[after] === "!") {
      return true;
    }
    // The blank run holds no fence character: the scan resumes after it.
    index = Math.max(index, after);
  }
  return false;
}

function holdsLoadCommand(line: string): boolean {
  return line.includes("```!") || line.includes("!`") || fenceThenBang(line);
}

// Claude Code (CLI 2.1.42, getPromptForCommand) substitutes the arguments before it extracts the
// two forms: « $ARGUMENTS[n] » and « $n » become the n-th argument, « $ARGUMENTS » the whole
// argument string, all of them empty with no argument, then « ${CLAUDE_SESSION_ID} » the session
// id. A token between a fence and its bang (« ```$9!id``` ») vanishes and the command runs. Strict
// rule (defence in depth): a line that holds a substitution token (« $ARGUMENTS », « $ » and a
// digit, or « ${ », closed or not) together with a backtick, a tilde or a bang anywhere is refused;
// a line with a token and none of the three is still allowed, the arguments having no syntax of
// their own in the skill. HAS_TOKEN reads « ${ » alone, wider than « ${…} » and linear.
const HAS_TOKEN = /\$ARGUMENTS|\$\d|\$\{/;
const COMMAND_CHARACTER = /[`~!]/;
// The tokens Claude Code replaces, in the order of its alternation ($ARGUMENTS[n] before
// $ARGUMENTS); « ${…} » stops at a « $ » so that a line of unclosed « ${ » stays linear.
const SUBSTITUTION_TOKEN = /\$ARGUMENTS(?:\[\d+\])?|\$\d+|\$\{[^$}]*\}/g;

function tokenBesideCommand(line: string): boolean {
  return HAS_TOKEN.test(line) && COMMAND_CHARACTER.test(line);
}

// One line, one form: the load command itself, a token beside a command character, or a load
// command once every token is removed (what Claude Code sees with no argument). Removing tokens
// once is enough: a line whose stripped form holds a backtick or a bang held it already, so
// tokenBesideCommand refused it; the stripped test is a second, independent net.
function holdsAnyForm(line: string): boolean {
  if (holdsLoadCommand(line) || tokenBesideCommand(line)) {
    return true;
  }
  const stripped = line.replace(SUBSTITUTION_TOKEN, "");
  if (stripped === line) {
    return false;
  }
  if (holdsLoadCommand(stripped)) {
    return true;
  }
  const foldedStripped = stripped.normalize("NFKC");
  return foldedStripped !== stripped && holdsLoadCommand(foldedStripped);
}

// True when one line of a skill holds a command run at load time, in any of the forms above, on the
// line and on its NFKC form (« ＄９ », « ！ », « ｀ »). Shared with scanSkill, which flags such a
// line on the preview (defence in depth: validateSkill refuses the text first).
export function hasLoadTimeCommand(line: string): boolean {
  if (holdsAnyForm(line)) {
    return true;
  }
  const folded = line.normalize("NFKC");
  return folded !== line && holdsAnyForm(folded);
}

// Pass 3 (orchestrator decision of 2026-12-02, security first): a skill shared through the service
// may not use Claude Code's argument or variable substitution at all. The caller can make a token
// become anything, « ```! » included, so a token alone on a line ahead of a command and a closing
// fence builds an executable block no check of the token's own line can see. Any « $ARGUMENTS »
// (with or without [n]), « $ » followed by a digit, or « ${ » (closed or not, every ${…} variable of
// Claude Code) on a line refuses the skill, on the line and on its NFKC form (« ＄ARGUMENTS »,
// « $１ », « ＄｛ »). Case-sensitive like Claude Code's own replacement. Linear: one regex without
// repetition, on the line and once on its NFKC form. Shared with scanSkill (flag execution).
export function hasSubstitutionToken(line: string): boolean {
  if (HAS_TOKEN.test(line)) {
    return true;
  }
  const folded = line.normalize("NFKC");
  return folded !== line && HAS_TOKEN.test(folded);
}

// Pass 4 (orchestrator decision of 2026-12-02, HIGH of the independent review): Claude Code (CLI
// 2.1.42) passes the text of an invoked skill to the attachment step of a typed prompt (iQ4, then
// MG1 and oQY). There, « @path » and « @"path with spaces" » are read by the Read tool with no
// permission prompt, ~ and absolute paths included (only deny rules are checked); a directory runs
// « ls » through Bash; « @server:uri » reads an MCP resource; « @agent-… » attaches an agent
// mention. So a shared skill may hold no « @ » at the start of a line or after a white space
// (JavaScript \s, the class of Claude Code's own patterns) followed by a character that is not white
// space, on the line and on its NFKC form (« ＠ », « ﹫ »). An e-mail address (no white space before
// its @) stays accepted. Wider than Claude Code's patterns, which also need a word boundary after
// the path: every text this accepts yields no extraction. Linear: one regex without repetition.
// Shared with scanSkill (flag execution). Pass 5: « ---@ » counts too, anywhere, since Claude Code
// closes the header at the first « --- » and what follows it starts the text it reads.
const MENTION = /(?:^|\s|---)@\S/u;

export function hasMention(line: string): boolean {
  if (MENTION.test(line)) {
    return true;
  }
  const folded = line.normalize("NFKC");
  return folded !== line && MENTION.test(folded);
}

// Pass 5 (orchestrator decision of 2026-12-02, bypass found by the independent review): Claude Code
// (CLI 2.1.42, bj) splits the header with /^---\s*\n([\s\S]*?)---\s*\n?/: the header closes at the
// first « --- » anywhere after the opening line, even in the middle of a line, and every white space
// after it (newlines and the indentation of the next line included) is dropped. It then prefixes the
// rest with « Base directory for this skill: <dir> » and a blank line and hands it to the attachment
// step (MG1, oQY). This is a linear equivalent of that regex: the opening ends after the last LF of
// the white-space run that follows the first « --- » (the greedy \s* backtracks to it), the header
// ends at the first « --- » from there (the lazy group), and the content starts after the white
// space that follows. Trying an earlier LF of the run cannot help: the text between them is white
// space and holds no « - ». \s is the class of JavaScript, as in Claude Code.
const JS_WHITE_SPACE = /\s/;

function isJsWhiteSpace(character: string | undefined): boolean {
  return character !== undefined && JS_WHITE_SPACE.test(character);
}

// Offset of the content Claude Code keeps after its header cut, or null when bj does not match (the
// whole text is then the content).
function claudeCodeContentStart(text: string): number | null {
  if (!text.startsWith("---")) {
    return null;
  }
  let index = 3;
  let opening = -1;
  while (isJsWhiteSpace(text[index])) {
    if (text[index] === "\n") {
      opening = index + 1;
    }
    index += 1;
  }
  if (opening === -1) {
    return null;
  }
  const close = text.indexOf("---", opening);
  if (close === -1) {
    return null;
  }
  let end = close + 3;
  while (isJsWhiteSpace(text[end])) {
    end += 1;
  }
  return end;
}

export interface ClaudeCodeView {
  // The text Claude Code's attachment step reads for an invoked skill (no argument).
  text: string;
  // 1-based line of the input on which the content after the cut starts.
  contentLine: number;
}

// The base directory is any directory: the prefix ends with a blank line, so the content always
// starts on a line of its own and no check of the content depends on it.
export function claudeCodeView(
  text: string,
  baseDirectory: string,
): ClaudeCodeView {
  const start = claudeCodeContentStart(text) ?? 0;
  let contentLine = 1;
  for (let index = text.indexOf("\n"); index !== -1 && index < start; ) {
    contentLine += 1;
    index = text.indexOf("\n", index + 1);
  }
  return {
    text: `Base directory for this skill: ${baseDirectory}\n\n${text.slice(start)}`,
    contentLine,
  };
}

// The directory validateSkill puts in the view: Claude Code's own is <skills>/<name>, and a valid
// name holds only a-z, 0-9 and hyphens, so its prefix line triggers none of the checks.
const VIEW_DIRECTORY = "/skills/skill";

// The load-time command, substitution and mention checks on every line of Claude Code's view of a
// canonical text, in that order (each rule over the whole view before the next). A line of the view
// is reported with the line of the canonical text it starts on (the two prefix lines with the first
// content line). With the header rule (no « --- » on a header line) the view is the body with its
// leading white space dropped, so this finds nothing the canonical checks do not: it is a net that
// makes a future cut or offset trick fail closed.
export function claudeCodeViewRefusal(canonical: string): SkillRefusal | null {
  const view = claudeCodeView(canonical, VIEW_DIRECTORY);
  const lines = view.text.split("\n");
  const lineOf = (index: number): number =>
    view.contentLine + Math.max(0, index - 2);
  const checks: [SkillRule, (line: string) => boolean][] = [
    ["commande_au_chargement", hasLoadTimeCommand],
    ["substitution", hasSubstitutionToken],
    ["mention", hasMention],
  ];
  for (const [rule, check] of checks) {
    for (let index = 0; index < lines.length; index += 1) {
      if (check(lines[index] as string)) {
        return { rule, line: lineOf(index) };
      }
    }
  }
  return null;
}

// Lines of a text (1-based, as numbered by the LF split) on which Claude Code's view holds a
// load-time command, a substitution token or a mention. Shared with scanSkill (flag execution).
export function claudeCodeViewFlaggedLines(text: string): Set<number> {
  const view = claudeCodeView(text, VIEW_DIRECTORY);
  const lines = view.text.split("\n");
  const flagged = new Set<number>();
  for (let index = 2; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (
      hasLoadTimeCommand(line) ||
      hasSubstitutionToken(line) ||
      hasMention(line)
    ) {
      flagged.add(view.contentLine + index - 2);
    }
  }
  return flagged;
}

// Pass 5: a header line may not hold « --- » (raw or NFKC), so that Claude Code's cut is HopBrief's.
const HEADER_CUT = "---";

function holdsHeaderCut(line: string): boolean {
  return (
    line.includes(HEADER_CUT) || line.normalize("NFKC").includes(HEADER_CUT)
  );
}

// The first failing rule wins, in this order: encodage, trop_gros, controle, vide, entete_absent,
// then each header line in file order (champ_de_pouvoir, champ_non_standard, champ_double,
// entete_non_supporte), then nom_invalide, nom_reserve, description_invalide, licence_invalide,
// compatibilite_invalide, metadata_invalide, then commande_au_chargement over the whole file, then
// substitution over the whole file (a line with a token and a backtick, a tilde or a bang is a
// load-time command first: the pass-2 rule, now redundant, stays), then mention over the whole
// file, and last the same three rules over Claude Code's view of the text (claudeCodeViewRefusal).
// A header line that holds « --- » (raw or NFKC) is entete_non_supporte, on that line.
export function validateSkill(input: string): SkillValidation {
  const text = canonicalSkillMarkdown(input);

  // 1. Well-formed Unicode. A mark still leading after the canonical form is a second one: refused
  // here so that every accepted text is a fixed point of the canonical form.
  if (!text.isWellFormed() || text.charCodeAt(0) === 0xfeff) {
    return refuse("encodage");
  }
  // 2. Size, checked before any line is read. A UTF-16 unit is at least one byte, so more units
  // than the cap is too big without encoding the text.
  if (
    text.length > SKILL_LIMITS.fileBytes ||
    encoder.encode(text).length > SKILL_LIMITS.fileBytes
  ) {
    return refuse("trop_gros");
  }
  // 3. Control characters (C0 except TAB and LF, DEL, C1).
  if (hasControlCharacter(text)) {
    return refuse("controle");
  }
  // 4. Empty.
  if (text.trim().length === 0) {
    return refuse("vide");
  }

  // 5. The header: line 1 is exactly ---, and a line exactly --- closes it by line 200.
  const lines = text.split("\n");
  if (lines[0] !== "---") {
    return refuse("entete_absent");
  }
  let close = -1;
  const limit = Math.min(lines.length, SKILL_LIMITS.headerMaxLines);
  for (let index = 1; index < limit; index += 1) {
    if (lines[index] === "---") {
      close = index;
      break;
    }
  }
  if (close === -1) {
    return refuse("entete_absent");
  }

  // 6. Each header line, in order.
  const scalars = new Map<string, { value: string; line: number }>();
  const seen = new Set<string>();
  const metadata = new Map<string, string>();
  let metadataProblem: number | null = null;
  let inMap = false;
  let mapIndent: number | null = null;
  let block: BlockState | null = null;

  const finishBlock = (): void => {
    if (block !== null) {
      scalars.set(block.key, {
        value: foldBlock(block.lines, block.style, block.strip),
        line: block.line,
      });
      block = null;
    }
  };
  const flagMetadata = (line: number): void => {
    if (metadataProblem === null) {
      metadataProblem = line;
    }
  };

  for (let index = 1; index < close; index += 1) {
    const line = lines[index] as string;
    const number = index + 1;
    // A tab used as indentation, or a comment line, anywhere in the header (block content too).
    // Pass 5: « --- » anywhere on the line, raw or NFKC (Claude Code would close the header there).
    if (/^ *\t/.test(line) || /^ *#/.test(line) || holdsHeaderCut(line)) {
      return refuse("entete_non_supporte", number);
    }
    if (/^ *$/.test(line)) {
      block?.lines.push("");
      continue;
    }
    let indent = 0;
    while (line[indent] === " ") {
      indent += 1;
    }

    if (indent > 0) {
      if (block !== null) {
        if (block.indent === null) {
          block.indent = indent;
        } else if (indent !== block.indent) {
          return refuse("entete_non_supporte", number);
        }
        block.lines.push(line.slice(block.indent));
        continue;
      }
      if (!inMap) {
        return refuse("entete_non_supporte", number);
      }
      // A metadata pair: « key: scalar » with one indentation for the whole map.
      if (mapIndent === null) {
        mapIndent = indent;
      } else if (indent !== mapIndent) {
        return refuse("entete_non_supporte", number);
      }
      const content = line.slice(indent);
      if (
        MAP_INDICATOR_FIRST.includes(content[0] as string) ||
        content === "-" ||
        content.startsWith("- ")
      ) {
        return refuse("entete_non_supporte", number);
      }
      const colon = content.indexOf(":");
      if (colon < 1) {
        return refuse("entete_non_supporte", number);
      }
      const pairKey = content.slice(0, colon);
      const after = content.slice(colon + 1);
      if (after !== "" && after[0] !== " ") {
        return refuse("entete_non_supporte", number);
      }
      const rawValue = after.replace(/^ +/, "");
      let pairValue = "";
      if (rawValue !== "") {
        const parsed = parseScalar(rawValue);
        if (!parsed.ok) {
          return refuse("entete_non_supporte", number);
        }
        pairValue = parsed.value;
      }
      if (metadata.has(pairKey)) {
        return refuse("champ_double", number);
      }
      metadata.set(pairKey, pairValue);
      if (
        !METADATA_KEY.test(pairKey) ||
        metadata.size > SKILL_LIMITS.metadata.maxEntries ||
        codePointLength(pairValue) > SKILL_LIMITS.metadata.valueMax
      ) {
        flagMetadata(number);
      }
      continue;
    }

    // Column 0: a new key ends any block or map.
    finishBlock();
    inMap = false;
    mapIndent = null;
    const match = /^([A-Za-z0-9_-]+)( *):/.exec(line);
    if (match === null) {
      return refuse("entete_non_supporte", number);
    }
    const key = match[1] as string;
    // Classified on the key alone, before anything of the value is read.
    if (isPowerField(key)) {
      return refuse("champ_de_pouvoir", number, key);
    }
    if (!isStandardField(key)) {
      return refuse("champ_non_standard", number);
    }
    if (seen.has(key)) {
      return refuse("champ_double", number);
    }
    seen.add(key);
    const rest = line.slice(match[0].length);
    if (match[2] !== "" || (rest !== "" && rest[0] !== " ")) {
      return refuse("entete_non_supporte", number);
    }
    const raw = rest.replace(/^ +/, "");

    if (raw === "") {
      if (key === "metadata") {
        inMap = true;
      } else {
        scalars.set(key, { value: "", line: number });
      }
      continue;
    }
    if (raw[0] === "|" || raw[0] === ">") {
      const header = raw.trimEnd();
      if (!BLOCK_HEADERS.has(header) || key === "name" || key === "metadata") {
        return refuse("entete_non_supporte", number);
      }
      block = {
        key: key as BlockState["key"],
        style: header[0] as "|" | ">",
        strip: header.endsWith("-"),
        indent: null,
        lines: [],
        line: number,
      };
      continue;
    }
    const parsed = parseScalar(raw);
    if (!parsed.ok) {
      return refuse("entete_non_supporte", number);
    }
    if (key === "metadata") {
      // A scalar where a map is expected: a rule of the value, reported after the syntax rules.
      flagMetadata(number);
    } else {
      scalars.set(key, { value: parsed.value, line: number });
    }
  }
  finishBlock();

  // 7. The values.
  const nameEntry = scalars.get("name");
  if (nameEntry === undefined || !validName(nameEntry.value)) {
    return refuse("nom_invalide", nameEntry?.line);
  }
  if (isReservedName(nameEntry.value)) {
    return refuse("nom_reserve", nameEntry.line);
  }
  const descriptionEntry = scalars.get("description");
  if (
    descriptionEntry === undefined ||
    descriptionEntry.value.trim().length === 0 ||
    codePointLength(descriptionEntry.value) > SKILL_LIMITS.description.max
  ) {
    return refuse("description_invalide", descriptionEntry?.line);
  }
  const licenseEntry = scalars.get("license");
  if (
    licenseEntry !== undefined &&
    codePointLength(licenseEntry.value) > SKILL_LIMITS.license.max
  ) {
    return refuse("licence_invalide", licenseEntry.line);
  }
  const compatibilityEntry = scalars.get("compatibility");
  if (
    compatibilityEntry !== undefined &&
    codePointLength(compatibilityEntry.value) > SKILL_LIMITS.compatibility.max
  ) {
    return refuse("compatibilite_invalide", compatibilityEntry.line);
  }
  if (metadataProblem !== null) {
    return refuse("metadata_invalide", metadataProblem);
  }

  // 8. A command run when the skill loads, anywhere in the file (header and body alike).
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (hasLoadTimeCommand(line)) {
      return refuse("commande_au_chargement", index + 1);
    }
  }
  // 9. A substitution token anywhere in the file (header and body alike).
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (hasSubstitutionToken(line)) {
      return refuse("substitution", index + 1);
    }
  }
  // 10. A mention Claude Code would turn into a tool call (file, directory, resource, agent).
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (hasMention(line)) {
      return refuse("mention", index + 1);
    }
  }
  // 11. The same three checks on the text Claude Code reads: its own header cut (bj) and its base
  // directory line (pass 5, fail closed).
  const viewRefusal = claudeCodeViewRefusal(text);
  if (viewRefusal !== null) {
    return { ok: false, refusal: viewRefusal };
  }

  const skill: ParsedSkill = {
    name: nameEntry.value,
    description: descriptionEntry.value,
    text,
    headerEndLine: close + 1,
  };
  if (licenseEntry !== undefined && licenseEntry.value !== "") {
    skill.license = licenseEntry.value;
  }
  if (compatibilityEntry !== undefined && compatibilityEntry.value !== "") {
    skill.compatibility = compatibilityEntry.value;
  }
  if (metadata.size > 0) {
    // Object.fromEntries defines own properties: a key such as __proto__ stays a plain key.
    skill.metadata = Object.fromEntries(metadata);
  }
  return { ok: true, skill };
}
