import { copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export async function publishStandaloneHtml(rootDirectory) {
  const source = path.join(rootDirectory, "dist/index.html");
  const destination = path.join(rootDirectory, "index.html");

  await copyFile(source, destination);
  return destination;
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const repositoryRoot = path.dirname(
    path.dirname(fileURLToPath(import.meta.url)),
  );
  publishStandaloneHtml(repositoryRoot)
    .then((destination) => {
      console.log(`Published standalone HTML: ${destination}`);
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
