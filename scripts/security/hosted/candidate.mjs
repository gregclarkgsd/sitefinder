// Child only. No operator secret, user-supplied origin, browser or provider.
import { visitCandidate } from "./render.mjs";

try {
  if (!process.connected) throw Error("Expected staging operator");
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  await visitCandidate(JSON.parse(input));
  console.log("PASS candidate sign-out and denial; not a Render deployment");
} catch (error) {
  // Print assertion location only; the input and HTTP failures may hold tokens.
  const line = error.stack?.match(/render\.mjs:(\d+):/i)?.[1];
  console.error("Candidate stopped", line ? "at render.mjs:" + line : "during setup");
  process.exitCode = 1;
} finally {
  if (process.connected) process.disconnect();
}
