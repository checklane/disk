<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/checklane-logo-paper.svg">
    <img src=".github/assets/checklane-logo-ink.svg" alt="Checklane" width="240">
  </picture>
</p>

A GitHub Action that keeps folders between your jobs on [Checklane](https://checklane.sh) Linux x64 runners (`checklane-2vcpu`, `checklane-4vcpu` and so on). Each folder sits on an ext4 disk mounted in place when the job starts, so there is nothing to download, upload or unpack.

> **Preview:** Disks are switched on per organization. If your organization does not have them yet, the step warns and the job runs without the disk.

## Quick start

Put the disk step before the step that fills the directory. The next job in your repository that uses the same key starts with what the last saved job left there.

```yaml
jobs:
  build:
    runs-on: checklane-4vcpu
    steps:
      - uses: actions/checkout@v5
      - uses: checklane/disk@v1
        with:
          key: go-build
          path: ~/.cache/go-build
      - run: go build ./...
```

A new key starts with an empty disk. Your build fills it as usual.

## Why a disk instead of actions/cache?

With `actions/cache`, your job downloads and unpacks an archive, then uploads one when it saves. With a disk, the directory is mounted straight at the path your tools already use. There is nothing to download, upload or unpack. Linux file permissions, links and owners stay intact because it is an ordinary ext4 filesystem.

Disk storage is billed separately from runner minutes. See [Limits](#limits) for pricing and retention.

## How it works

1. The action's main step asks the Checklane runner for your repository's disk named by `key`.
2. The runner mounts the disk at `path`. Later steps read and write that directory as usual.
3. After your job's steps, the action's post step unmounts the disk. The runner also unmounts every disk when the job ends.
4. If the job passed and may save, Checklane keeps what the disk holds for later jobs in the repository that use the same key.

### What saves

A job saves its disk when it passes on any branch in a run started by `push`, `pull_request`, `merge_group`, `schedule` or `workflow_dispatch`. A failed or cancelled job saves nothing.

Pull requests from forks never save. Runs started by `pull_request_target`, `issue_comment` or `workflow_run` never save either, because they can run a fork's code. Those jobs still start with the disk's contents.

Because any branch saves by default, everyone who can push a branch can change what later jobs start with, including jobs on the default branch. If you want to prevent that, an admin can change **Saved by** from **Any branch** to **Only the default branch** per repository on the [Caching page](https://checklane.sh/caching) under the **Disks** tab. With **Only the default branch**, only `push`, `schedule` and manual (`workflow_dispatch`) runs on the default branch save.

### Overlapping jobs

When jobs with the same key run at the same time, each gets its own copy of the disk as last saved when it started. They do not see each other's writes. The first job to finish saves; any job that started before that save has its changes dropped instead of replacing it, so the next job starts from what was saved. Changes from two jobs are never merged. To pick which job saves, give the other jobs `commit: false`.

### Where the disk lives

Each disk sits on one Checklane server. A job on another server still gets it right away: it reads the files it needs from the original server while the rest copies in the background. When that job saves, the disk moves to its server. There is nothing to configure, though the first reads on another server can be slower.

## Inputs

`key` and `path` are required.

- **`key`**: Names the disk within your repository. Up to 128 characters on one line. Jobs that use the same key get the same disk.
- **`path`**: The directory where the disk is mounted. Use an absolute path, `~` for the runner's home directory, or a path relative to the workspace. To keep several directories on one disk, list up to 16 of them, one per line.
- **`commit`**: When the job's changes to the disk are saved for later jobs. All options apply only after a job that passes and may save (see [What saves](#what-saves)).
  - `true` (default): always save changes.
  - `false`: never save changes. The job reads the disk and its writes are dropped. Use it for jobs that share a key with the job that fills the disk so they do not replace what it left.
  - `on-change`: save only when the job wrote to the disk.
  - `if-missing`: save only when the disk started empty, so the first job fills it and later jobs only read it.

The directory is created if it does not exist. **Anything already at `path` is hidden while the disk is mounted.** Mount the disk before installing dependencies or building.

## Good uses

Use disks for dependencies and build caches your tools can recreate. Directories that belong together, like a tool's cache and its downloads, can share one disk and one step. You can mount up to **4 disks in one job**, each with as many as 16 directories.

These snippets go under `steps:` in a job running on Checklane, after checkout and any steps that set up your tools. Use the snippets that fit your project.

### Go build cache and modules

Mount both directories before running Go. They share one disk.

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

Keep the local build cache between jobs. This example uses pnpm to run Turbo.

```yaml
- uses: checklane/disk@v1
  with:
    key: turbo
    path: .turbo
- run: pnpm install --frozen-lockfile
- run: pnpm exec turbo run build
```

### Next.js

Mount the build cache before building your app. For an app in a subdirectory, adjust `path` to point to that app's `.next/cache` directory.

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

Keep Gradle's caches between jobs. The build command below also enables Gradle's build cache.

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

`key`, `path` and `commit` mean the same thing. Drop `job-status`. Several `stickydisk` steps can become one `checklane/disk@v1` step with multiple directories in `path`.

## Limits

- **Linux x64 runners only.** Works on `checklane-2vcpu`, `checklane-4vcpu` and other Checklane Linux x64 runners.
- **4 disks per job.** A fifth `checklane/disk` step in the same job warns and does nothing. One disk holds up to 16 folders. Keys can be up to 128 characters on one line.
- **$0.35 per GiB a month** for what the disks hold, measured every hour and paid from credit. Free minutes do not pay for disk storage. Without credit, the job runs without its disks and the step says so.
- **25 GiB per repository by default.** All disks of a repository count toward one limit. An admin can raise it up to 500 GiB on the [Caching page](https://checklane.sh/caching). At the limit, **Keep going** (default) removes the disks used longest ago; **Stop** keeps what is there and saves no more.
- **7-day retention.** A disk that no job used for 7 days is deleted.
- **What saves.** Passed jobs on any branch save in `push`, `pull_request`, `merge_group`, `schedule` and `workflow_dispatch` runs. Failed or cancelled jobs never save. Pull requests from forks and runs started by `pull_request_target`, `issue_comment` or `workflow_run` never save either, though they still start with the disk's contents. An admin can limit a repository to **Only the default branch** under **Saved by** on the Caching page.
- **First to finish saves.** Overlapping jobs with the same key each start with their own copy of the last saved disk. The first to finish saves; jobs that started before that save have their changes dropped. Changes are never merged.
- **Not a backup.** Each disk is on one Checklane server and can be lost with it. If that happens, the next job starts with an empty disk. Keep only what your tools can make again.
- **Not in container jobs.** A job with `container:` runs its steps inside the container, where disks cannot be mounted.

## See your disks

Open the **Disks** tab on the [Caching page](https://checklane.sh/caching) of your Checklane dashboard to see every disk a repository has, what it holds and what it costs. Admins can also set the repository's storage limit and **Saved by** rule there.

## Off Checklane

On other runners, the action prints a warning and does nothing. Your workflow keeps running without the disk.

If a disk cannot be mounted on Checklane, the action also warns and your job runs without it. If unmounting fails, it warns and the runner unmounts the disk when the job ends. **The action never fails your job.**

## FAQ

### What happens on pull requests, including forks?

Pull requests from branches inside the repository save their changes when the job passes, unless an admin sets **Saved by** to **Only the default branch**. Pull requests from forks still start with the disk's contents. Their changes are never saved.

### What if two jobs use the same key at once?

Each job gets its own copy of the disk as last saved when it started. They do not see each other's writes. The first job to finish saves. Any job that started before that save has its changes dropped. Changes are never merged. To pick which job saves, give the other jobs `commit: false`.

### What if my job fails or is cancelled?

Nothing is saved. Only passed jobs in runs that may save update the disk for later jobs.

### How do I start fresh?

Use a new key, such as `go-build-v2`. A new key starts with an empty disk.

### Do I need a separate save step?

No. Your tools write straight to the mounted directory. The action's post step unmounts it. Checklane saves the disk if the job passes and may save.

## Development

See [AGENTS.md](AGENTS.md) for how the action works, local commands and contribution rules.

## License

[MIT](LICENSE)
