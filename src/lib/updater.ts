import { check, type Update } from "@tauri-apps/plugin-updater";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useConfigStore } from "@/store/config";
import { invoke, log } from "@/lib/logger";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Update already downloaded, waiting to be installed */
let ready: Update | null = null;

/**
 * Check GitHub Releases at startup, then every 6 h. A new version is downloaded in the background, then
 * installed from the sidebar button or when the window closes.
 */
export function startUpdates() {
    // Only tagged builds: local and main-branch builds would "update" to an older release.
    if (!/^v[1-9]/.test(__APP_VERSION__)) return;
    setInterval(poll, CHECK_INTERVAL_MS);
    poll();
}

async function poll() {
    if (ready) return;
    try {
        const update = await check();
        if (!update) return;
        log.config.info(`Downloading update ${update.version}`);
        await update.download();
        ready = update;
        useConfigStore.setState({ updateReady: update.version });
        await getCurrentWindow().onCloseRequested(async () => {
            await update
                .install({ restartAfterInstall: false })
                .catch((err) => log.config.error("Update install on close failed", err));
        });
    } catch (err) {
        log.config.warn("Update check failed", err);
    }
}

/** Install the downloaded update and restart. On Windows the installer closes and reopens the app itself. */
export async function restartToUpdate() {
    await ready!.install();
    await invoke("restart_app");
}
