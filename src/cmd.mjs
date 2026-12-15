import { spawnSync } from "child_process";

/**
 * @param {string} program
 * @param {string[]} [args]
 * @param {{ stdin?: "inherit" | "ignore" }} [options] stdin: "ignore" keeps the program off the caller's stdin.
 */
export function cmd(program, args = [], { stdin = "inherit" } = {}) {
  const [executable = "", ...programArgs] = program.split(" ");
  const { error, status } = spawnSync(executable, [...programArgs, ...args], {
    stdio: [stdin, "inherit", "inherit"],
  });
  if (status) process.exit(status);
  if (error) throw error;
}
