import { afterEach, describe, expect, test } from "bun:test";
import { fetchGithubProfile, fetchGithubRepos, fetchRepoDetail } from "../lib/github.client.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("fetchGithubRepos", () => {
  test("loads and maps public repositories from GitHub without a server proxy", async () => {
    let requestUrl = "";
    globalThis.fetch = async (input) => {
      requestUrl = String(input);
      return new Response(
        JSON.stringify([{ id: 7, name: "demo", full_name: "learner/demo", topics: ["typescript"] }]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const repos = await fetchGithubRepos("learner");
    expect(requestUrl).toBe("https://api.github.com/users/learner/repos?per_page=100&sort=updated");
    expect(repos[0]?.full_name).toBe("learner/demo");
    expect(repos[0]?.topics).toEqual(["typescript"]);
  });

  test("rejects malformed usernames before making a request", async () => {
    let requested = false;
    globalThis.fetch = async () => {
      requested = true;
      return new Response("[]", { status: 200 });
    };

    await expect(fetchGithubRepos("../other")).rejects.toThrow("Enter a valid GitHub username.");
    expect(requested).toBe(false);
  });

  test("loads profile data directly from the public GitHub API", async () => {
    let requestUrl = "";
    globalThis.fetch = async (input) => {
      requestUrl = String(input);
      return new Response(JSON.stringify({ login: "learner", public_repos: 2, followers: 5 }), { status: 200 });
    };

    const profile = await fetchGithubProfile("learner");
    expect(requestUrl).toBe("https://api.github.com/users/learner");
    expect(profile.public_repos).toBe(2);
    expect(profile.followers).toBe(5);
  });

  test("loads repository review details directly without a server proxy", async () => {
    const urls = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/languages")) return new Response(JSON.stringify({ TypeScript: 128 }), { status: 200 });
      if (url.endsWith("/readme")) return new Response(JSON.stringify({ content: "IyBEZW1v", encoding: "base64" }), { status: 200 });
      if (url.includes("/git/trees/")) return new Response(JSON.stringify({ tree: [{ path: "README.md", type: "blob" }] }), { status: 200 });
      if (url.endsWith("/commits?per_page=30")) return new Response(JSON.stringify([{}, {}]), { status: 200 });
      return new Response(JSON.stringify({ id: 8, name: "demo", full_name: "learner/demo", default_branch: "main" }), { status: 200 });
    };

    const detail = await fetchRepoDetail("learner", "demo");
    expect(urls).toHaveLength(5);
    expect(urls.every((url) => url.startsWith("https://api.github.com/"))).toBe(true);
    expect(detail.readme).toBe("# Demo");
    expect(detail.files).toEqual(["README.md"]);
    expect(detail.recentCommits).toBe(2);
  });
});