// The « Ouvrir dans Claude » link (owner decision 2026-12-01). It opens claude.ai with a phrase
// prefilled in the composer. That composer is the recipient's own, so the phrase is FIXED text:
// built from the product name alone, never from a sender name, a subject, an id, a size or any
// other content. Every surface takes it from here (review fix 7, 2026-12-02: one phrase
// everywhere): the landing demo, the inbox lead, the reading page, the newcomer's guide, the
// button, its copy field and the push payload.
export const CLAUDE_NEW_URL = "https://claude.ai/new?q=";

export function openInClaudePhrase(productName: string): string {
  return `Lis mes messages ${productName}.`;
}

export function openInClaudeUrl(productName: string): string {
  return `${CLAUDE_NEW_URL}${encodeURIComponent(openInClaudePhrase(productName))}`;
}
