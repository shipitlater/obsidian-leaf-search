import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = resolve();

function runGit(fixturePath: string, args: string[]): string {
  return execFileSync("git", args, { cwd: fixturePath, encoding: "utf8" }).trim();
}

function withReleaseFixture(
  initialVersion: string,
  runTest: (fixturePath: string) => void
): void {
  const fixturePath = mkdtempSync(join(tmpdir(), "leaf-search-release-"));

  try {
    mkdirSync(join(fixturePath, "scripts"));
    const packageJsonPath = join(fixturePath, "package.json");
    const manifestPath = join(fixturePath, "manifest.json");
    const versionsPath = join(fixturePath, "versions.json");
    copyFileSync(join(projectRoot, "package.json"), packageJsonPath);
    copyFileSync(join(projectRoot, "manifest.json"), manifestPath);
    copyFileSync(join(projectRoot, "versions.json"), versionsPath);
    copyFileSync(
      join(projectRoot, "scripts", "version-bump.mjs"),
      join(fixturePath, "scripts", "version-bump.mjs")
    );

    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    packageJson.version = initialVersion;
    manifest.version = initialVersion;
    writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    writeFileSync(
      versionsPath,
      `${JSON.stringify({ [initialVersion]: manifest.minAppVersion }, null, "\t")}\n`
    );

    const npmrcPath = join(projectRoot, ".npmrc");
    if (existsSync(npmrcPath)) {
      copyFileSync(npmrcPath, join(fixturePath, ".npmrc"));
    }

    runGit(fixturePath, ["init", "--quiet"]);
    runGit(fixturePath, ["config", "user.email", "release-test@example.com"]);
    runGit(fixturePath, ["config", "user.name", "Release Test"]);
    runGit(fixturePath, ["add", "."]);
    runGit(fixturePath, ["commit", "--quiet", "-m", "initial fixture"]);

    runTest(fixturePath);
  } finally {
    rmSync(fixturePath, { force: true, recursive: true });
  }
}

describe("release automation", () => {
  it("npm version patch creates an unprefixed version tag", () => {
    withReleaseFixture("0.1.1", (fixturePath) => {
      execFileSync("npm", ["version", "patch"], { cwd: fixturePath });

      const tags = runGit(fixturePath, ["tag", "--list"]).split("\n").filter(Boolean);
      expect(tags).toEqual(["0.1.2"]);
      expect(tags).not.toContain("v0.1.2");
    });
  });

  it("version lifecycle stages synchronized plugin version files", () => {
    withReleaseFixture("0.1.1", (fixturePath) => {
      execFileSync("npm", ["version", "patch", "--no-git-tag-version"], { cwd: fixturePath });

      const stagedFiles = runGit(fixturePath, ["diff", "--cached", "--name-only"])
        .split("\n")
        .filter(Boolean);
      expect(stagedFiles).toContain("manifest.json");
      expect(stagedFiles).toContain("versions.json");
    });
  });
});
