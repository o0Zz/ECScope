import { invoke } from "@tauri-apps/api/core";

export interface ClusterConfig {
    profile: string;
    region?: string;
    clusterName: string;
    /** SSH username for SFTP file transfer (default: "ec2-user") */
    sshUser?: string;
    /** Optional sidebar accent color for this cluster (hex RGB, e.g. "ff0000") */
    color?: string;
    /** Group name for sidebar grouping */
    group?: string;
    /** Optional emoji/icon displayed before the cluster name (e.g. "⚠️") */
    icon?: string;
}

export interface AwsFiles {
    credentials: string;
    config: string;
}

export interface ParsedConfig {
    clusters: ClusterConfig[];
    refreshPeriodSeconds: number;
    /** Default theme: "dark" or "light" */
    theme: "dark" | "light";
    /** UI language: "en" (clean) or "en-emoji" (with emojis) */
    language: string;
}

/** The file's JSON object, kept so saving preserves the keys ECScope doesn't know. */
export type RawConfig = Record<string, unknown>;

const DEFAULT_REFRESH_PERIOD = 10;

export const LANGUAGES = ["en", "en-emoji"] as const;

/** Reads `~/.ecscope/ecscope.config.json`. No file yet: no clusters, set up from the settings page. */
export async function loadConfig(): Promise<{ config: ParsedConfig; raw: RawConfig }> {
    const text = await invoke<string | null>("read_app_config");
    const parsed = text === null ? { clusters: [] } : JSON.parse(text);

    // New format: { clusters: [...] }
    if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.clusters)) {
        const clusters = parseClusterEntries(parsed.clusters);
        const refreshPeriodSeconds =
            typeof parsed.refreshPeriodSeconds === "number" && parsed.refreshPeriodSeconds > 0
                ? parsed.refreshPeriodSeconds
                : DEFAULT_REFRESH_PERIOD;
        const theme = parsed.theme === "light" ? "light" : "dark";
        const language = typeof parsed.language === "string" ? parsed.language : "en";
        return { config: { clusters, refreshPeriodSeconds, theme, language }, raw: parsed };
    }

    // Legacy format: array of cluster configs (or single object). Saving rewrites it in the new format.
    const entries: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
    const clusters = parseClusterEntries(entries);
    return {
        config: { clusters, refreshPeriodSeconds: DEFAULT_REFRESH_PERIOD, theme: "dark", language: "en" },
        raw: {},
    };
}

/** Write the settings into the config file, keeping its other keys. Returns the new file object. */
export async function saveConfig(raw: RawConfig, config: ParsedConfig): Promise<RawConfig> {
    const next: RawConfig = { ...raw, ...config };
    await invoke("write_app_config", { content: JSON.stringify(next, null, 4) + "\n" });
    return next;
}

function parseClusterEntries(entries: unknown[]): ClusterConfig[] {
    return entries.map((entry: any, i: number) => {
        if (!entry.profile || !entry.clusterName) {
            throw new Error(`ecscope.config.json cluster #${i + 1} must contain "profile" and "clusterName" fields`);
        }
        return {
            profile: entry.profile,
            region: entry.region,
            clusterName: entry.clusterName,
            sshUser: typeof entry.sshUser === "string" && entry.sshUser.trim() ? entry.sshUser.trim() : undefined,
            color: typeof entry.color === "string" && /^[0-9a-fA-F]{6}$/.test(entry.color) ? entry.color : undefined,
            group: typeof entry.group === "string" && entry.group.trim() ? entry.group.trim() : undefined,
            icon: typeof entry.icon === "string" && entry.icon.trim() ? entry.icon.trim() : undefined,
        };
    });
}

export async function loadAwsFiles(): Promise<AwsFiles> {
    return invoke<AwsFiles>("read_aws_files");
}
