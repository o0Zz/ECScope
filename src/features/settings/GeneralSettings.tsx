import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { useConfigStore } from "@/store/config";
import type { ParsedConfig } from "@/config/config";
import { LANGUAGES } from "@/config/config";
import { SettingRow, Segmented, inputClass } from "./SettingRow";

export function GeneralSettings() {
    const { t } = useTranslation();
    const { refreshIntervalMs, theme, language, saveSettings } = useConfigStore();
    const save = useMutation({ mutationFn: (patch: Partial<ParsedConfig>) => saveSettings(patch) });
    const [refresh, setRefresh] = useState(String(refreshIntervalMs / 1000));

    // Saved when the field is left: a valid number of seconds, otherwise the saved value comes back.
    const commitRefresh = () => {
        const seconds = Number(refresh);
        if (Number.isInteger(seconds) && seconds >= 1) {
            if (seconds !== refreshIntervalMs / 1000) save.mutate({ refreshPeriodSeconds: seconds });
        } else {
            setRefresh(String(refreshIntervalMs / 1000));
        }
    };

    return (
        <div>
            <SettingRow label={t("settings.general.refresh")} hint={t("settings.general.refreshHint")}>
                <input
                    type="number"
                    min={1}
                    value={refresh}
                    onChange={(e) => setRefresh(e.target.value)}
                    onBlur={commitRefresh}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    className={`${inputClass} w-24`}
                />
            </SettingRow>
            <SettingRow label={t("settings.general.theme")}>
                <Segmented
                    value={theme}
                    options={[
                        ["dark", t("settings.general.dark")],
                        ["light", t("settings.general.light")],
                    ]}
                    onChange={(value) => save.mutate({ theme: value })}
                    disabled={save.isPending}
                />
            </SettingRow>
            <SettingRow label={t("settings.general.language")} hint={t("settings.general.languageHint")}>
                <Segmented
                    value={language}
                    options={LANGUAGES.map((l) => [l, t(`settings.general.languages.${l}`)])}
                    onChange={(value) => save.mutate({ language: value })}
                    disabled={save.isPending}
                />
            </SettingRow>
            {save.error && <p className="mt-2 text-xs text-destructive">{String(save.error)}</p>}
        </div>
    );
}
