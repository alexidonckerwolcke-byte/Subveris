/**
 * Fake AI answers for the marketing team's own roles: the editor approves every
 * draft and the daily check lets all work go ahead. Writer prompts go to `write`.
 * Only writer prompts are recorded in `prompts`; the others in `reviews` and `checks`.
 */
import { PACK_PROMPT_START, packAnswer, packJobs } from "../../supabase/functions/api/marketing-pack";

export const EDITOR_PROMPT_START = "You are the editor of the Subveris marketing team.";
export const CHECK_PROMPT_START = "You are the head of marketing of Subveris";

export function teamAi(write: (prompt: string) => any, record: { prompts: string[]; reviews?: string[]; checks?: string[] }) {
  const answer = async (prompt: string): Promise<any> => {
    // Several jobs in one call: each job is answered as if it came alone.
    if (prompt.startsWith(PACK_PROMPT_START)) {
      const answers = [];
      for (const job of packJobs(prompt)) {
        const text = await answer(job.prompt);
        answers.push({ id: job.id, text: typeof text === "string" ? text : text?.text ?? "" });
      }
      return packAnswer(answers);
    }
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
  return answer;
}
