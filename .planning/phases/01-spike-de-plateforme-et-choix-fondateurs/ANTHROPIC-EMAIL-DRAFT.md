# Courriel à Anthropic : questions de politique avant soumission à l'annuaire

## Note pour le porteur (en français)

- À envoyer depuis votre propre adresse, à `mcp-review@anthropic.com`. Rien dans ce document ne contient de donnée personnelle : vous ajoutez vous-même votre signature en bas.
- Le nom du produit ci-dessous est celui de `apps/server/wrangler.jsonc` (`PRODUCT_NAME`, aujourd'hui « Relay »). Il sera mis à jour au plan 07 si le nom change : vérifiez-le avant l'envoi.
- Rien dans le jalon 1 ne dépend de la réponse. Une réponse tardive ou absente ne bloque aucun plan ; elle éclaire seulement la forme du futur outil d'envoi et la décision de soumettre le connecteur à l'annuaire.
- Notez la date d'envoi et le résumé de la réponse dans `SPIKE-LOG.md`, section 9.

## Courriel (en anglais)

**To:** mcp-review@anthropic.com

**Subject:** Policy question before directory submission: user-directed sharing connector (clauses 1.G and 4.C)

Hello,

I am a solo founder based in France, and I am developing a remote MCP connector called Relay (working name, subject to change). I would like to check how the Software Directory Policy applies to it before building anything that depends on a directory listing.

**What the connector does.** A user asks their Claude to send a structured brief to a named contact. The contact must have been approved by both sides beforehand. The recipient's Claude reads the brief later, as untrusted data, after the recipient has accepted it on a web page that sits outside the model. No tool of the connector exports conversation history, memory or uploaded files. Claude drafts the brief only from what the user explicitly designates.

I have four questions.

1. **Clause 1.G.** Does a send tool whose argument is a brief that the user explicitly asked Claude to write fall under "query or extract chat history or conversation summaries"? If yes, what shape of tool would be acceptable?

2. **Clause 4.C.** When a user's own send fails because the sending limit is reached, the tool returns a factual error ("sending limit reached for this account") with one link to our account page. This message is never part of read results. Is that acceptable, or would it be treated as promotional content?

3. Does the Free plan's limit of a single custom connector also apply to connectors listed in the directory?

4. **Clause 2.F.** Received content is presented inside a tool result, labelled as untrusted third-party data and wrapped in a random delimiter. Is this presentation consistent with the policy on directing Claude to external instructions?

I would be grateful for a written answer to these questions. Thank you for your time and for the work of the review team.

Best regards,

[signature to be added by the owner]
