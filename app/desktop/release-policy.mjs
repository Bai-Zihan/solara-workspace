export const PUBLIC_ASSETS = Object.freeze(["solara-mark.svg", "solara-dusk.svg", "app-icons/firefox.png", "app-icons/vscode.png", "app-icons/NOTICE.txt", "app-icons/manifest.json"]);

export function packageMetadata(metadata, { publicRelease = false, sourceRoot, commit } = {}) {
  const result = {
    name: metadata.name, productName: "Solara Workspace", version: metadata.version,
    description: metadata.description, license: metadata.license, main: metadata.main, type: "module",
    solaraWebSocketVersion: metadata.dependencies.ws
  };
  if (publicRelease) {
    if (!/^[a-f0-9]{40}$/.test(commit || "")) throw new Error("A public build requires an exact source commit");
    result.solaraSourceRepository = "https://github.com/Bai-Zihan/solara-workspace";
    result.solaraSourceCommit = commit;
  } else result.solaraSourcePath = sourceRoot;
  return result;
}
