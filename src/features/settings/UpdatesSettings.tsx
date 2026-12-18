import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { useConfigStore } from "@/store/config";
import { checkForUpdate, restartToUpdate, updatesEnabled } from "@/lib/updater";
import { SettingRow } from "./SettingRow";

const button =
    "rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-accent disabled:opacity-50";

export function UpdatesSettings() {
    const { t } = useTranslation();
    const updateReady = useConfigStore((s) => s.updateReady);
    const check = useMutation({ mutationFn: checkForUpdate });
    const restart = useMutation({ mutationFn: restartToUpdate });

    const status = check.isPending
        ? t("settings.updates.checking")
        : check.error
          ? t("settings.updates.failed", { error: String(check.error) })
          : check.isSuccess && !check.data
            ? t("settings.updates.upToDate")
            : null;

    return (
        <div>
            <SettingRow label={t("settings.updates.version")}>
                <span className="font-mono text-sm text-foreground">{__APP_VERSION__}</span>
            </SettingRow>
            {updatesEnabled ? (
                <SettingRow label={t("settings.updates.check")} hint={t("settings.updates.checkHint")}>
                    <button className={button} disabled={check.isPending} onClick={() => check.mutate()}>
                        {t("settings.updates.checkNow")}
                    </button>
                </SettingRow>
            ) : (
                <p className="py-3 text-sm text-muted-foreground">{t("settings.updates.devBuild")}</p>
            )}
            {status && <p className="text-xs text-muted-foreground">{status}</p>}
            {updateReady && (
                <SettingRow label={t("settings.updates.ready", { version: updateReady })} hint={t("update.hint")}>
                    <button className={button} disabled={restart.isPending} onClick={() => restart.mutate()}>
                        {restart.isPending ? t("common.working") : t("settings.updates.restart")}
                    </button>
                </SettingRow>
            )}
            {restart.error && <p className="text-xs text-destructive">{String(restart.error)}</p>}
        </div>
    );
}
