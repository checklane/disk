// Mounts the repository's disk of the key at each of its paths. Nothing here
// fails the job: without the disk, the job runs as it would without this
// step.

import {
  ask,
  container,
  endpoint,
  explain,
  input,
  lines,
  notice,
  onChecklane,
  reason,
  resolve,
  saveState,
  warning,
} from "./lib.ts";
import { commitModes } from "./lib.ts";
import type { Env, MountAnswer } from "./lib.ts";

export async function mount(env: Env): Promise<void> {
  const key = input(env, "key");
  const given = lines(env, "path");
  if (!key || given.length === 0) {
    warning("checklane/disk requires both key and path. Continuing without the disk.");
    return;
  }
  if (/[\r\n]/.test(key)) {
    warning("checklane/disk requires a single-line key. Continuing without the disk.");
    return;
  }
  const commit = input(env, "commit") || "true";
  if (!commitModes.includes(commit)) {
    warning(
      `checklane/disk: invalid commit value "${commit}" (expected true, false, on-change or if-missing). Continuing without the disk.`,
    );
    return;
  }

  const disks = endpoint(env);
  if (!disks) {
    warning(
      onChecklane(env)
        ? `Disk ${key} wasn’t mounted, so the job will continue without it: ${
            container.inside()
              ? "jobs with container: can’t mount disks. Remove container: or start the container in a step instead"
              : "this Checklane runner doesn’t support disks"
          }`
        : "checklane/disk skipped: this job isn’t running on Checklane.",
    );
    return;
  }

  // A machine from before several paths reads path alone.
  const at = [...new Set(given.map((one) => resolve(env, one)))];
  let answer: MountAnswer;
  try {
    answer = await ask<MountAnswer>(disks, "/mount", { key, path: at[0], paths: at, commit });
  } catch (error) {
    warning(
      `Disk ${key} wasn’t mounted, so the job will continue without it: ${explain(reason(error))}`,
    );
    return;
  }
  if (!answer.mounted) {
    warning(
      `Disk ${key} wasn’t mounted, so the job will continue without it: ${explain(answer.skipped || "no reason given")}`,
    );
    return;
  }

  saveState(env, "key", key);
  const mounted = answer.paths ?? [at[0]];
  notice(
    answer.restored
      ? `Disk ${key} mounted at ${mounted.join(", ")}, restored from a previous job`
      : `Disk ${key} mounted at ${mounted.join(", ")}, empty`,
  );
  if (commit !== "true" && answer.commit === undefined) {
    warning(
      `Disk ${key} will be saved after a passed job regardless of commit: this Checklane runner doesn’t support commit yet`,
    );
  }
  const left = at.filter((one) => !mounted.includes(one));
  if (left.length > 0) {
    warning(
      `Disk ${key} wasn’t mounted at ${left.join(", ")}: this Checklane runner only supports one path per disk. The job will continue without it there.`,
    );
  }
}
