import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ClusterConfig } from "@/config/config";
import { inputClass } from "./SettingRow";

type Field = "clusterName" | "profile" | "region" | "group" | "sshUser" | "icon";

const FIELDS: { key: Field; required?: boolean; placeholder?: string }[] = [
    { key: "clusterName", required: true },
    { key: "profile", required: true },
    { key: "region", placeholder: "eu-west-1" },
    { key: "group" },
    { key: "sshUser", placeholder: "ec2-user" },
    { key: "icon", placeholder: "⚠️" },
];

/** Add or edit one cluster. `taken`: the other clusters' names, which must stay unique. */
export function ClusterForm({
    initial,
    taken,
    saving,
    error,
    onSave,
    onCancel,
}: {
    initial?: ClusterConfig;
    taken: string[];
    saving: boolean;
    error: Error | null;
    onSave: (cluster: ClusterConfig) => void;
    onCancel: () => void;
}) {
    const { t } = useTranslation();
    const [values, setValues] = useState<Record<Field, string>>({
        clusterName: initial?.clusterName ?? "",
        profile: initial?.profile ?? "",
        region: initial?.region ?? "",
        group: initial?.group ?? "",
        sshUser: initial?.sshUser ?? "",
        icon: initial?.icon ?? "",
    });
    const [color, setColor] = useState(initial?.color);

    const v = (key: Field) => values[key].trim();
    const problem = !v("clusterName")
        ? t("settings.clusters.nameRequired")
        : !v("profile")
          ? t("settings.clusters.profileRequired")
          : taken.includes(v("clusterName"))
            ? t("settings.clusters.nameTaken", { name: v("clusterName") })
            : null;

    const submit = () => {
        if (problem) return;
        onSave({
            clusterName: v("clusterName"),
            profile: v("profile"),
            region: v("region") || undefined,
            group: v("group") || undefined,
            sshUser: v("sshUser") || undefined,
            icon: v("icon") || undefined,
            color,
        });
    };

    return (
        <div className="rounded-md border border-border bg-background/40 p-4">
            <div className="grid grid-cols-2 gap-3">
                {FIELDS.map((f) => (
                    <label key={f.key} className="block">
                        <span className="mb-1 block text-xs text-muted-foreground">
                            {t(`settings.clusters.fields.${f.key}`)}
                            {f.required && " *"}
                        </span>
                        <input
                            value={values[f.key]}
                            placeholder={f.placeholder}
                            onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                            onKeyDown={(e) => e.key === "Enter" && submit()}
                            className={`${inputClass} w-full`}
                        />
                    </label>
                ))}
                <div>
                    <span className="mb-1 block text-xs text-muted-foreground">
                        {t("settings.clusters.fields.color")}
                    </span>
                    <div className="flex items-center gap-2">
                        <input
                            type="color"
                            value={`#${color ?? "888888"}`}
                            onChange={(e) => setColor(e.target.value.slice(1))}
                            className="h-8 w-12 cursor-pointer rounded border border-border bg-background"
                        />
                        {color ? (
                            <button
                                onClick={() => setColor(undefined)}
                                className="text-xs text-muted-foreground hover:text-foreground"
                            >
                                {t("settings.clusters.noColor")}
                            </button>
                        ) : (
                            <span className="text-xs text-muted-foreground">{t("settings.clusters.colorNone")}</span>
                        )}
                    </div>
                </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
                {(problem || error) && (
                    <span className="mr-auto text-xs text-destructive">{problem ?? String(error)}</span>
                )}
                <button
                    onClick={onCancel}
                    disabled={saving}
                    className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent"
                >
                    {t("common.cancel")}
                </button>
                <button
                    onClick={submit}
                    disabled={saving || !!problem}
                    className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                    {saving ? t("common.saving") : t("common.save")}
                </button>
            </div>
        </div>
    );
}
