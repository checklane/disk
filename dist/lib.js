// What the main and post steps share. No dependencies: the runner's Node has
// fetch, and workflow commands are lines on stdout.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
/** The commit input's values: when what the job leaves on the disk is kept. */
export const commitModes = ["true", "false", "on-change", "if-missing"];
// requestTimeout bounds a request to the disk endpoint: putting a disk in
// place takes seconds.
const requestTimeout = 5 * 60 * 1000;
/** Where the step's lines go: the job's log. Tests replace write. */
export const out = {
    write(line) {
        process.stdout.write(line);
    },
};
// escape makes text safe in a workflow command.
function escape(text) {
    return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}
export function notice(message) {
    out.write(`::notice::${escape(message)}\n`);
}
export function warning(message) {
    out.write(`::warning::${escape(message)}\n`);
}
/** Reads an action input as the runner passes it. */
export function input(env, name) {
    return (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
}
/** Reads an input of one value a line, without the empty lines. */
export function lines(env, name) {
    return input(env, name)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "");
}
/** Makes the path absolute: ~ is the home directory, a relative path is relative to the workspace. */
export function resolve(env, given) {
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
export function saveState(env, name, value) {
    if (env.GITHUB_STATE) {
        fs.appendFileSync(env.GITHUB_STATE, `${name}=${value}${os.EOL}`);
    }
}
/** Whether the job runs on a Checklane machine: Checklane names its runners checklane-<job>. */
export function onChecklane(env) {
    return (env.RUNNER_NAME ?? "").startsWith("checklane-");
}
/** The machine's disk endpoint, or null when it offers none. */
export function endpoint(env) {
    const url = env.CHECKLANE_DISK_URL;
    const token = env.CHECKLANE_DISK_TOKEN;
    if (!url || !token) {
        return null;
    }
    return { url: url.replace(/\/+$/, ""), token };
}
/** Posts body to a route of the endpoint and answers its JSON. */
export async function ask(disks, route, body) {
    const response = await fetch(disks.url + route, {
        method: "POST",
        headers: { authorization: `Bearer ${disks.token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(requestTimeout),
    });
    if (!response.ok) {
        throw new Error(`the machine answered ${response.status}: ${(await response.text()).trim()}`);
    }
    return (await response.json());
}
/** The message of whatever was thrown. */
export function reason(error) {
    return error instanceof Error ? error.message : String(error);
}
// advice is what the reader can do about a disk that isn't mounted, by what
// the machine said. What isn't here is said as given.
const advice = [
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
export function explain(said) {
    const known = advice.find(([pattern]) => pattern.test(said));
    return known ? `${said.replace(/[.\s]+$/, "")}. ${known[1]}` : said;
}
/** Whether the job's steps run in a container (container:), where a disk can't be mounted. Tests replace inside. */
export const container = {
    inside() {
        return fs.existsSync("/.dockerenv");
    },
};
