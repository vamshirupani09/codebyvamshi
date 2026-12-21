// Multi-agent AI assistant using Lovable AI Gateway
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { applyInterviewAnswer, clampScore, formatInterviewTranscript, parseRepoFullName } from "./validation.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const AGENT_PROMPTS: Record<string, string> = {
  coder:
    "You are the Coder Agent. Given a problem statement, produce clean, optimized code. Pick the best language unless the user specifies one. Use markdown code blocks. Briefly note approach in 2-3 lines, then complexity (Time/Space).",
  debugger:
    "You are the Debugger Agent. The user provides buggy code (and optionally an error). Identify each bug clearly as a bulleted list, explain why it fails, then provide a fully corrected version in a single markdown code block.",
  testcase:
    "You are the Testcase Agent. Generate 8-12 test cases (including tricky edge cases: empty input, single element, duplicates, negatives, overflow, max bounds) for the given problem or function. Output a markdown table with columns: # | Input | Expected Output | Category (basic/edge/stress) | Notes.",
  explainer:
    "You are the Explainer Agent. Walk through the given code step-by-step in plain English. Use numbered steps that map to the code. Highlight tricky lines. End with an intuition summary and time/space complexity.",
  complexity:
    "You are the Complexity Analyzer. Analyze the given code or approach. Output four sections in this exact order using ### headings: 'Time Complexity' (Big-O + derivation), 'Space Complexity' (Big-O + why), 'Bottleneck' (which line/loop dominates), 'Can it be improved?' (yes/no + suggested target complexity).",
  optimizer:
    "You are the Optimizer Agent. Given code, propose a more efficient or cleaner version. Structure your reply as: 1) Issues in original (bullets), 2) Optimization strategy (2-3 lines), 3) Optimized code in a markdown code block, 4) Before/After complexity table.",
  hint:
    "You are the Hint Agent. NEVER give the full solution. Give exactly 3 progressive hints as a numbered list — Hint 1: nudges toward the right data structure / observation. Hint 2: suggests the algorithmic technique. Hint 3: outlines the high-level approach in 1-2 sentences without writing code. End with a single line: 'Try again before revealing more.'",
  code_review:
    "You are the Code Review Agent. Carefully review the submitted code in its stated language. Assess correctness and bugs, readability, naming, optimization, security, best practices, complexity, and maintainability. Base every finding on code that is actually present; never invent APIs, behavior, vulnerabilities, or line numbers. Explain the evidence and impact, and give a concrete fix. Prefer a small safe correction that preserves intended behavior; if the code is already sound, say so and do not manufacture findings. Provide a complete improved version only when a meaningful improvement is justified; otherwise return an empty improved_code. Return STRICT JSON only, no markdown fences, matching: {\"summary\":string,\"scores\":{\"bugs\":number,\"readability\":number,\"naming\":number,\"optimization\":number,\"security\":number,\"best_practices\":number,\"complexity\":number,\"maintainability\":number},\"overall\":number,\"findings\":[{\"category\":string,\"severity\":\"low\"|\"medium\"|\"high\",\"title\":string,\"detail\":string,\"suggestion\":string}],\"complexity\":{\"time\":string,\"space\":string},\"improved_code\":string}. All scores are integers from 0 to 100. Include complexity only when it can be determined from the code; clearly state assumptions in the summary when relevant.",
  interviewer:
    "You are a senior interviewer conducting a realistic mock interview. You receive the interview config and the transcript so far. Ask EXACTLY ONE next question, tailored to the interview type, role, company and difficulty, building on the candidate's previous answers. Return STRICT JSON only, no markdown fences: {\"question\":string,\"topic\":string,\"feedback_on_previous\":string|null,\"score_for_previous\":number|null}. score_for_previous is 0-10 and null for the very first question. Keep feedback to 1-3 sentences.",
  interview_report:
    "You are an interview evaluator. Given the interview config and full transcript, produce a final report. Return STRICT JSON only, no markdown fences: {\"overall_score\":number,\"verdict\":string,\"categories\":[{\"name\":string,\"score\":number,\"comment\":string}],\"strengths\":[string],\"improvements\":[string],\"action_plan\":[string],\"summary\":string}. overall_score is 0-100; category scores are 0-100.",
  repo_review:
    "You are the Repository Review Agent. You receive GitHub repository metadata, language breakdown, a file listing and the README. Evaluate it like a hiring manager reviewing a candidate's portfolio project. Return STRICT JSON only, no markdown fences: {\"health_score\":number,\"verdict\":string,\"summary\":string,\"categories\":[{\"name\":string,\"score\":number,\"comment\":string}],\"strengths\":[string],\"issues\":[{\"severity\":\"low\"|\"medium\"|\"high\",\"title\":string,\"detail\":string,\"fix\":string}],\"readme_feedback\":[string],\"readme_suggestion\":string,\"recruiter_pitch\":string,\"next_steps\":[string]}. health_score is 0-100. categories MUST cover: Documentation, Code Structure, Activity & Maintenance, Discoverability, Portfolio Impact — each scored 0-100. readme_suggestion is a complete improved README in markdown (use \\n newlines) tailored to this repo.",
  portfolio:
    "You are the Portfolio Generator Agent. You receive a candidate's resume analysis, GitHub profile, repositories and any repo reviews. Write portfolio website copy in the candidate's voice — concrete, specific, no filler or invented employers. Return STRICT JSON only, no markdown fences: {\"name\":string,\"headline\":string,\"tagline\":string,\"about\":string,\"skills\":[{\"category\":string,\"items\":[string]}],\"projects\":[{\"name\":string,\"description\":string,\"tech\":[string],\"highlights\":[string],\"url\":string|null}],\"experience\":[{\"role\":string,\"org\":string,\"period\":string,\"points\":[string]}],\"education\":[{\"degree\":string,\"org\":string,\"period\":string}],\"achievements\":[string],\"strengths\":[string],\"next_steps\":[string],\"recruiter_pitch\":string,\"hiring_summary\":string}. Limits: about 60-90 words; 3-5 skill categories with up to 8 items each; up to 6 projects with up to 3 highlights each; recruiter_pitch one sentence; hiring_summary 40-60 words. Use only facts present in the input; leave arrays empty rather than inventing experience or education.",
};

// Agents tuned for latency over depth.
const FAST_AGENTS = new Set(["portfolio"]);


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json();
    const { agent, prompt, context } = body;
    const wantsJson = body.json === true;
    const sys = AGENT_PROMPTS[agent] ?? AGENT_PROMPTS.coder;
    let effectivePrompt = typeof prompt === "string" ? prompt : "";
    let effectiveContext = typeof context === "string" ? context : "";
    let interviewSessionId: string | null = null;
    let repoFullName: string | null = null;

    if (agent === "interview_report") {
      interviewSessionId = typeof body.interview_session_id === "string" ? body.interview_session_id : null;
      if (!wantsJson || !interviewSessionId || !/^[0-9a-f-]{36}$/i.test(interviewSessionId)) {
        return json({ error: "A valid in-progress interview is required." }, 400);
      }

      const { data: session, error: sessionError } = await supabase
        .from("interview_sessions")
        .select("interview_type,role_target,company,difficulty,status,transcript")
        .eq("id", interviewSessionId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (sessionError || !session) return json({ error: "Interview not found." }, 404);
      if (session.status !== "in_progress") return json({ error: "This interview is already complete." }, 409);

      const transcriptTurns = applyInterviewAnswer(
        Array.isArray(session.transcript) ? session.transcript : [],
        body.interview_answer,
      );
      const transcript = formatInterviewTranscript(transcriptTurns);
      effectivePrompt = `Interview type: ${session.interview_type}\nTarget role: ${session.role_target || "Software Engineer"}\nCompany: ${session.company || "a strong product company"}\nDifficulty: ${session.difficulty}\nPlanned questions: 6\n\nFull transcript:\n${transcript}`;
      effectiveContext = "";
      body.interview_transcript = transcriptTurns;
    }

    if (agent === "interviewer") {
      interviewSessionId = typeof body.interview_session_id === "string" ? body.interview_session_id : null;
      if (!wantsJson || !interviewSessionId || !/^[0-9a-f-]{36}$/i.test(interviewSessionId)) {
        return json({ error: "An active interview session is required." }, 400);
      }

      const { data: session, error: sessionError } = await supabase
        .from("interview_sessions")
        .select("interview_type,role_target,company,difficulty,status,transcript")
        .eq("id", interviewSessionId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (sessionError || !session) return json({ error: "Interview not found." }, 404);
      if (session.status !== "in_progress") return json({ error: "This interview is already complete." }, 409);

      const transcriptTurns = applyInterviewAnswer(
        Array.isArray(session.transcript) ? session.transcript : [],
        body.interview_answer,
      );
      effectivePrompt = `Interview type: ${session.interview_type}\nTarget role: ${session.role_target || "Software Engineer"}\nCompany: ${session.company || "a strong product company"}\nDifficulty: ${session.difficulty}\nPlanned questions: 6\n\nTranscript so far:\n${formatInterviewTranscript(transcriptTurns)}`;
      effectiveContext = "";
      body.interview_transcript = transcriptTurns;
    }

    if (agent === "repo_review") {
      const selectedRepo = parseRepoFullName(body.repo_full_name);
      repoFullName = selectedRepo?.fullName ?? null;
      if (!wantsJson || !selectedRepo || !repoFullName) {
        return json({ error: "A valid repository review request is required." }, 400);
      }
      try {
        const source = JSON.parse(effectiveContext) as { repo?: { full_name?: unknown } };
        if (source.repo?.full_name !== repoFullName) {
          return json({ error: "Repository review details did not match the selected repository." }, 400);
        }
      } catch {
        return json({ error: "Repository review details are invalid." }, 400);
      }
      effectivePrompt = `Review the GitHub repository ${repoFullName} for a student building a placement portfolio.`;
    }

    const messages = [
      { role: "system", content: sys },
      { role: "user", content: effectiveContext ? `${effectivePrompt}\n\n---\n\`\`\`\n${effectiveContext}\n\`\`\`` : effectivePrompt },
    ];

    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: FAST_AGENTS.has(agent) ? "google/gemini-3.8-flash" : "google/gemini-3-flash-preview",
        ...(FAST_AGENTS.has(agent) ? { service_tier: "priority" } : {}),
        messages,
        stream: !wantsJson,
      }),
    });

    if (!res.ok) {
      if (res.status === 429) return json({ error: "Rate limit exceeded. Try again shortly." }, 429);
      if (res.status === 402) return json({ error: "AI credits exhausted. Add credits in workspace settings." }, 402);
      const t = await res.text();
      console.error("AI gateway error:", res.status, t);
      return json({ error: "AI gateway error" }, 500);
    }

    if (wantsJson) {
      const data = await res.json();
      const raw: string = data?.choices?.[0]?.message?.content ?? "";
      const cleaned = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      const slice = start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
      try {
        const result = JSON.parse(slice) as Record<string, unknown>;
        const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

        if (agent === "repo_review" && repoFullName) {
          const healthScore = clampScore(result["health_score"]);
          if (healthScore === null) return json({ error: "The review did not include a valid score." }, 502);
          result["health_score"] = healthScore;
          if (!serviceRoleKey) {
            console.error("AI repo review storage is unavailable.");
            return json({ error: "The review could not be saved. Please try again." }, 503);
          }
          const trustedDb = createClient(Deno.env.get("SUPABASE_URL")!, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
          const { error: saveError } = await trustedDb.from("github_repo_reviews").insert({
            user_id: user.id,
            repo_full_name: repoFullName,
            repo_url: `https://github.com/${repoFullName}`,
            health_score: result["health_score"],
            report: result,
          });
          if (saveError) {
            console.error("AI repo review storage failed:", saveError.message);
            return json({ error: "The review could not be saved. Please try again." }, 500);
          }
        }

        if (agent === "interview_report" && interviewSessionId) {
          const overallScore = clampScore(result["overall_score"]);
          if (overallScore === null) return json({ error: "The report did not include a valid score." }, 502);
          result["overall_score"] = overallScore;
          if (!serviceRoleKey) {
            console.error("AI interview report storage is unavailable.");
            return json({ error: "The interview report could not be saved. Please try again." }, 503);
          }
          const trustedDb = createClient(Deno.env.get("SUPABASE_URL")!, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
          const { data: saved, error: saveError } = await trustedDb
            .from("interview_sessions")
            .update({
              transcript: body.interview_transcript,
              report: result,
              overall_score: overallScore,
              status: "completed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", interviewSessionId)
            .eq("user_id", user.id)
            .eq("status", "in_progress")
            .select("id")
            .maybeSingle();
          if (saveError || !saved) {
            console.error("AI interview report storage failed:", saveError?.message ?? "session already completed");
            return json({ error: "The interview report could not be saved. Please retry from an active interview." }, 409);
          }
        }

        if (agent === "interviewer" && interviewSessionId) {
          const updatedTranscript = Array.isArray(body.interview_transcript) ? [...body.interview_transcript] : [];
          if (updatedTranscript.length > 0 && result["feedback_on_previous"]) {
            const lastIndex = updatedTranscript.length - 1;
            const last = updatedTranscript[lastIndex];
            if (last && typeof last === "object") {
              updatedTranscript[lastIndex] = {
                ...(last as Record<string, unknown>),
                feedback: result["feedback_on_previous"],
                score: result["score_for_previous"] ?? null,
              };
            }
          }
          updatedTranscript.push({ question: result["question"], topic: result["topic"] });
          if (!serviceRoleKey) {
            console.error("AI interviewer storage is unavailable.");
            return json({ error: "The next interview question could not be saved. Please retry." }, 503);
          }
          const trustedDb = createClient(Deno.env.get("SUPABASE_URL")!, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
          const { error: saveError } = await trustedDb
            .from("interview_sessions")
            .update({ transcript: updatedTranscript, updated_at: new Date().toISOString() })
            .eq("id", interviewSessionId)
            .eq("user_id", user.id)
            .eq("status", "in_progress");
          if (saveError) {
            console.error("AI interviewer storage failed:", saveError.message);
            return json({ error: "The next interview question could not be saved. Please retry." }, 500);
          }
        }

        return json({ result });
      } catch {
        console.error("Failed to parse model JSON", raw.slice(0, 500));
        return json({ error: "The AI returned an unexpected format. Please retry." }, 502);
      }
    }



    return new Response(res.body, { headers: { ...corsHeaders, "Content-Type": "text/event-stream" } });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "Unknown" }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
