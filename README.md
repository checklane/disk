<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/checklane-logo-paper.svg">
    <img src=".github/assets/checklane-logo-ink.svg" alt="Checklane" width="240">
  </picture>
</p>

A GitHub Action that keeps folders between jobs on [Checklane](https://checklane.sh) Linux x64 runners (`checklane-2vcpu`, `checklane-4vcpu` and so on). Each folder sits on an ext4 disk mounted in place when the job starts, with nothing to download, upload or unpack.

> **Preview:** Disks are in preview and switched on per organization. If your organization doesn't have them yet, the step warns and the job runs without the disk.

## Quick start

Add `checklane/disk@v1` before the step that fills the directory. The next job in your repository that uses the same key starts with what the last job to save left there.

```yaml
jobs:
  build:
    runs-on: checklane-4vcpu
    steps:
      - uses: actions/checkout@v7
      - uses: checklane/disk@v1
        with:
          key: go-build
          path: ~/.cache/go-build
      - run: go build ./...
```

A new key starts with an empty disk. Your build fills it as usual.

## Why a disk instead of actions/cache?

With `actions/cache`, your job downloads and unpacks an archive, then uploads one when it saves. A Checklane disk mounts as an ext4 filesystem straight at the path your tools already use, so large caches start ready and Linux file permissions, links and owners stay intact.

Disk storage is billed separately from runner minutes. See [Limits](#limits) for pricing and retention.

## How it works

1. The action's main step asks the Checklane runner for your repository's disk named by `key`.
2. The runner mounts the disk at `path`. Later steps read and write that directory as usual.
3. After your job's steps finish, the post step unmounts the disk. The runner also unmounts every disk when the job ends.
4. If the job passed and is allowed to save, Checklane keeps the disk's contents for later jobs in the repository that use the same key.

### What saves

A job saves its disk when it passes on any branch in a run started by `push`, `pull_request`, `merge_group`, `schedule` or `workflow_dispatch`. Failed and cancelled jobs save nothing.

Pull requests from forks never save. Runs started by `pull_request_target`, `issue_comment` or `workflow_run` never save either, because they can run a fork's code. All of these jobs still start with the disk's contents.

Because any branch saves by default, anyone who can push a branch can change what later jobs start with, including jobs on the default branch. To restrict saving, an admin can change **Saved by** from **Any branch** to **Only the default branch** per repository on the [Caching page](https://checklane.sh/caching) under the **Disks** tab. Then only `push`, `schedule` and `workflow_dispatch` runs on the default branch save.

### Overlapping jobs

When jobs with the same key overlap, each works on its own copy of the disk as last saved when it started. They don't see each other's writes. The last job to finish wins: its save replaces the ones before. Changes are never merged. To keep a job from replacing what is on the disk, set `commit: false`.

### Where the disk lives

Each disk lives on one Checklane server and isn't a backup. If that server is lost, the next job starts with an empty disk, so keep only files your tools can recreate.

A job on another server still gets the disk right away: it reads the files it needs from the original server while the rest copies in the background. When that job saves, the disk moves to its server. The first reads across servers can be slower.

## Inputs

`key` and `path` are required.

- **`key`**: Names the disk within your repository (1 to 128 characters on one line). Jobs in the repository that use the same key share the same disk. Don't reuse a `cache-key` from [`checklane/setup-docker-builder`](https://github.com/checklane/setup-docker-builder): it names the same disk.
- **`path`**: Directory where the disk is mounted. Use an absolute path, `~` for the runner's home directory, or a path relative to the workspace. To keep several directories on one disk, list up to 16 of them, one per line.
- **`commit`**: Controls when changes are saved, as long as the job passes and is allowed to save (see [What saves](#what-saves)).
  - `true` (default): always save changes.
  - `false`: never save changes. The job reads the disk and its writes are dropped. Use this on jobs that share a key with the job that fills the disk.
  - `on-change`: save only when the job wrote to the disk.
  - `if-missing`: save only when the disk started empty and no other job saved it in the meantime. The first job to save fills it. Later jobs read the disk and their writes are dropped.

Missing directories are created for you. **Anything already at `path` is hidden while the disk is mounted.** Mount the disk before installing dependencies or building.

## Good uses

Use disks for dependencies and build caches your tools can recreate. Related directories, like a tool's cache and downloads, can share one disk in a single step.

For Docker image layers and BuildKit cache mounts, use [`checklane/setup-docker-builder`](https://github.com/checklane/setup-docker-builder) instead of `checklane/disk`.

Add these snippets under `steps:` after checkout and any tool setup steps on a Checklane runner.

### Go build cache and modules

Mount both directories on one disk before running Go.

```yaml
- uses: checklane/disk@v1
  with:
    key: go
    path: |
      ~/.cache/go-build
      ~/go/pkg/mod
- run: go build ./...
```

### Turborepo

Keep the local build cache between jobs.

```yaml
- uses: checklane/disk@v1
  with:
    key: turbo
    path: .turbo
- run: pnpm install --frozen-lockfile
- run: pnpm exec turbo run build
```

### Next.js

Mount `.next/cache` before building. For an app in a subdirectory, point `path` at that app's `.next/cache`.

```yaml
- uses: checklane/disk@v1
  with:
    key: next-build
    path: .next/cache
- run: pnpm install --frozen-lockfile
- run: pnpm exec next build
```

### Rust target directory

Keep compiled build outputs in `target`.

```yaml
- uses: checklane/disk@v1
  with:
    key: rust-target
    path: target
- run: cargo build --locked
```

### Gradle

Keep Gradle's caches between jobs. `--build-cache` enables Gradle's build cache.

```yaml
- uses: checklane/disk@v1
  with:
    key: gradle
    path: ~/.gradle/caches
- run: ./gradlew build --build-cache
```

### pnpm store

Point pnpm at the mounted store when installing dependencies.

```yaml
- uses: checklane/disk@v1
  with:
    key: pnpm-store
    path: ~/.local/share/pnpm/store
- run: pnpm install --frozen-lockfile --store-dir ~/.local/share/pnpm/store
```

## Switching from useblacksmith/stickydisk

`key`, `path` and `commit` work the same way. Remove `job-status`. Several `stickydisk` steps can become one `checklane/disk@v1` step with multiple directories under `path`.

## Limits

- **Linux x64 runners only.** Works on `checklane-2vcpu`, `checklane-4vcpu` and other Checklane Linux x64 runners.
- **Not in container jobs.** A job with `container:` runs its steps inside the container, where disks can't be mounted.
- **4 disks per job.** Shared with `checklane/setup-docker-builder`. Once a job mounts 4 disks, another `checklane/disk` step warns and does nothing. Each disk holds up to 16 folders. Keys are 1 to 128 characters on one line.
- **$0.35 per GiB a month** from the first GiB, with no free allowance. Measured hourly and paid from credit (not free minutes). Without credit, the job runs without its disks and the step says so.
- **25 GiB per repository by default.** All disks in a repository share one limit. An admin can set it up to 500 GiB on the [Caching page](https://checklane.sh/caching). At the limit, **Keep going** (default) removes the disks used longest ago; **Stop** keeps what is there and saves no more.
- **7-day retention.** A disk no job has used for 7 days is deleted.
- **What saves.** Passed jobs on any branch save by default, except pull requests from forks and runs that can run a fork's code. Admins can limit saving to the default branch. See [What saves](#what-saves).
- **Last job to finish wins.** Overlapping jobs with the same key work on separate copies and never merge changes. See [Overlapping jobs](#overlapping-jobs).
- **Not a backup.** Each disk lives on one server and can be lost with it. See [Where the disk lives](#where-the-disk-lives).

## See your disks

Open the **Disks** tab on the [Caching page](https://checklane.sh/caching) of your Checklane dashboard to see every disk a repository has, what it holds and what it costs. Admins can also set the repository's storage limit and **Saved by** rule there.

## Off Checklane

On other runners, the action warns and does nothing. Your workflow keeps running without the disk.

If a disk can't be mounted on Checklane, the action also warns and your job runs without it. If unmounting fails, it warns and the runner unmounts the disk when the job ends. **The action never fails your job.**

## FAQ

### What happens on pull requests, including forks?

Pull requests from branches inside the repository save their changes when the job passes, unless an admin sets **Saved by** to **Only the default branch**. Pull requests from forks still start with the disk's contents. Their changes are never saved.

### What if two jobs use the same key at once?

Each job gets its own copy of the disk as last saved when it started. They do not see each other's writes. Every save replaces the one before it, so the next job starts from the latest save. Changes are never merged. To pick which job saves, give the other jobs `commit: false`.

### What if my job fails or is cancelled?

Nothing is saved. Only passed jobs that are allowed to save update the disk for later jobs.

### How do I start fresh?

Use a new key, such as `go-build-v2`. A new key starts with an empty disk.

### Do I need a separate save step?

No. Your tools write straight to the mounted directory. The post step unmounts it when the job ends. If the job passes and is allowed to save, Checklane keeps the disk.

## Development

See [AGENTS.md](AGENTS.md) for how the action works, local commands and contribution rules.

## License

[MIT](LICENSE)
