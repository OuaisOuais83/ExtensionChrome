// The « Ouvrir dans Claude » link (owner decision 2026-12-01). It opens claude.ai with a phrase
// prefilled in the composer. That composer is the recipient's own, so the phrase is FIXED text:
// built from the product name alone, never from a sender name, a subject, an id, a size or any
// other content. Every surface (pages and push payload) takes it from here.
export const CLAUDE_NEW_URL = "https://claude.ai/new?q=";

export function openInClaudePhrase(productName: string): string {
  return `Ouvre mes briefs ${productName} en attente`;
}

export function openInClaudeUrl(productName: string): string {
  return `${CLAUDE_NEW_URL}${encodeURIComponent(openInClaudePhrase(productName))}`;
}
