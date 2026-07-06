import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function verifyStandaloneHtml(html, files) {
  const violations = [];

  if (files.length !== 1 || files[0] !== "index.html") {
    violations.push("dist must contain only index.html");
  }
  if (!/id=["']root["']/i.test(html)) {
    violations.push("root element is missing");
  }
  if (!/<script(?:\s[^>]*)?>[\s\S]+<\/script>/i.test(html)) {
    violations.push("inline script is missing");
  }
  if (/<script\b[^>]*\bsrc\s*=/i.test(html)) {
    violations.push("external script is not allowed");
  }
  if (/<link\b[^>]*\brel\s*=\s*["']stylesheet["']/i.test(html)) {
    violations.push("external stylesheet is not allowed");
  }

  if (violations.length > 0) {
    throw new Error(violations.join("\n"));
  }
}

async function verifyOutput(outputDirectory) {
  const files = await readdir(outputDirectory);
  const html = await readFile(path.join(outputDirectory, "index.html"), "utf8");
  verifyStandaloneHtml(html, files);
  console.log(`Verified standalone HTML: ${path.join(outputDirectory, "index.html")}`);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const outputDirectory = path.resolve(process.argv[2] ?? "dist");
  verifyOutput(outputDirectory).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
