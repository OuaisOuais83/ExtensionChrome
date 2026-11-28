// Deterministic reference corpora for the argument-fidelity spike (PLAT-01). The same generator
// runs in Node (fixtures) and in workerd (measure_text, /spike/corpus/:size).

export const SPIKE_CORPUS_SIZES = [5000, 20000, 50000] as const;
export const SPIKE_CORPUS_SEED = 20261127;

const BLOCK_SIZE = 1000;

const SUBJECTS = [
  "L'équipe produit",
  "Le fondateur",
  "Notre client principal",
  "La responsable e-commerce",
  "Le prestataire",
  "Cette boutique",
  "Le comité de pilotage",
  "Le service après-vente",
];

const VERBS = [
  "prépare",
  "relit",
  "présente",
  "ajuste",
  "documente",
  "valide",
  "envisage",
  "compare",
];

const OBJECTS = [
  "la stratégie d'été",
  "un dossier très détaillé",
  "le budget prévisionnel",
  "la feuille de route « synergie »",
  "l'offre de réassurance",
  "les retours des clients déçus",
  "une proposition à fort impact",
  "le calendrier de lancement",
];

const COMPLEMENTS = [
  "avant la réunion de jeudi",
  "où l'œuvre commune s'est précisée",
  "malgré les contraintes de délai",
  "afin d'éviter toute ambiguïté",
  "à côté des équipes de Besançon",
  "pour le prochain trimestre",
  "dès que la façade du site sera prête",
  "en tenant compte de la clientèle francophone",
];

const CODE_LINES = [
  "const total = prix * quantité;",
  "if (stock < 1) { alerter(équipe); }",
  "return résumé.trim();",
  "await envoyer(brief, destinataire);",
];

// Mulberry32: tiny, fast, fully deterministic 32-bit generator.
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] as T;
}

function sentence(random: () => number): string {
  return `${pick(SUBJECTS, random)} ${pick(VERBS, random)} ${pick(OBJECTS, random)} ${pick(COMPLEMENTS, random)}.`;
}

function paragraph(random: () => number): string {
  return `${sentence(random)} ${sentence(random)}`;
}

function takeCodePoints(text: string, count: number): string {
  return Array.from(text).slice(0, count).join("");
}

// One block is exactly BLOCK_SIZE code points: marker line, then Markdown content cycling through
// heading, paragraph, bullet list, table, fenced code and an emoji, then filler paragraphs.
function buildBlock(
  index: number,
  total: number,
  random: () => number,
): string {
  const emoji = index % 2 === 1 ? "🚀" : "✅";
  const parts = [
    `[[jalon ${index}/${total}]]`,
    `## Section ${index} : ${pick(OBJECTS, random)} ${emoji}`,
    paragraph(random),
    `- ${sentence(random)}\n- ${sentence(random)}\n- ${sentence(random)}`,
    `| Étape | Responsable | Échéance |\n|---|---|---|\n| ${pick(VERBS, random)} | ${pick(SUBJECTS, random)} | S${index} |\n| ${pick(VERBS, random)} | ${pick(SUBJECTS, random)} | S${index + 1} |`,
    `\`\`\`ts\n${pick(CODE_LINES, random)}\n${pick(CODE_LINES, random)}\n\`\`\``,
  ];
  let block = `${parts.join("\n\n")}\n\n`;
  while (Array.from(block).length < BLOCK_SIZE) {
    block += `${paragraph(random)}\n\n`;
  }
  return takeCodePoints(block, BLOCK_SIZE);
}

export function generateSpikeCorpus(size: number): string {
  if (!Number.isInteger(size) || size <= 0 || size % BLOCK_SIZE !== 0) {
    throw new RangeError(
      `corpus size must be a positive multiple of ${BLOCK_SIZE}`,
    );
  }
  const random = mulberry32(SPIKE_CORPUS_SEED);
  const total = size / BLOCK_SIZE;
  let corpus = "";
  for (let index = 1; index <= total; index += 1) {
    corpus += buildBlock(index, total, random);
  }
  return corpus;
}

const MARKER = /\[\[jalon (\d+)\/(\d+)\]\]/g;

/** Last `i/N` marker found in the text, or null when none is present. */
export function findLastMarker(text: string): string | null {
  let last: string | null = null;
  for (const match of text.matchAll(MARKER)) {
    last = `${match[1]}/${match[2]}`;
  }
  return last;
}
