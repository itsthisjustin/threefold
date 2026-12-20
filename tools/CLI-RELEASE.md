# Releasing the ThreeFold CLI and SDK

Push to `release`. The [release workflow](../.github/workflows/release-cli.yml) checks the SDK, installs the npm archive in a temporary prefix and playtests a fresh project before publishing. The job summary shows the version, revision and SHA-256. Pushes to other branches and pull requests cannot publish.

## Version selection

- A higher version in `package.json` and `package-lock.json` requests that release. Bump these together for a new minor or major line.
- Otherwise CI first packs at the [public version](https://threefold.build/downloads/threefold.json). If the tar contents changed, CI increments the patch in the archive's package and shrinkwrap files. Differences in gzip compression across machines reuse the original verified download. The source version is the minimum, so the live CLI may have a newer patch.
- The workflow never writes to Git. Each released URL stays immutable for pinned games. Use `threefold update --check` to inspect a game, `threefold update --project` to update that game's npm dependency and lock, or `threefold update --global` for a standalone CLI.

## Test the candidate locally

Use a configured SDK checkout with a working `bin/threefold doctor`. This produces the candidate in an empty temporary folder and leaves the website unchanged.

```sh
bin/threefold test
release_dir="$(mktemp -d)"
node tools/release-cli.mjs prepare "$release_dir"
bash tools/check-cli-package.sh "$release_dir"
```

## Publication and recovery

The publish job checks the current branch tip, verifies the downloaded artifact and requests a short-lived GitHub OIDC token for a new version and its exact SHA-256. If the tested archive is already live, the job verifies the public metadata and download without requesting a token or uploading the file. The [site Worker](https://github.com/itsthisjustin/threefold-site/blob/release/worker/cli-release.mjs) checks the repository, branch, workflow path, push event and revision. The publisher needs read access to the repo and `id-token: write`. No npm publish token or Cloudflare account key is needed.

The Worker stores the archive under `cli/packages/`, verifies it by reading it back, then conditionally replaces `cli/stable.json` in R2. The job checks the public metadata, redirect and downloaded bytes. The Mac application's signed feed is independent. Its private CLI remains pinned to the version tested with that editor build.

If a build or pre-publication check fails, the previous download stays live. Re-run a transient failure on the current tip. If a post-publication check fails, first compare the [live checksum](https://threefold.build/downloads/threefold.json) with the summary or artifact. A retry can verify an existing identical archive. To undo a faulty release, revert the SDK change and push a new patch. Never replace a published tarball. Coordinate workflow path changes with the site Worker’s identity check.
