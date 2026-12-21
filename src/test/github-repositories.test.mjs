import { afterEach, describe, expect, test } from "bun:test";
import { fetchGithubRepos } from "../lib/github.client.ts";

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
});