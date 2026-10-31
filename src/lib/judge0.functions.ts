import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";


type RunInput = {
  language_id: number;
  source_code: string;
  stdin?: string;
};

type Judge0Response = {
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  message: string | null;
  status: { id: number; description: string } | null;
  time: string | null;
  memory: number | null;
};

type GodboltResponse = {
  code: number;
  didExecute: boolean;
  stdout?: { text?: string | null }[];
  stderr?: { text?: string | null }[];
  buildResult?: { code: number; stderr?: { text?: string | null }[] };
};

type RunCodeResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  compile_output: string;
  message: string;
  status: string;
  statusId: number;
  time: string;
  memory: string;
  error?: string;
};

const PROVIDER_TIMEOUT_MS = 6_000;
const TOTAL_RUN_TIMEOUT_MS = 15_000;
const RUN_CACHE_TTL_MS = 15_000;
const RUN_CACHE_MAX_ENTRIES = 100;
const COMPILER_CACHE_TTL_MS = 6 * 60 * 60 * 1_000;

const runCache = new Map<string, { expiresAt: number; result: RunCodeResult }>();

/**
 * Cluster of independent code runners. Each pass tries them in order and a
 * failed pass rotates the order, so a retry never re-does the same dead
 * provider first. RapidAPI Judge0 joins the cluster automatically when its
 * key is configured; Compiler Explorer needs no key and covers 8 of the 9
 * languages (TypeScript stays on the Judge0 runners).
 */
type Provider = {
  name: string;
  kind: "judge0" | "godbolt";
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
};

// Judge0 language id -> Compiler Explorer language + compiler-name pattern.
const GODBOLT_LANGS: Record<number, { lang: string; namePattern: RegExp; fallback: string }> = {
  71: { lang: "python", namePattern: /^Python \d/, fallback: "python314" },
  63: { lang: "javascript", namePattern: /^v8/, fallback: "v8trunk" },
  62: { lang: "java", namePattern: /^jdk \d/, fallback: "java2700" },
  54: { lang: "c++", namePattern: /^x86-64 gcc \d/, fallback: "g162" },
  50: { lang: "c", namePattern: /^x86-64 gcc \d/, fallback: "cg162" },
  60: { lang: "go", namePattern: /^x86-64 gc \d/, fallback: "gl1260" },
  73: { lang: "rust", namePattern: /^rustc \d/, fallback: "r1990" },
  78: { lang: "kotlin", namePattern: /^kotlinc \d/, fallback: "kotlinc2220" },
};

const compilerCache = new Map<number, { id: string; expiresAt: number }>();

const b64 = (s: string) => Buffer.from(s, "utf-8").toString("base64");
const unb64 = (s: string | null | undefined) =>
  s ? Buffer.from(s, "base64").toString("utf-8") : "";

const runnerError = (error: string): RunCodeResult => ({
  ok: false,
  stdout: "",
  stderr: "",
  compile_output: "",
  message: "",
  status: "Runner unavailable",
  statusId: 0,
  time: "",
  memory: "",
  error,
});

const formatJudge0 = (j: Judge0Response): RunCodeResult => ({
  ok: true,
  stdout: unb64(j.stdout),
  stderr: unb64(j.stderr),
  compile_output: unb64(j.compile_output),
  message: j.message ?? "",
  status: j.status?.description ?? "Unknown",
  statusId: j.status?.id ?? 0,
  time: j.time ? `${j.time}s` : "",
  memory: j.memory ? `${(j.memory / 1024).toFixed(1)} MB` : "",
});

const joinTexts = (chunks: { text?: string | null }[] | undefined) =>
  (chunks ?? []).map((c) => c?.text ?? "").join("\n");

async function resolveGodboltCompiler(
  languageId: number,
  cfg: { lang: string; namePattern: RegExp; fallback: string },
  timeoutMs: number,
): Promise<string | null> {
  const now = Date.now();
  const cached = compilerCache.get(languageId);
  if (cached && cached.expiresAt > now) return cached.id;

  let ctrl: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    ctrl = new AbortController();
    timer = setTimeout(() => ctrl?.abort(), timeoutMs);
    const res = await fetch(`https://godbolt.org/api/compilers/${cfg.lang}`, {
      headers: { Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (res.ok) {
      const list = (await res.json()) as { id: string; name: string }[];
      const exclude = ["trunk", "nightly", "beta", "fuzzer", "static-analysis", "trivial-reloc", "contracts"];
      let best: { id: string; ver: number[] } | null = null;
      for (const e of list) {
        if (!e?.id || !e?.name) continue;
        if (!cfg.namePattern.test(e.name)) continue;
        if (exclude.some((x) => e.name.includes(x))) continue;
        const m = e.name.slice(e.name.search(cfg.namePattern)).match(/([\d.]+)/);
        if (!m) continue;
        const ver = m[1].replace(/\.$/, "").split(".").map(Number).filter((n) => !Number.isNaN(n));
        if (!best || ver > best.ver) best = { id: e.id, ver };
      }
      const picked = best?.id ?? cfg.fallback;
      compilerCache.set(languageId, { id: picked, expiresAt: now + COMPILER_CACHE_TTL_MS });
      return picked;
    }
  } catch {
    // fall through to the hardcoded fallback
  } finally {
    if (timer) clearTimeout(timer);
  }
  compilerCache.set(languageId, { id: cfg.fallback, expiresAt: now + COMPILER_CACHE_TTL_MS });
  return cfg.fallback;
}

/**
 * Compiler Explorer (godbolt.org) runner. Free, no key, executes 8 languages.
 */
async function tryGodbolt(
  p: Provider,
  body: { language_id: number; source_code: string; stdin: string },
  timeoutMs: number,
): Promise<RunCodeResult | { retry: true; reason: string }> {
  const cfg = GODBOLT_LANGS[body.language_id];
  if (!cfg) return { retry: true, reason: `${p.name} does not support this language` };

  let timedOut = false;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const compilerId = await resolveGodboltCompiler(body.language_id, cfg, timeoutMs * 0.5);

    let source = body.source_code;
    // CE saves the source as example.java, so a public class must drop its modifier.
    if (cfg.lang === "java") source = source.replace(/\bpublic\s+(class\s+)/, "class ");

    const res = await fetch(`${p.url}/compiler/${compilerId}/compile`, {
      method: "POST",
      headers: { ...p.headers, "content-type": "application/json" },
      body: JSON.stringify({
        source,
        options: {
          userArguments: "",
          executeParameters: { args: [], stdin: body.stdin },
          filters: ["execute"],
          compilerOptions: { executorRequest: true, skipAssemble: true },
          libraries: [],
        },
        lang: cfg.lang,
        allowStoreCodeDebug: true,
      }),
      headers_rev: undefined,
      signal: ctrl.signal,
    } as RequestInit);

    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) {
        return { retry: true, reason: `${p.name} ${res.status}` };
      }
      const text = await res.text().catch(() => "");
      return runnerError(`Runner error ${res.status}: ${text.slice(0, 200)}`);
    }

    const j = (await res.json()) as GodboltResponse;
    if (j.buildResult && j.buildResult.code !== 0) {
      return {
        ok: true,
        stdout: "",
        stderr: "",
        compile_output: joinTexts(j.buildResult.stderr),
        message: "",
        status: "Compilation error",
        statusId: 6,
        time: "",
        memory: "",
      };
    }
    if (!j.didExecute || j.code !== 0) {
      const err = joinTexts(j.stderr);
      return {
        ok: true,
        stdout: "",
        stderr: err + (err ? "\n" : "") + `Exit code: ${j.code}`,
        compile_output: "",
        message: "",
        status: "Runtime error",
        statusId: 7,
        time: "",
        memory: "",
      };
    }
    return {
      ok: true,
      stdout: joinTexts(j.stdout),
      stderr: "",
      compile_output: "",
      message: "",
      status: "Accepted",
      statusId: 3,
      time: "",
      memory: "",
    };
  } catch {
    return { retry: true, reason: timedOut ? `${p.name} timed out` : `${p.name} unreachable or returned a bad response` };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Try a Judge0-compatible provider. Returns:
 *  - RunCodeResult on success
 *  - { retry: true, reason } when the caller should try the next provider
 *  - RunCodeResult (ok:false) for terminal errors
 */
async function tryProvider(
  p: Provider,
  body: object,
  timeoutMs: number,
): Promise<RunCodeResult | { retry: true; reason: string }> {
  let timedOut = false;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const res = await fetch(p.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...p.headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500) {
        return { retry: true, reason: `${p.name} ${res.status}` };
      }
      const text = await res.text().catch(() => "");
      return runnerError(`Runner error ${res.status}: ${text.slice(0, 200)}`);
    }

    const j = (await res.json()) as Judge0Response;
    return formatJudge0(j);
  } catch {
    return { retry: true, reason: timedOut ? `${p.name} timed out` : `${p.name} unreachable or returned a bad response` };
  } finally {
    clearTimeout(timeout);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
void sleep;

// Failed passes rotate the cluster order so a retry leads with a different runner.
let clusterOffset = 0;

export const runCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const i = input as RunInput;
    if (!i || typeof i.language_id !== "number" || typeof i.source_code !== "string") {
      throw new Error("Invalid input");
    }
    if (i.source_code.length > 100_000) throw new Error("Code too long");
    return {
      language_id: i.language_id,
      source_code: i.source_code,
      stdin: typeof i.stdin === "string" ? i.stdin : "",
    };
  })
  .handler(async ({ data, context }) => {
    const inputKey = JSON.stringify([context.userId, data.language_id, data.source_code, data.stdin]);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inputKey));
    const cacheKey = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const now = Date.now();
    for (const [key, entry] of runCache) {
      if (entry.expiresAt <= now) runCache.delete(key);
    }
    const cached = runCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return { ...cached.result };

    const key = process.env.RAPIDAPI_JUDGE0_KEY;

    const providers: Provider[] = [];
    // 1) RapidAPI Judge0 CE (when a key is configured)
    if (key) {
      providers.push({
        name: "rapidapi",
        kind: "judge0",
        url: "https://judge0-ce.p.rapidapi.com/submissions?base64_encoded=true&wait=true&fields=*",
        headers: {
          "x-rapidapi-key": key,
          "x-rapidapi-host": "judge0-ce.p.rapidapi.com",
        },
        timeoutMs: PROVIDER_TIMEOUT_MS,
      });
    }
    // 2) Public Judge0 CE instance (no key required)
    providers.push({
      name: "ce.judge0",
      kind: "judge0",
      url: "https://ce.judge0.com/submissions?base64_encoded=true&wait=true&fields=*",
      headers: {},
      timeoutMs: PROVIDER_TIMEOUT_MS,
    });
    // 3) Compiler Explorer (no key required, 8 of 9 languages)
    if (GODBOLT_LANGS[data.language_id]) {
      providers.push({
        name: "compiler-explorer",
        kind: "godbolt",
        url: "https://godbolt.org/api",
        headers: { Accept: "application/json" },
        timeoutMs: Number.MAX_SAFE_INTEGER, // gets whatever time is left in the budget
      });
    }

    const judge0Body = {
      language_id: data.language_id,
      source_code: b64(data.source_code),
      stdin: b64(data.stdin),
    };

    const reasons: string[] = [];
    const runStartedAt = Date.now();
    const ordered =
      providers.length > 1
        ? Array.from({ length: providers.length }, (_, i) => providers[(i + clusterOffset) % providers.length])
        : providers;

    for (const p of ordered) {
      const remainingMs = TOTAL_RUN_TIMEOUT_MS - (Date.now() - runStartedAt);
      if (remainingMs <= 0) {
        reasons.push(`${p.name} skipped (time budget exhausted)`);
        break;
      }
      const r = p.kind === "judge0"
        ? await tryProvider(p, judge0Body, Math.min(p.timeoutMs, remainingMs))
        : await tryGodbolt(p, data, remainingMs);
      if ("retry" in r) {
        reasons.push(r.reason);
        continue;
      }
      if (r.ok && r.statusId !== 1 && r.statusId !== 2) {
        if (runCache.size >= RUN_CACHE_MAX_ENTRIES) {
          const oldestKey = runCache.keys().next().value;
          if (oldestKey) runCache.delete(oldestKey);
        }
        runCache.set(cacheKey, { expiresAt: Date.now() + RUN_CACHE_TTL_MS, result: r });
      }
      return r;
    }

    if (providers.length > 1) clusterOffset = (clusterOffset + 1) % providers.length;

    if (reasons.length > 0 && reasons.every((reason) => /timed out|time budget exhausted/i.test(reason))) {
      return {
        ...runnerError("Execution timed out. The runner did not respond within the time limit. Please try again."),
        status: "Execution timed out",
      };
    }

    return runnerError(
      `Code runners are temporarily unavailable (${reasons.join(", ")}). Please retry in a moment.`,
    );
  });
