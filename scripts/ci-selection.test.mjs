import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function selected(script) {
  const result = spawnSync(
    "npm",
    [
      "run",
      "--silent",
      script,
      "--",
      "--listTests",
      ...(script === "test:ci" ? [] : ["--runInBand"]),
    ],
    { encoding: "utf8", env: { ...process.env, ALIVE_CI_WORKERS: "1" } }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split("\n").sort();
}

test("coverage CI includes every ordinary and slow Jest suite but no generation suite", () => {
  const automatic = selected("test:ci");
  assert.ok(automatic.some((file) => file.includes(".slow.test.")));
  assert.ok(
    !automatic.some((file) => file.includes(".generation.test.")),
    "generation suites must not run in CI"
  );
  assert.deepEqual(automatic, selected("test:all"));
});

test("the manual generation command selects only generation suites", () => {
  const manual = selected("test:generation");
  assert.ok(manual.length > 1);
  assert.ok(manual.every((file) => file.includes(".generation.test.")));
});

test("the prepared release builder can opt into two Jest workers", () => {
  const result = spawnSync(
    "npm",
    ["run", "--silent", "test:ci", "--", "--showConfig"],
    {
      encoding: "utf8",
      env: { ...process.env, ALIVE_CI_WORKERS: "2" },
    }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).globalConfig.maxWorkers, 2);
});
