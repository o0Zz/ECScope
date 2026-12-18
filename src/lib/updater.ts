import { check, type Update } from "@tauri-apps/plugin-updater";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useConfigStore } from "@/store/config";
import { invoke, log } from "@/lib/logger";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Update already downloaded, waiting to be installed */
let ready: Update | null = null;
/** Check in progress, shared by the timer and the settings page's "Check now" */
let checking: Promise<string | null> | null = null;

/** Only tagged builds: local and main-branch builds would "update" to an older release. */
export const updatesEnabled = /^v[1-9]/.test(__APP_VERSION__);

/**
 * Check GitHub Releases at startup, then every 6 h. A new version is downloaded in the background, then
 * installed from the sidebar button or when the window closes.
 */
export function startUpdates() {
    if (!updatesEnabled) return;
    const poll = () => checkForUpdate().catch((err) => log.config.warn("Update check failed", err));
    setInterval(poll, CHECK_INTERVAL_MS);
    poll();
}

/** Check now and download a new version. Returns the version ready to install, or null when up to date. */
export function checkForUpdate(): Promise<string | null> {
    if (ready) return Promise.resolve(ready.version);
    checking ??= download().finally(() => (checking = null));
    return checking;
}

async function download(): Promise<string | null> {
    const update = await check();
    if (!update) return null;
    log.config.info(`Downloading update ${update.version}`);
    await update.download();
    ready = update;
    useConfigStore.setState({ updateReady: update.version });
    await getCurrentWindow().onCloseRequested(async () => {
        await update
            .install({ restartAfterInstall: false })
            .catch((err) => log.config.error("Update install on close failed", err));
    });
    return update.version;
}

/** Install the downloaded update and restart. On Windows the installer closes and reopens the app itself. */
export async function restartToUpdate() {
    await ready!.install();
    await invoke("restart_app");
}
