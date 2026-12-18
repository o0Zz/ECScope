import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useConfigStore } from "@/store/config";
import type { ClusterConfig } from "@/config/config";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ClusterForm } from "./ClusterForm";

const iconButton =
    "rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent";

/** Add, edit, reorder and remove clusters. The sidebar shows them grouped, in this order within a group. */
export function ClustersSettings() {
    const { t } = useTranslation();
    const { clusters, saveSettings } = useConfigStore();
    // Index of the cluster being edited, "new" while adding one
    const [editing, setEditing] = useState<number | "new" | null>(null);
    const [removing, setRemoving] = useState<number | null>(null);
    const save = useMutation({
        mutationFn: (next: ClusterConfig[]) => saveSettings({ clusters: next }),
        onSuccess: () => {
            setEditing(null);
            setRemoving(null);
        },
    });

    const edit = (index: number | "new") => {
        save.reset();
        setEditing(index);
    };
    const move = (index: number, by: -1 | 1) => {
        const next = [...clusters];
        [next[index], next[index + by]] = [next[index + by], next[index]];
        save.mutate(next);
    };
    const form = (index: number | "new") => (
        <ClusterForm
            initial={index === "new" ? undefined : clusters[index]}
            taken={clusters.filter((_, i) => i !== index).map((c) => c.clusterName)}
            saving={save.isPending}
            error={save.error}
            onCancel={() => setEditing(null)}
            onSave={(cluster) =>
                save.mutate(
                    index === "new" ? [...clusters, cluster] : clusters.map((c, i) => (i === index ? cluster : c)),
                )
            }
        />
    );

    return (
        <div className="space-y-2">
            {clusters.length === 0 && editing !== "new" && (
                <p className="py-2 text-sm text-muted-foreground">{t("settings.clusters.empty")}</p>
            )}
            {clusters.map((cluster, i) =>
                editing === i ? (
                    <div key={cluster.clusterName}>{form(i)}</div>
                ) : (
                    <div
                        key={cluster.clusterName}
                        className="flex items-center gap-3 rounded-md border border-l-4 border-border px-3 py-2"
                        style={{ borderLeftColor: cluster.color ? `#${cluster.color}` : undefined }}
                    >
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-foreground">
                                {cluster.icon && <span className="mr-1">{cluster.icon}</span>}
                                {cluster.clusterName}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                                {[cluster.profile, cluster.region, cluster.group].filter(Boolean).join(" · ")}
                            </div>
                        </div>
                        <button
                            className={iconButton}
                            title={t("settings.clusters.moveUp")}
                            disabled={i === 0 || save.isPending}
                            onClick={() => move(i, -1)}
                        >
                            <ChevronUp className="h-4 w-4" />
                        </button>
                        <button
                            className={iconButton}
                            title={t("settings.clusters.moveDown")}
                            disabled={i === clusters.length - 1 || save.isPending}
                            onClick={() => move(i, 1)}
                        >
                            <ChevronDown className="h-4 w-4" />
                        </button>
                        <button className={iconButton} title={t("settings.clusters.edit")} onClick={() => edit(i)}>
                            <Pencil className="h-4 w-4" />
                        </button>
                        <button
                            className={iconButton}
                            title={t("settings.clusters.remove")}
                            onClick={() => {
                                save.reset();
                                setRemoving(i);
                            }}
                        >
                            <Trash2 className="h-4 w-4" />
                        </button>
                    </div>
                ),
            )}
            {editing === "new" ? (
                form("new")
            ) : (
                <button
                    onClick={() => edit("new")}
                    className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-primary hover:bg-accent"
                >
                    <Plus className="h-4 w-4" />
                    {t("settings.clusters.add")}
                </button>
            )}
            {editing === null && save.error && <p className="text-xs text-destructive">{String(save.error)}</p>}
            <ConfirmDialog
                open={removing !== null}
                title={t("settings.clusters.removeTitle")}
                message={t("settings.clusters.removeMessage")}
                detail={removing !== null ? clusters[removing]?.clusterName : undefined}
                confirmLabel={t("settings.clusters.remove")}
                variant="destructive"
                isPending={save.isPending}
                onConfirm={() => save.mutate(clusters.filter((_, i) => i !== removing))}
                onCancel={() => setRemoving(null)}
            />
        </div>
    );
}
