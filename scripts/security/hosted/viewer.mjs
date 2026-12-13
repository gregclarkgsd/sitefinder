// Interactive, local only. No password in command arguments, files or stdout.
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

export async function setViewerPassword(admin, user) {
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    !/^sf-viewer-[a-f0-9]+@example\.test$/.test(user.email)
  )
    throw Error();
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const prompt = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  const cancel = new AbortController();
  prompt.once("SIGINT", () => cancel.abort());
  const ask = (message) => {
    process.stdout.write(message);
    return prompt.question("", { signal: cancel.signal });
  };
  let password;
  try {
    console.log(
      "SiteFinder staging only. Choose a unique test password. Never reuse your work password.",
    );
    password = await ask("New viewer password (hidden, 16+ characters): ");
    if (password.trim().length < 16 || Buffer.byteLength(password) > 72) {
      throw Error();
    }
    if (password !== (await ask("\nConfirm (hidden): "))) throw Error();
  } finally {
    prompt.close();
    process.stdout.write("\n");
  }
  const { data, error } = await admin.updateUserById(user.id, { password });
  if (error || data.user?.id !== user.id) throw Error();
  console.log(
    "Staging viewer ready. Use the password you just chose with this email:",
  );
  console.log(user.email);
  console.log("https://sitefinder-workspace-staging.onrender.com/workspace/");
}
