import type { GithubProfile, GithubRepo, RepoDetail } from "./github.types";

const API = "https://api.github.com";
const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

async function githubGet<T>(path: string): Promise<T | null> {
  const response = await fetch(`${API}${path}`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) return null;
  return (await response.json()) as T;
}

export async function fetchGithubProfile(username: string): Promise<GithubProfile> {
  if (!USERNAME_RE.test(username)) throw new Error("Enter a valid GitHub username.");
  const profile = await githubGet<Record<string, unknown>>(`/users/${encodeURIComponent(username)}`);
  if (!profile) throw new Error("GitHub user not found (or rate limit reached). Check the username and try again.");

  return {
    login: String(profile["login"] ?? username),
    name: typeof profile["name"] === "string" ? profile["name"] : null,
    avatar_url: typeof profile["avatar_url"] === "string" ? profile["avatar_url"] : null,
    bio: typeof profile["bio"] === "string" ? profile["bio"] : null,
    public_repos: Number(profile["public_repos"] ?? 0),
    followers: Number(profile["followers"] ?? 0),
    following: Number(profile["following"] ?? 0),
    html_url: String(profile["html_url"] ?? `https://github.com/${username}`),
  };
}

function mapRepo(value: unknown): GithubRepo {
  const repo = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const licenseValue = repo["license"];
  const license = licenseValue && typeof licenseValue === "object"
    ? (licenseValue as { spdx_id?: string; name?: string })
    : null;
  const topicsValue = repo["topics"];

  return {
    id: Number(repo["id"] ?? 0),
    name: String(repo["name"] ?? ""),
    full_name: String(repo["full_name"] ?? ""),
    description: typeof repo["description"] === "string" ? repo["description"] : null,
    html_url: String(repo["html_url"] ?? ""),
    language: typeof repo["language"] === "string" ? repo["language"] : null,
    stargazers_count: Number(repo["stargazers_count"] ?? 0),
    forks_count: Number(repo["forks_count"] ?? 0),
    open_issues_count: Number(repo["open_issues_count"] ?? 0),
    topics: Array.isArray(topicsValue) ? topicsValue.filter((topic): topic is string => typeof topic === "string") : [],
    license: license?.spdx_id ?? license?.name ?? null,
    fork: Boolean(repo["fork"]),
    archived: Boolean(repo["archived"]),
    size: Number(repo["size"] ?? 0),
    default_branch: String(repo["default_branch"] ?? "main"),
    created_at: String(repo["created_at"] ?? ""),
    updated_at: String(repo["updated_at"] ?? ""),
    pushed_at: String(repo["pushed_at"] ?? ""),
  };
}

export async function fetchGithubRepos(username: string): Promise<GithubRepo[]> {
  if (!USERNAME_RE.test(username)) throw new Error("Enter a valid GitHub username.");

  const response = await githubGet<unknown>(
    `/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`,
  );

  if (!response) throw new Error("Could not load repositories. Check the username or try again later.");
  if (!Array.isArray(response)) throw new Error("Could not load repositories. Please try again.");
  return response.map(mapRepo);
}

function decodeReadme(content: string): string {
  const binary = atob(content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes).slice(0, 6000);
}

export async function fetchRepoDetail(owner: string, repo: string): Promise<RepoDetail> {
  if (!USERNAME_RE.test(owner) || !REPO_RE.test(repo) || repo === "." || repo === "..") {
    throw new Error("Invalid repository.");
  }

  const ownerPath = encodeURIComponent(owner);
  const repoPath = encodeURIComponent(repo);
  const base = `/repos/${ownerPath}/${repoPath}`;
  const raw = await githubGet<Record<string, unknown>>(base);
  if (!raw) throw new Error("Repository not found or GitHub rate limit reached.");
  const mapped = mapRepo(raw);

  const [languagesRaw, readmeRaw, treeRaw, commitsRaw] = await Promise.all([
    githubGet<Record<string, number>>(`${base}/languages`),
    githubGet<{ content?: string; encoding?: string }>(`${base}/readme`),
    githubGet<{ tree?: Array<{ path: string; type: string }> }>(
      `${base}/git/trees/${encodeURIComponent(mapped.default_branch)}?recursive=0`,
    ),
    githubGet<Array<unknown>>(`${base}/commits?per_page=30`),
  ]);

  let readme = "";
  if (readmeRaw?.content && readmeRaw.encoding === "base64") {
    try {
      readme = decodeReadme(readmeRaw.content);
    } catch {
      readme = "";
    }
  }

  const languages = Object.entries(languagesRaw ?? {})
    .map(([name, bytes]) => ({ name, bytes: Number(bytes) }))
    .sort((a, b) => b.bytes - a.bytes);
  const files = (treeRaw?.tree ?? []).map((file) => file.path).slice(0, 60);

  return {
    repo: mapped,
    languages,
    readme,
    hasReadme: readme.trim().length > 0,
    hasLicense: Boolean(mapped.license),
    hasDescription: Boolean(mapped.description && mapped.description.trim().length > 10),
    hasTopics: mapped.topics.length > 0,
    files,
    recentCommits: Array.isArray(commitsRaw) ? commitsRaw.length : 0,
  };
}