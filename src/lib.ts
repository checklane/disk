// What the main and post steps share. No dependencies: the runner's Node has
// fetch, and workflow commands are lines on stdout.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type Env = Record<string, string | undefined>;

/** The machine's disk endpoint, when the job runs on Checklane. */
export type Endpoint = { url: string; token: string };

/** paths are where the disk is mounted; a machine that mounts a disk at one path only leaves them out. */
/** commit is the commit input as the machine read it; a machine that keeps every disk leaves it out. */
export type MountAnswer = {
  mounted: boolean;
  restored: boolean;
  paths?: string[];
  commit?: string;
  skipped?: string;
};

/** The commit input's values: when what the job leaves on the disk is kept. */
export const commitModes = ["true", "false", "on-change", "if-missing"];
export type UnmountAnswer = { unmounted: boolean; skipped?: string };

// requestTimeout bounds a request to the disk endpoint: putting a disk in
// place takes seconds.
const requestTimeout = 5 * 60 * 1000;

/** Where the step's lines go: the job's log. Tests replace write. */
export const out = {
  write(line: string): void {
    process.stdout.write(line);
  },
};

// escape makes text safe in a workflow command.
function escape(text: string): string {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

export function notice(message: string): void {
  out.write(`::notice::${escape(message)}\n`);
}

export function warning(message: string): void {
  out.write(`::warning::${escape(message)}\n`);
}

/** Reads an action input as the runner passes it. */
export function input(env: Env, name: string): string {
  return (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
}

/** Reads an input of one value a line, without the empty lines. */
export function lines(env: Env, name: string): string[] {
  return input(env, name)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** Makes the path absolute: ~ is the home directory, a relative path is relative to the workspace. */
export function resolve(env: Env, given: string): string {
  const home = env.HOME || os.homedir();
  if (given === "~") {
    return home;
  }
  if (given.startsWith("~/")) {
    return path.join(home, given.slice(2));
  }

  return path.resolve(env.GITHUB_WORKSPACE || process.cwd(), given);
}

/** Keeps a value for the post step, which reads it as STATE_<name>. */
export function saveState(env: Env, name: string, value: string): void {
  if (env.GITHUB_STATE) {
    fs.appendFileSync(env.GITHUB_STATE, `${name}=${value}${os.EOL}`);
  }
}

/** Whether the job runs on a Checklane machine: Checklane names its runners checklane-<job>. */
export function onChecklane(env: Env): boolean {
  return (env.RUNNER_NAME ?? "").startsWith("checklane-");
}

/** The machine's disk endpoint, or null when it offers none. */
export function endpoint(env: Env): Endpoint | null {
  const url = env.CHECKLANE_DISK_URL;
  const token = env.CHECKLANE_DISK_TOKEN;
  if (!url || !token) {
    return null;
  }

  return { url: url.replace(/\/+$/, ""), token };
}

/** Posts body to a route of the endpoint and answers its JSON. */
export async function ask<T>(disks: Endpoint, route: string, body: unknown): Promise<T> {
  const response = await fetch(disks.url + route, {
    method: "POST",
    headers: { authorization: `Bearer ${disks.token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(requestTimeout),
  });
  if (!response.ok) {
    throw new Error(`the machine answered ${response.status}: ${(await response.text()).trim()}`);
  }

  return (await response.json()) as T;
}

/** The message of whatever was thrown. */
export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// advice is what the reader can do about a disk that isn't mounted, by what
// the machine said. What isn't here is said as given.
const advice: [RegExp, string][] = [
  [/paid from credit/, "Buy credit at https://checklane.sh/usage/billing."],
  [/billing account is locked/, "Check https://checklane.sh/usage/billing for details."],
  [/coming soon/, "Your organization isn’t in the disks preview yet."],
  [
    /at most \d+ disks/,
    "One disk holds up to 16 folders. List them under path in one step instead of adding another checklane/disk step.",
  ],
  [
    /already mounted/,
    "An earlier step in this job already uses this key. List all its folders under path in one step.",
  ],
  [/at up to \d+ paths/, "Mount a parent folder that covers several of them instead."],
  [
    /did not answer|could not be (put in place|mounted)|the machine answered|fetch failed/,
    "This is a problem on Checklane’s side, not in your workflow. The next job will try again.",
  ],
];

/** Why a disk isn't mounted, as the machine said it, and what to do about it. */
export function explain(said: string): string {
  const known = advice.find(([pattern]) => pattern.test(said));

  return known ? `${said.replace(/[.\s]+$/, "")}. ${known[1]}` : said;
}

/** Whether the job's steps run in a container (container:), where a disk can't be mounted. Tests replace inside. */
export const container = {
  inside(): boolean {
    return fs.existsSync("/.dockerenv");
  },
};
