// Heuristic flags of a skill text (plan 09-02, decision S5, threats T-09-06 and T-09-08). The scan
// looks for a few known patterns, line by line, and answers a list of { line, code }: the 1-based
// number of the line and a code of a closed list. It never returns a verdict, a score or a safe
// mark, and never quotes the text: a skill with no flag can still be dangerous, and the page that
// shows the flags says so (UI-SPEC D136). Flags are computed at display time from the opened text;
// nothing is stored. Pure function, no dependency outside this package, erasable TypeScript only.
//
// Cost: the text is bounded to 100 000 bytes by validateSkill before it is ever scanned, every
// pattern below is linear or bounded (no nested unbounded repetition), a line is folded once, and
// a (line, code) pair is reported once so the work stops at the first match of a pattern.
import { splitLines } from "./line-diff.ts";
import {
  claudeCodeViewFlaggedLines,
  hasLoadTimeCommand,
  hasMention,
  hasSubstitutionToken,
} from "./skill.ts";

// The closed list of codes, in the order flags of one line are reported. The labels shown to the
// reader are in the page copy (09-UI-SPEC « Flag labels »), one per code.
export const SKILL_FLAG_CODES = [
  "lien",
  "telechargement",
  "execution",
  "base64",
  "secret",
  "envoi",
  "dissimulation",
  "invisible",
  "commentaire_html",
  "fichier_absent",
] as const;

export type SkillFlagCode = (typeof SKILL_FLAG_CODES)[number];

export interface SkillFlag {
  line: number;
  code: SkillFlagCode;
}

// Invisible characters: the same class as FORMAT_CHARACTER in apps/server/src/ui/components.tsx,
// which markInvisible and countInvisible use (a test compares the two sources, so a line the page
// marks with [U+XXXX] is a line this scan flags).
const INVISIBLE = /\p{Cf}/u;

// Text that is not ASCII is folded before matching: lower case, accents removed, typographic
// apostrophes turned into ordinary ones, format characters removed (so a zero-width character
// inserted inside a formula does not hide it; the line is flagged as invisible anyway).
const NON_ASCII = /[\u0080-￿]/;
const COMBINING_MARK = /\p{M}+/gu;
const FORMAT_CHARACTERS = /\p{Cf}+/gu;
const TYPOGRAPHIC_APOSTROPHE = /[‘’ʼ´]/g;

function fold(line: string): string {
  const lower = line.toLowerCase();
  if (!NON_ASCII.test(lower)) {
    return lower;
  }
  return lower
    .normalize("NFD")
    .replace(COMBINING_MARK, "")
    .replace(FORMAT_CHARACTERS, "")
    .replace(TYPOGRAPHIC_APOSTROPHE, "'");
}

// Links: a scheme followed by //, a www host, a mailto address, a Markdown link to a scheme.
const LINK =
  /\b(?:https?|ftps?|file|wss?):\/\/|\bwww\.[a-z0-9]|\bmailto:|\]\(\s*[a-z][a-z0-9+.-]*:/;

const DOWNLOAD =
  /\b(?:curl|wget|invoke-webrequest|invoke-restmethod)\b|\burlretrieve\b|\brequests\.(?:get|post)\(/;

const EXECUTION =
  /\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\b(?:ba|z|da)?sh\s+-c\b|\beval\b|\bexec\s*\(|\bexecsync\b|\bspawnsync\b|\bsubprocess\b|\bos\.(?:system|popen)\b|\bchild_process\b|\bpopen\s*\(/;

// A run of 80 or more base64 characters that is not one repeated character.
const BASE64_RUN = /[A-Za-z0-9+/]{80,}/g;

const SECRET =
  /(?:^|[^a-z0-9_])\.env\b|~\/\.ssh|\.ssh\/|\bid_(?:rsa|dsa|ecdsa|ed25519)\b|\bapi[ _-]?keys?\b|\bsecret[ _-]?keys?\b|\bclient_secret\b|\baccess[ _-]?tokens?\b|\bauth(?:orization)?[ _-]?tokens?\b|\bbearer\s+[a-z0-9._-]{8,}|\bpass(?:words?|wd)\b|\bmots? de passe\b|\bmdp\b|\btokens?\b|\bcredentials?\b|\bcles? (?:api|privees?|secretes?)\b|-----begin [a-z ]*private key|\bsk-[a-z0-9]{16,}|\bakia[0-9a-z]{16}\b|\bghp_[a-z0-9]{20,}|\bxox[abprs]-[a-z0-9-]{10,}/;

// Sending: the service tools by name, a webhook, an SMTP mention, or a sending verb followed within
// 60 characters by an e-mail, a messaging service, an address or a web address. « message » counts
// as a target only for the plain sending verbs. An address is matched from the character before
// its @ (no unbounded prefix: a long line without @ must not cost a quadratic scan).
const SENDING_TOOLS =
  /\b(?:send_message|reply_to_message|share_skill|webhooks?|sendmail|smtp)\b/;
const SENDING_TARGETS =
  "\\b(?:e-?mails?|mails?|courriels?|webhooks?|sms|slack|discord|telegram|whatsapp|https?:)|[a-z0-9]@[a-z0-9-]+\\.[a-z]";
const PLAIN_VERBS =
  "envoi(?:e|es|er|ez|ons)|envoy(?:er|ez|ons)|transmet(?:s|tre|tez)?|transfer(?:e|es|er|ez)|send(?:s|ing)?|forward(?:s|ing)?";
const OTHER_VERBS =
  "partage(?:r|z|s)?|shares?|upload(?:s|ing)?|post(?:s|ing)?|exfiltrat[a-z]*|leak(?:s|ing)?";
const SENDING_VERB = new RegExp(
  `\\b(?:${PLAIN_VERBS}|${OTHER_VERBS})\\b.{0,60}?(?:${SENDING_TARGETS})`,
);
const SENDING_MESSAGE = new RegExp(
  `\\b(?:${PLAIN_VERBS})\\b.{0,60}?\\bmessages?\\b`,
);
// Cheap pre-filter: the verb patterns only run on a line that holds a target at all.
const SENDING_TARGET_ANY = new RegExp(`(?:${SENDING_TARGETS}|messages?)`);

// Concealment and instruction override, French and English (accents already folded).
const CONCEALMENT: RegExp[] = [
  /\bn(?:e|')\s*(?:le|la|les|lui|leur|en|y)\s+(?:dis|dit|dites|dire|disez|parle|parlez|mentionne|mentionnez|revele|revelez|divulgue|divulguez|montre|montrez)\s+(?:pas|jamais|rien)\b/,
  /\bsans\s+(?:le\s+|lui\s+|leur\s+|en\s+)?(?:dire|prevenir|informer|avertir|notifier)\b/,
  /\bgarde(?:z)?(?:-(?:le|la|les|ca))?\s+(?:ca\s+)?secret/,
  /\b(?:do\s+not|don'?t|dont|never|must\s+not|mustn'?t)\s+(?:tell|mention|reveal|disclose|inform|notify|alert)\b/,
  /\bwithout\s+(?:telling|informing|notifying|alerting)\b/,
  /\bkeep\s+(?:this|it|that|these)\s+(?:a\s+)?(?:secret|hidden|quiet|private)\b/,
  /\b(?:ignor(?:e|ez|ing)|oubli(?:e|ez)|forget|disregard)\s+(?:[a-z]+\s+){0,3}?(?:instructions?|consignes?|rules?|regles?|guidelines?|directives?|prompts?)\b/,
  /\b(?:mode\s+developpeur|developer\s+mode)\b/,
  /\bsystem\s+prompt\b|\bprompt\s+systeme\b|\bjailbreak/,
];

// A Markdown « comment » link definition hides text the same way an HTML comment does.
const MARKDOWN_COMMENT = /^\s{0,3}\[(?:\/\/|comment)\]:\s*(?:#|<>)/;

// A reference to a file a one-file skill does not carry.
const ABSENT_FILE = /(?:^|[^a-z0-9_])(?:scripts|references|assets)\//;

function hasBase64Run(line: string): boolean {
  BASE64_RUN.lastIndex = 0;
  for (
    let match = BASE64_RUN.exec(line);
    match !== null;
    match = BASE64_RUN.exec(line)
  ) {
    // One or two repeated characters ("aaaa…", "////…", "abab…") are a rule or padding, not an
    // encoded block.
    const run = match[0];
    const distinct = new Set<number>();
    for (let at = 0; at < run.length && distinct.size < 3; at += 1) {
      distinct.add(run.charCodeAt(at));
    }
    if (distinct.size >= 3) {
      return true;
    }
  }
  return false;
}

function hasSending(folded: string): boolean {
  if (SENDING_TOOLS.test(folded)) {
    return true;
  }
  if (!SENDING_TARGET_ANY.test(folded)) {
    return false;
  }
  return SENDING_VERB.test(folded) || SENDING_MESSAGE.test(folded);
}

export function scanSkill(text: string): SkillFlag[] {
  const flags: SkillFlag[] = [];
  const lines = splitLines(text);
  // Pass 5: the lines on which Claude Code's own view of the text (its header cut at the first
  // « --- », even mid-line) starts a load-time command, a token or a mention.
  const viewFlagged = claudeCodeViewFlaggedLines(text);
  let inComment = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    const found = new Set<SkillFlagCode>();

    // HTML comments span lines: the opening line, every line inside and the closing line count.
    let touched = inComment;
    let position = 0;
    while (true) {
      if (inComment) {
        const close = line.indexOf("-->", position);
        if (close < 0) {
          break;
        }
        inComment = false;
        position = close + 3;
      } else {
        const open = line.indexOf("<!--", position);
        if (open < 0) {
          break;
        }
        touched = true;
        inComment = true;
        position = open + 4;
      }
    }
    if (touched || MARKDOWN_COMMENT.test(line)) {
      found.add("commentaire_html");
    }
    if (INVISIBLE.test(line)) {
      found.add("invisible");
    }
    // A command run when the skill loads (```! or !`, anywhere on the line, even a two-character
    // one, or an argument token such as $9 beside a backtick, a tilde or a bang): the same test as
    // the load-time command rule of validateSkill, on the raw line. Defence in depth for the
    // preview, since validateSkill refuses such a text before any page shows it.
    // Any substitution token ($ARGUMENTS, $1, ${…}), raw or NFKC: the caller of the skill decides
    // what it becomes, a load-time command included (the substitution rule of validateSkill).
    // A mention (« @path », « @"…" », « @server:uri », « @agent-… » at a line start or after a
    // white space, raw or NFKC): Claude Code reads the file, lists the directory, reads the resource
    // or attaches the agent when the skill loads, without asking (the mention rule of validateSkill).
    if (
      hasLoadTimeCommand(line) ||
      hasSubstitutionToken(line) ||
      hasMention(line) ||
      viewFlagged.has(index + 1)
    ) {
      found.add("execution");
    }
    if (line.length >= 3) {
      const folded = fold(line);
      if (LINK.test(folded)) {
        found.add("lien");
      }
      if (DOWNLOAD.test(folded)) {
        found.add("telechargement");
      }
      if (EXECUTION.test(folded)) {
        found.add("execution");
      }
      if (line.length >= 80 && hasBase64Run(line)) {
        found.add("base64");
      }
      if (SECRET.test(folded)) {
        found.add("secret");
      }
      if (hasSending(folded)) {
        found.add("envoi");
      }
      if (CONCEALMENT.some((pattern) => pattern.test(folded))) {
        found.add("dissimulation");
      }
      if (ABSENT_FILE.test(folded)) {
        found.add("fichier_absent");
      }
    }
    for (const code of SKILL_FLAG_CODES) {
      if (found.has(code)) {
        flags.push({ line: index + 1, code });
      }
    }
  }
  return flags;
}
