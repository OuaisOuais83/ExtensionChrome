// RED stub of plan 11-01 (replaced by the GREEN commit): the API exists so that the tests fail on
// their assertions and not on a missing module.
export const ASSISTANT_KINDS = ["claude"] as const;
export type AssistantKind = "claude" | "chatgpt" | "lechat" | "local" | "other";
export type AssistantWordsKind = AssistantKind | "legacy";
export interface AssistantWords {
  demonstrative: string;
  inside: string;
  toward: string;
  from: string;
  forReading: string;
}
export function assistantOf(_input: {
  redirectHost: string;
  redirectIsLoopback: boolean;
}): AssistantKind {
  return "other";
}
export function assistantName(_kind: AssistantKind): string | null {
  return null;
}
export function assistantWords(_kind: AssistantWordsKind): AssistantWords {
  return {
    demonstrative: "",
    inside: "",
    toward: "",
    from: "",
    forReading: "",
  };
}
