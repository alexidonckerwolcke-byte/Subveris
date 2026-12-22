/**
 * Fake AI answers for the marketing team's own roles: the editor approves every
 * draft and the daily check lets all work go ahead. Writer prompts go to `write`.
 * Only writer prompts are recorded in `prompts`; the others in `reviews` and `checks`.
 */
export const EDITOR_PROMPT_START = "You are the editor of the Subveris marketing team.";
export const CHECK_PROMPT_START = "You are the head of marketing of Subveris";

export function teamAi(write: (prompt: string) => any, record: { prompts: string[]; reviews?: string[]; checks?: string[] }) {
  return async (prompt: string) => {
    if (prompt.startsWith(EDITOR_PROMPT_START)) {
      record.reviews?.push(prompt);
      return JSON.stringify({ verdict: "approve", reason: "Clear and on plan." });
    }
    if (prompt.startsWith(CHECK_PROMPT_START)) {
      record.checks?.push(prompt);
      return JSON.stringify({ decisions: [], note: "Everything planned fits today." });
    }
    record.prompts.push(prompt);
    return write(prompt);
  };
}
