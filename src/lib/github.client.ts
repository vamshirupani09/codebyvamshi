import type { GithubRepo } from "./github.functions";

const API = "https://api.github.com";
const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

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

  const response = await fetch(
    `${API}/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`,
    { headers: { Accept: "application/vnd.github+json" } },
  );

  if (response.status === 404) throw new Error("GitHub user not found. Check the connected username.");
  if (!response.ok) throw new Error("Could not load repositories. GitHub may be temporarily unavailable.");

  const result: unknown = await response.json();
  if (!Array.isArray(result)) throw new Error("Could not load repositories. Please try again.");
  return result.map(mapRepo);
}