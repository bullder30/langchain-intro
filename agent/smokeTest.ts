import "dotenv/config";

import { invokeAgent } from "./invokeAgent.js";

async function main() {
  const out = await invokeAgent("Calcule 12 * 4", "(aucun)");
  console.dir(out, { depth: null });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
