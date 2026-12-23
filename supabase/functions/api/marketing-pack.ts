/**
 * Several writing jobs in one AI call. Gemini's free plan counts calls, not
 * words, so the posts of all channels of a day, or five creator emails, cost
 * one call instead of one each. Each job keeps its own full instructions; the
 * answer comes back per job, and a job the AI left out is simply missing (the
 * caller writes that one on its own).
 */

export const PACK_PROMPT_START = "You do several separate writing jobs in one answer.";
/** Emails per AI call: short texts, so five fit easily in one answer. */
export const EMAILS_PER_CALL = 5;

export interface PackJob {
  id: string;
  prompt: string;
}

const safeId = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "job";

export function buildPackPrompt(jobs: PackJob[]): string {
  return [
    PACK_PROMPT_START,
    "Do each job exactly as its own instructions say, as if it were the only one. The jobs share nothing: a name, fact or detail from one job never goes into another.",
    "Answer every job, in order. Start each answer with a line that is exactly === JOB <id> === (the job's id), then that job's answer and nothing else: no notes, no code fences.",
    ...jobs.map((job) => `<<< JOB ${safeId(job.id)} >>>\n${job.prompt}\n<<< END JOB ${safeId(job.id)} >>>`),
  ].join("\n\n");
}

/** The jobs of a pack prompt (used by tests to answer each job on its own). */
export function packJobs(prompt: string): PackJob[] {
  const jobs: PackJob[] = [];
  const pattern = /<<< JOB (\S+) >>>\n([\s\S]*?)\n<<< END JOB \1 >>>/g;
  for (let match = pattern.exec(prompt); match; match = pattern.exec(prompt)) jobs.push({ id: match[1], prompt: match[2] });
  return jobs;
}

export function packAnswer(answers: Array<{ id: string; text: string }>): string {
  return answers.map((answer) => `=== JOB ${safeId(answer.id)} ===\n${answer.text}`).join("\n\n");
}

/** Answers by job id; empty answers and unknown ids are left out. */
export function parsePackAnswer(text: string, ids: string[]): Map<string, string> {
  const wanted = new Map(ids.map((id) => [safeId(id), id]));
  const result = new Map<string, string>();
  const cleaned = text.replace(/^```[a-z]*\s*$/gim, "");
  const parts = cleaned.split(/^\s*=== JOB ([A-Za-z0-9_-]+) ===\s*$/m);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const id = wanted.get(parts[i]);
    const body = parts[i + 1].trim();
    if (id && body && !result.has(id)) result.set(id, body);
  }
  return result;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
