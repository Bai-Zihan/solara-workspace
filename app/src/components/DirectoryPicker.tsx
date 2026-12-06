import { t } from "../lib/i18n";
import { useEffect, useState } from "react";
import { getDirectory } from "../lib/api";
import { useDialog } from "../lib/useDialog";
import type { DirectoryPayload } from "../types";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";

export function DirectoryPicker({ distro, initialPath = "~", onChoose, onClose }: {
  distro: string; initialPath?: string; onChoose: (path: string) => void; onClose: () => void;
}) {
  const [path, setPath] = useState(initialPath);
  const [data, setData] = useState<DirectoryPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const dialogRef = useDialog(onClose);
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    getDirectory(path, distro).then(result => { if (active) setData(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "无法读取文件夹"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, distro]);
  const permitted = data && (data.path === data.home || data.path.startsWith(data.home + "/"));
  return <div className="file-dialog-backdrop" ref={dialogRef}><section className="file-dialog operation-picker" role="dialog" aria-modal="true" aria-label={t("Choose a Linux folder")}>
    <header><Icon name="folder" /><strong>{t("Choose a Linux folder")}</strong></header>
    <div className="operation-picker-nav"><button disabled={!data || data.path === data.home || loading} onClick={() => { if (data?.parent) setPath(data.parent); }} aria-label={t("Up")}><Icon name="arrow-up" /></button><button onClick={() => setPath("~")}>{t("Home")}</button><code>{data?.path || path}</code></div>
    {error && <p role="alert"><SystemMessage text={error} /></p>}
    <div className="operation-picker-list">{loading ? <span>{t("Reading...")}</span> : !error && data?.entries.filter(item => !item.hidden && (item.isDirectory || item.type === "directory")).map(item => <button key={item.path} onClick={() => setPath(item.path)}><Icon name="folder" />{item.name}<Icon name="chevron" /></button>)}</div>
    <small>{t("Only folders inside your Linux home can be selected. Use the advanced path field for hidden folders.")}</small>
    <footer><button onClick={onClose}>{t("Cancel")}</button><button className="primary" disabled={!permitted || loading || Boolean(error)} onClick={() => { if (data) onChoose(data.path); }}>{t("Select this folder")}</button></footer>
  </section></div>;
}
