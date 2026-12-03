// The SQL of the version chain rules (plans 10-06 and 10-07, research §3). A module with no import:
// messages.ts builds AWAITING_DECISION from latestOpenClause when it loads, and version.ts imports
// messages.ts, so the fragments cannot live next to prepareVersion without a cycle that depends on
// the order modules load in. version.ts re-exports latestOpenClause; this is where it is defined.
//
// A chain is a root brief (version_of NULL, number 1) and its versions (version_of = the root,
// number 2 and up), all from one sender to one recipient. Every fragment takes the alias of the
// outer message row and writes only references to it.

// The condition « no newer version of the chain of the message `alias` is open at `now` »: another
// message of the same sender and recipient, whose chain root is the root of `alias` and whose number
// is higher, delivered, accepted or read and within its validity, makes `alias` an earlier version.
// A newer version that was refused, recalled or expired does not count: the earlier one is the
// latest open version again (it still has its text, since only an acceptance erases it).
//
// `alias` is the alias of an outer message row (not `n`), `nowPlaceholder` a bound placeholder such
// as ?10. Served by message_version_idx (version_of) WHERE version_of IS NOT NULL.
export function latestOpenClause(
  alias: string,
  nowPlaceholder: string,
): string {
  return `NOT EXISTS (SELECT 1 FROM message n
               WHERE n.recipient_id = ${alias}.recipient_id AND n.sender_id = ${alias}.sender_id
                 AND n.version_of = coalesce(${alias}.version_of, ${alias}."id")
                 AND n.version_no > coalesce(${alias}.version_no, 1)
                 AND n.state IN ('delivered', 'accepted', 'read')
                 AND n.expires_at > ${nowPlaceholder})`;
}

// The id of the version that replaces the message `alias` for its recipient, as a scalar subquery.
// While the message still holds its text, it is the highest-numbered newer version that is open at
// `nowPlaceholder` (delivered, accepted or read, within its validity): the same version that makes
// latestOpenClause false. Once its text was erased by an acceptance (superseded_at set), it is the
// newer version that was accepted at that very instant, whatever became of it since.
export function newerVersionSelect(
  alias: string,
  nowPlaceholder: string,
): string {
  return `(SELECT n."id" FROM message n
             WHERE n.recipient_id = ${alias}.recipient_id AND n.sender_id = ${alias}.sender_id
               AND n.version_of = coalesce(${alias}.version_of, ${alias}."id")
               AND n.version_no > coalesce(${alias}.version_no, 1)
               AND ((${alias}.superseded_at IS NULL
                     AND n.state IN ('delivered', 'accepted', 'read')
                     AND n.expires_at > ${nowPlaceholder})
                    OR (${alias}.superseded_at IS NOT NULL AND n.accepted_at = ${alias}.superseded_at))
             ORDER BY n.version_no DESC LIMIT 1)`;
}

// The id of the version that `alias` replaced, as a scalar subquery: the highest-numbered earlier
// version of the chain. The recipient's pages ask for an earlier version that was open
// (delivered, accepted or read: one they could have decided about); the sender's own page asks for
// any, because its link is only a way back to a message of theirs. NULL for a root brief.
export function previousVersionSelect(
  alias: string,
  openOnly: boolean,
): string {
  return `(SELECT p."id" FROM message p
             WHERE p.recipient_id = ${alias}.recipient_id AND p.sender_id = ${alias}.sender_id
               AND (p."id" = ${alias}.version_of OR p.version_of = ${alias}.version_of)
               AND coalesce(p.version_no, 1) < ${alias}.version_no
               ${openOnly ? "AND p.state IN ('delivered', 'accepted', 'read')" : ""}
             ORDER BY coalesce(p.version_no, 1) DESC LIMIT 1)`;
}
