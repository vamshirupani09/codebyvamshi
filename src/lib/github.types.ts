export type GithubProfile = {
  login: string;
  name: string | null;
  avatar_url: string | null;
  bio: string | null;
  public_repos: number;
  followers: number;
  following: number;
  html_url: string;
};

export type GithubRepo = {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  topics: string[];
  license: string | null;
  fork: boolean;
  archived: boolean;
  size: number;
  default_branch: string;
  created_at: string;
  updated_at: string;
  pushed_at: string;
};

export type RepoDetail = {
  repo: GithubRepo;
  languages: Array<{ name: string; bytes: number }>;
  readme: string;
  hasReadme: boolean;
  hasLicense: boolean;
  hasDescription: boolean;
  hasTopics: boolean;
  files: string[];
  recentCommits: number;
};