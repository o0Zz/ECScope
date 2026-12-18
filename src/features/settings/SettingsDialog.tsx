import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { useNavigationStore } from "@/store/navigation";
import { cn } from "@/lib/utils";
import { GeneralSettings } from "./GeneralSettings";
import { ClustersSettings } from "./ClustersSettings";
import { UpdatesSettings } from "./UpdatesSettings";
import { AboutSettings } from "./AboutSettings";

type Page = "general" | "clusters" | "updates" | "about";

const PAGES: Page[] = ["general", "clusters", "updates", "about"];

/**
 * Settings window over the app, one page per subject picked on the left. Every change is saved at once.
 * Always mounted, so it reopens on the page shown last.
 */
export function SettingsDialog() {
    const { t } = useTranslation();
    const open = useNavigationStore((s) => s.settingsOpen);
    const setOpen = useNavigationStore((s) => s.setSettingsOpen);
    const [page, setPage] = useState<Page>("general");

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, setOpen]);

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/50"
            onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
            <div className="flex h-[min(600px,90vh)] w-[min(820px,92vw)] flex-col rounded-lg border border-border bg-card shadow-lg">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <h2 className="text-sm font-semibold text-foreground">{t("settings.title")}</h2>
                    <button
                        onClick={() => setOpen(false)}
                        title={t("settings.close")}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
                <div className="flex min-h-0 flex-1">
                    <nav className="w-44 shrink-0 border-r border-border p-2">
                        {PAGES.map((p) => (
                            <button
                                key={p}
                                onClick={() => setPage(p)}
                                className={cn(
                                    "w-full rounded-md px-3 py-1.5 text-left text-sm transition-colors",
                                    page === p
                                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                                )}
                            >
                                {t(`settings.pages.${p}.title`)}
                            </button>
                        ))}
                    </nav>
                    <div className="min-w-0 flex-1 overflow-y-auto px-6 py-4">
                        <h3 className="text-base font-semibold text-foreground">{t(`settings.pages.${page}.title`)}</h3>
                        <p className="mb-3 mt-0.5 text-xs text-muted-foreground">{t(`settings.pages.${page}.intro`)}</p>
                        {page === "general" && <GeneralSettings />}
                        {page === "clusters" && <ClustersSettings />}
                        {page === "updates" && <UpdatesSettings />}
                        {page === "about" && <AboutSettings />}
                    </div>
                </div>
            </div>
        </div>
    );
}
