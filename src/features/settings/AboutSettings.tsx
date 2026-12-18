import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { invoke } from "@/lib/logger";
import { SettingRow } from "./SettingRow";

export function AboutSettings() {
    const { t } = useTranslation();
    const path = useQuery({ queryKey: ["app-config-path"], queryFn: () => invoke<string>("app_config_path") });
    const reveal = useMutation({ mutationFn: () => invoke("reveal_app_config") });

    return (
        <div>
            <SettingRow label={t("settings.about.configFile")} hint={t("settings.about.configFileHint")}>
                <button
                    onClick={() => reveal.mutate()}
                    className="rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-accent"
                >
                    {t("settings.about.openFolder")}
                </button>
            </SettingRow>
            <p className="break-all font-mono text-xs text-muted-foreground">{path.data ?? String(path.error ?? "")}</p>
            {reveal.error && <p className="mt-2 text-xs text-destructive">{String(reveal.error)}</p>}
        </div>
    );
}
