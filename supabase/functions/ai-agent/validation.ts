export function parseRepoFullName(value: unknown): { owner: string; repository: string; fullName: string } | null {
  if (typeof value !== "string") return null;
  const match = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(value);
  const owner = match?.[1];
  const repository = match?.[2];
  if (!owner || !repository || repository === "." || repository === "..") return null;
  return { owner, repository, fullName: value };
}

export function clampScore(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function formatInterviewTranscript(value: unknown): string {
  if (!Array.isArray(value)) return "No answers were recorded.";
  return value.slice(0, 6).map((entry, index) => {
    const turn = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const question = typeof turn["question"] === "string" ? turn["question"].slice(0, 1500) : "(missing question)";
    const topic = typeof turn["topic"] === "string" ? turn["topic"].slice(0, 120) : "general";
    const answer = typeof turn["answer"] === "string" ? turn["answer"].slice(0, 3000) : "(unanswered)";
    return `Q${index + 1} (${topic}): ${question}\nAnswer: ${answer}`;
  }).join("\n\n");
}

export function applyInterviewAnswer(turns: unknown[], answer: unknown): unknown[] {
  const updated = [...turns];
  const index = updated.length - 1;
  if (index < 0 || typeof answer !== "string") return updated;
  const last = updated[index];
  if (!last || typeof last !== "object") return updated;
  updated[index] = { ...(last as Record<string, unknown>), answer: answer.slice(0, 3000) };
  return updated;
}