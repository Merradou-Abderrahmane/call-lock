import { cp, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const project = resolve(process.argv[2] ?? "mobile");
const manifest = JSON.parse(await readFile(join(project, "app.json"), "utf8"));
const root = join(project, "src", "app");
const packageJson = JSON.parse(await readFile(join(project, "package.json"), "utf8"));
if (!manifest.expo || !packageJson.dependencies?.["@wallet-ui/react-native-kit"]) {
  throw new Error("Generate the official expo-kit-wallet template before applying the overlay.");
}

async function findHome(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const paths = [];
  for (const entry of entries) {
    if (entry.isFile() && entry.name === "index.tsx") paths.push(join(folder, entry.name));
    if (entry.isDirectory() && /^\(.+\)$/.test(entry.name)) {
      paths.push(...await findHome(join(folder, entry.name)));
    }
  }
  return paths;
}

const paths = await findHome(root);
const requestedHome = process.argv[3] ? resolve(project, process.argv[3]) : paths[0];
if (!requestedHome || !paths.includes(requestedHome) || (!process.argv[3] && paths.length !== 1)) {
  throw new Error("Supply exactly one scaffold home route as the third argument. Candidates: " + paths.join(", "));
}

const existingHome = await readFile(requestedHome, "utf8");
const redirect = 'import { Redirect } from "expo-router";\n\nexport default function Home() {\n  return <Redirect href="/call-lock" />;\n}\n';
await cp(new URL("../mobile-overlay/src/", import.meta.url), join(project, "src"), { recursive: true });
if (existingHome !== redirect) await writeFile(requestedHome, redirect);

manifest.expo.name = "Call Lock";
manifest.expo.slug = "call-lock";
manifest.expo.scheme = "calllock";
const plugins = (manifest.expo.plugins ?? []).filter(plugin => (Array.isArray(plugin) ? plugin[0] : plugin) !== "expo-sharing");
plugins.push(["expo-sharing", { android: { enabled: true, singleShareMimeTypes: ["text/*"] } }]);
manifest.expo.plugins = plugins;
await writeFile(join(project, "app.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("Call Lock routes and Android share configuration applied.");
