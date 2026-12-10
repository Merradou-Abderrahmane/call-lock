import { cp, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";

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
const redirect = "import { Redirect } from 'expo-router'\n\nexport default function Home() {\n  return <Redirect href=\"/analysts\" />\n}\n";
await cp(new URL("../mobile-overlay/src/", import.meta.url), join(project, "src"), { recursive: true });
if (existingHome !== redirect) await writeFile(requestedHome, redirect);

async function patch(file, steps) {
  const path = join(project, file);
  let text = await readFile(path, "utf8");
  for (const { done, find, replace, what } of steps) {
    if (text.includes(done)) continue;
    if (!find.test(text)) throw new Error(`Could not ${what} in ${file}. Update the overlay installer for this scaffold.`);
    text = text.replace(find, replace);
  }
  await writeFile(path, text);
}

await patch("src/features/core/data-access/app-providers.tsx", [{
  what: "set the wallet identity",
  done: "name: 'Call Lock'",
  find: /const identity: AppIdentity = \{[^}]*\}/,
  replace: "const identity: AppIdentity = { name: 'Call Lock', uri: 'calllock://call-lock' }",
}]);

await patch("src/app/_layout.tsx", [{
  what: "add the Call Lock tab",
  done: 'name="call-lock"',
  find: /(\n(\s*)<Tabs\.Screen\n\s*name="\(wallet\)")/,
  replace: `\n$2<Tabs.Screen
$2  name="call-lock"
$2  options={{
$2    tabBarIcon: ({ color, focused, size }) => (
$2      <Ionicons color={color as string} name={focused ? 'lock-closed' : 'lock-closed-outline'} size={size} />
$2    ),
$2    title: 'Lock a call',
$2  }}
$2/>$1`,
}, {
  what: "add the Analysts tab",
  done: 'name="analysts"',
  find: /(\n(\s*)<Tabs\.Screen\n\s*name="call-lock")/,
  replace: `\n$2<Tabs.Screen
$2  name="analysts"
$2  options={{
$2    tabBarIcon: ({ color, focused, size }) => (
$2      <Ionicons color={color as string} name={focused ? 'podium' : 'podium-outline'} size={size} />
$2    ),
$2    title: 'Analysts',
$2  }}
$2/>$1`,
}, {
  what: "hide the redirecting Wallet tab",
  done: "href: null",
  find: /(name="\(wallet\)"\n(\s*)options=\{\{\n)/,
  replace: "$1$2  href: null,\n",
}]);

manifest.expo.name = "Call Lock";
manifest.expo.slug = "call-lock";
manifest.expo.scheme = "calllock";
const plugins = (manifest.expo.plugins ?? []).filter(plugin => (Array.isArray(plugin) ? plugin[0] : plugin) !== "expo-sharing");
plugins.push(["expo-sharing", { android: { enabled: true, singleShareMimeTypes: ["text/*"] } }]);
manifest.expo.plugins = plugins;
await writeFile(join(project, "app.json"), JSON.stringify(manifest, null, 2) + "\n");

// Match the scaffold's own formatting so its format check stays green.
try {
  const prettier = createRequire(join(project, "package.json"))("prettier");
  for (const file of ["app.json", requestedHome]) {
    const path = resolve(project, file);
    const options = await prettier.resolveConfig(path);
    await writeFile(path, await prettier.format(await readFile(path, "utf8"), { ...options, filepath: path }));
  }
} catch (error) {
  if (error?.code !== "MODULE_NOT_FOUND") throw error;
  console.warn("Prettier is not installed in the scaffold. Run its format script after installing dependencies.");
}
console.log("Call Lock routes and Android share configuration applied.");
