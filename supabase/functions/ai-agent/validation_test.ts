import { applyInterviewAnswer, clampScore, formatInterviewTranscript, parseRepoFullName } from "./validation.ts";

Deno.test("repository names accept one safe owner/repository pair only", () => {
  if (parseRepoFullName("learner/project")?.fullName !== "learner/project") {
    throw new Error("Valid repository name was rejected.");
  }
  for (const value of ["../project", "owner/..", "https://github.com/owner/project", "owner/name/extra"]) {
    if (parseRepoFullName(value) !== null) throw new Error(`Unsafe repository name was accepted: ${value}`);
  }
});

Deno.test("model scores are finite and clamped to the supported range", () => {
  if (clampScore(150) !== 100 || clampScore(-10) !== 0 || clampScore(72.6) !== 73 || clampScore("72") !== null) {
    throw new Error("Score validation did not enforce an integer from zero through one hundred.");
  }
});

Deno.test("interview reports use bounded answer text and at most six turns", () => {
  const turns = Array.from({ length: 8 }, (_, index) => ({
    question: `Question ${index + 1}`,
    topic: "Algorithms",
    answer: "A".repeat(3500),
  }));
  const transcript = formatInterviewTranscript(turns);
  if (!transcript.includes("Q6") || transcript.includes("Q7") || transcript.includes("A".repeat(3001))) {
    throw new Error("Interview transcript output exceeded its turn or answer bounds.");
  }
});

Deno.test("only an answer is appended to the last stored interview question", () => {
  const turns: Array<Record<string, unknown>> = [{ question: "Why?", score: 8 }];
  const updated = applyInterviewAnswer(turns, "A".repeat(3500)) as Array<Record<string, unknown>>;
  if (turns[0]?.["answer"] !== undefined || updated[0]?.["score"] !== 8 || updated[0]?.["answer"] !== "A".repeat(3000)) {
    throw new Error("Interview answers must preserve server feedback and be bounded.");
  }
});