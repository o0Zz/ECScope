import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ecsApi } from "@/api";
import type { VpcEc2Instance, RdsInstance } from "@/api/types";
import { useNavigationStore } from "@/store/navigation";
import { useConfigStore } from "@/store/config";
import { StatusBadge } from "@/components/StatusBadge";
import { Ec2MetricsChart } from "@/components/Ec2MetricsChart";
import { RdsMetricsChart } from "@/components/RdsMetricsChart";
import { Monitor, Database, ChevronDown, ExternalLink, Terminal, AlertCircle } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { cn } from "@/lib/utils";
import { formatAge } from "@/lib/format";
import { invoke } from "@/lib/logger";
import { useState, memo } from "react";
import { ec2InstanceUrl, rdsInstanceUrl, openAwsUrl } from "@/lib/aws-urls";
import { SecurityGroupsPanel } from "./SecurityGroupsPanel";

export function Ec2RdsDashboard() {
    const { t } = useTranslation();
    const { selectedCluster } = useNavigationStore();
    const refreshIntervalMs = useConfigStore((s) => s.refreshIntervalMs);
    const activeCluster = useConfigStore((s) => s.activeCluster);
    const region = activeCluster?.region ?? "us-east-1";

    const { data: instances, isPending: pendingEc2 } = useQuery({
        queryKey: ["vpcInstances", selectedCluster],
        queryFn: async () => {
            const [vpcId] = await Promise.all([ecsApi.getClusterVpcId(selectedCluster!)]);
            if (!vpcId) return [];
            return ecsApi.listEc2(vpcId);
        },
        enabled: !!selectedCluster,
        refetchInterval: refreshIntervalMs,
    });

    const { data: rdsInstances, isPending: pendingRds } = useQuery({
        queryKey: ["vpcRdsInstances", selectedCluster],
        queryFn: async () => {
            const vpcId = await ecsApi.getClusterVpcId(selectedCluster!);
            if (!vpcId) return [];
            return ecsApi.listRdsInstances(vpcId);
        },
        enabled: !!selectedCluster,
        refetchInterval: refreshIntervalMs,
    });

    if (pendingEc2 && pendingRds) {
        return (
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                {t("ec2.loading")}
            </div>
        );
    }

    return (
        <div className="space-y-6 p-4">
            {/* ── VPC EC2 Instances ── */}
            <Ec2InstancesSection instances={instances ?? []} region={region} />
            {/* ── RDS Databases ── */}
            <RdsInstancesSection instances={rdsInstances ?? []} region={region} />
        </div>
    );
}

/* ─── EC2 Instances Section ─────────────────────────────── */

function isWindowsPlatform(platform: string): boolean {
    return platform.toLowerCase().includes("windows");
}

function PlatformIcon({ platform }: { platform: string }) {
    const { t } = useTranslation();
    const isWindows = isWindowsPlatform(platform);
    return (
        <span
            aria-label={isWindows ? t("ec2.windows") : t("ec2.linux")}
            title={isWindows ? t("ec2.windows") : t("ec2.linux")}
        >
            {isWindows ? t("ec2.platformWindows") : t("ec2.platformLinux")}
        </span>
    );
}

function stateColor(state: string): string {
    switch (state) {
        case "running":
            return "RUNNING";
        case "stopped":
            return "STOPPED";
        case "stopping":
            return "DRAINING";
        case "pending":
            return "PROVISIONING";
        default:
            return state.toUpperCase();
    }
}

const Ec2InstancesSection = memo(function Ec2InstancesSection({
    instances,
    region,
}: {
    instances: VpcEc2Instance[];
    region: string;
}) {
    const { t } = useTranslation();
    const [expandedId, setExpandedId] = useState<string | null>(null);

    return (
        <div>
            <h2 className="mb-4 text-lg font-semibold text-foreground">
                <Monitor className="mr-2 inline h-5 w-5 text-primary" />
                {t("ec2.vpcTitle")}
                <span className="ml-2 text-sm font-normal text-muted-foreground">({instances.length})</span>
            </h2>

            {instances.length === 0 ? (
                <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                    {t("ec2.noEc2")}
                </div>
            ) : (
                <div className="overflow-hidden rounded-lg border border-border">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-border bg-muted/50">
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.name")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.instanceId")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.type")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.state")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.privateIp")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.publicIp")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.platform")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("ec2.columns.age")}
                                </th>
                                <th className="px-4 py-2.5 text-right font-medium text-muted-foreground">
                                    {t("ec2.columns.actions")}
                                </th>
                                <th className="w-8 px-4 py-2.5" />
                            </tr>
                        </thead>
                        <tbody>
                            {[...instances]
                                .sort((a, b) => {
                                    const ta = a.launchTime ? new Date(a.launchTime).getTime() : 0;
                                    const tb = b.launchTime ? new Date(b.launchTime).getTime() : 0;
                                    return tb - ta;
                                })
                                .map((inst) => (
                                    <Ec2InstanceRow
                                        key={inst.instanceId}
                                        instance={inst}
                                        region={region}
                                        expanded={expandedId === inst.instanceId}
                                        onToggle={() =>
                                            setExpandedId(expandedId === inst.instanceId ? null : inst.instanceId)
                                        }
                                    />
                                ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
});

function Ec2SessionActions({ instance: inst }: { instance: VpcEc2Instance }) {
    const { t } = useTranslation();
    const activeCluster = useConfigStore((s) => s.activeCluster);
    const params = {
        instance_id: inst.instanceId,
        profile: activeCluster?.profile ?? "",
        region: activeCluster?.region ?? "us-east-1",
    };
    const shellMutation = useMutation({ mutationFn: () => invoke<void>("open_ssm_session", { params }) });
    const rdpMutation = useMutation({ mutationFn: () => invoke<void>("open_rdp_session", { params }) });
    const error = shellMutation.error ?? rdpMutation.error;
    const buttonClass =
        "flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50";

    return (
        <div className="flex flex-col items-end gap-1">
            <div className="flex items-center gap-1.5">
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        shellMutation.mutate();
                    }}
                    className={buttonClass}
                    title={t("tasks.actions.ssmConnect", { id: inst.instanceId })}
                >
                    <Terminal className="h-3 w-3" />
                    {t("ec2.connect")}
                </button>
                {isWindowsPlatform(inst.platform) && (
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            rdpMutation.mutate();
                        }}
                        disabled={rdpMutation.isPending}
                        className={buttonClass}
                        title={t("ec2.rdpTitle", { id: inst.instanceId })}
                    >
                        <Monitor className="h-3 w-3" />
                        {rdpMutation.isPending ? t("common.working") : t("ec2.rdp")}
                    </button>
                )}
            </div>
            {error && (
                <div className="flex max-w-xs items-start gap-1.5 text-xs text-destructive">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="break-words">{String(error)}</span>
                </div>
            )}
        </div>
    );
}

const Ec2InstanceRow = memo(function Ec2InstanceRow({
    instance: inst,
    expanded,
    onToggle,
    region,
}: {
    instance: VpcEc2Instance;
    expanded: boolean;
    onToggle: () => void;
    region: string;
}) {
    const { t } = useTranslation();
    return (
        <>
            <tr
                onClick={onToggle}
                className="cursor-pointer border-b border-border transition-colors hover:bg-accent/30"
            >
                <td className="px-4 py-2.5 font-medium text-foreground">
                    {inst.name || <span className="text-muted-foreground italic">—</span>}
                </td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                        {inst.instanceId}
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                openAwsUrl(ec2InstanceUrl(region, inst.instanceId));
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                            title={t("common.openConsole")}
                        >
                            <ExternalLink className="h-3 w-3" />
                        </button>
                    </span>
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">{inst.instanceType}</td>
                <td className="px-4 py-2.5">
                    <StatusBadge status={stateColor(inst.state)} />
                </td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{inst.privateIp || "—"}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                    {inst.publicIp ? (
                        <span className="inline-flex items-center gap-1.5">
                            {inst.publicIp}
                            <CopyButton text={inst.publicIp} title={t("ec2.copyPublicIp")} />
                        </span>
                    ) : (
                        "—"
                    )}
                </td>
                <td className="px-4 py-2.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                        <PlatformIcon platform={inst.platform} />
                        {inst.platform || "linux"}
                    </span>
                </td>
                <td className="px-4 py-2.5 text-xs text-muted-foreground">
                    {inst.launchTime ? formatAge(inst.launchTime) : "—"}
                </td>
                <td className="px-4 py-2.5">{inst.state === "running" && <Ec2SessionActions instance={inst} />}</td>
                <td className="px-4 py-2.5">
                    <ChevronDown
                        className={cn("h-4 w-4 text-muted-foreground transition-transform", expanded && "rotate-180")}
                    />
                </td>
            </tr>

            {expanded && (
                <tr className="border-b border-border">
                    <td colSpan={10} className="space-y-4 px-4 py-4">
                        {inst.state !== "running" ? (
                            <div className="text-xs text-muted-foreground italic">
                                {t("ec2.metricsUnavailable", { state: inst.state })}
                            </div>
                        ) : (
                            <Ec2MetricsChart instanceId={inst.instanceId} />
                        )}
                        <SecurityGroupsPanel instance={inst} />
                    </td>
                </tr>
            )}
        </>
    );
});

/* ─── RDS Instances Section ─────────────────────────────── */

function rdsStatusColor(status: string): string {
    switch (status) {
        case "available":
            return "RUNNING";
        case "stopped":
            return "STOPPED";
        case "stopping":
            return "DRAINING";
        case "starting":
            return "PROVISIONING";
        case "creating":
            return "PROVISIONING";
        case "deleting":
            return "DRAINING";
        case "modifying":
            return "DRAINING";
        case "backing-up":
            return "RUNNING";
        case "rebooting":
            return "PROVISIONING";
        case "failed":
            return "STOPPED";
        default:
            return status.toUpperCase();
    }
}

const RdsInstancesSection = memo(function RdsInstancesSection({
    instances,
    region,
}: {
    instances: RdsInstance[];
    region: string;
}) {
    const { t } = useTranslation();
    const [expandedId, setExpandedId] = useState<string | null>(null);

    return (
        <div>
            <h2 className="mb-4 text-lg font-semibold text-foreground">
                <Database className="mr-2 inline h-5 w-5 text-primary" />
                {t("rds.title")}
                <span className="ml-2 text-sm font-normal text-muted-foreground">({instances.length})</span>
            </h2>

            {instances.length === 0 ? (
                <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                    {t("rds.noRds")}
                </div>
            ) : (
                <div className="overflow-hidden rounded-lg border border-border">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-border bg-muted/50">
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.identifier")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.engine")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.class")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.status")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.endpoint")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.storage")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.multiAz")}
                                </th>
                                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                                    {t("rds.columns.age")}
                                </th>
                                <th className="w-8 px-4 py-2.5" />
                            </tr>
                        </thead>
                        <tbody>
                            {[...instances]
                                .sort((a, b) => {
                                    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                                    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                                    return tb - ta;
                                })
                                .map((db) => (
                                    <RdsInstanceRow
                                        key={db.dbInstanceIdentifier}
                                        instance={db}
                                        region={region}
                                        expanded={expandedId === db.dbInstanceIdentifier}
                                        onToggle={() =>
                                            setExpandedId(
                                                expandedId === db.dbInstanceIdentifier ? null : db.dbInstanceIdentifier,
                                            )
                                        }
                                    />
                                ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
});

const RdsInstanceRow = memo(function RdsInstanceRow({
    instance: db,
    expanded,
    onToggle,
    region,
}: {
    instance: RdsInstance;
    expanded: boolean;
    onToggle: () => void;
    region: string;
}) {
    const { t } = useTranslation();
    return (
        <>
            <tr
                onClick={onToggle}
                className="cursor-pointer border-b border-border transition-colors hover:bg-accent/30"
            >
                <td className="px-4 py-2.5 font-medium text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                        {db.dbInstanceIdentifier}
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                openAwsUrl(rdsInstanceUrl(region, db.dbInstanceIdentifier));
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                            title={t("common.openConsole")}
                        >
                            <ExternalLink className="h-3 w-3" />
                        </button>
                    </span>
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">
                    {db.engine} {db.engineVersion}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">{db.dbInstanceClass}</td>
                <td className="px-4 py-2.5">
                    <StatusBadge status={rdsStatusColor(db.status)} />
                </td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                    {db.endpoint ? `${db.endpoint}:${db.port}` : "—"}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">
                    {db.allocatedStorage} {t("common.gb")} {db.storageType}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">{db.multiAz ? t("common.yes") : t("common.no")}</td>
                <td className="px-4 py-2.5 text-xs text-muted-foreground">
                    {db.createdAt ? formatAge(db.createdAt) : "—"}
                </td>
                <td className="px-4 py-2.5">
                    <ChevronDown
                        className={cn("h-4 w-4 text-muted-foreground transition-transform", expanded && "rotate-180")}
                    />
                </td>
            </tr>

            {expanded && (
                <tr className="border-b border-border">
                    <td colSpan={9} className="px-4 py-4">
                        {db.status !== "available" ? (
                            <div className="text-xs text-muted-foreground italic">
                                {t("rds.metricsUnavailable", { status: db.status })}
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                                    <span>
                                        {t("rds.az")}{" "}
                                        <span className="font-mono text-foreground">
                                            {db.availabilityZone}
                                            {db.secondaryAvailabilityZone ? `, ${db.secondaryAvailabilityZone}` : ""}
                                        </span>
                                    </span>
                                    <span>
                                        {t("rds.user")}{" "}
                                        <span className="font-mono text-foreground">{db.masterUsername}</span>
                                    </span>
                                    <span>
                                        {t("rds.encrypted")}{" "}
                                        <span className="text-foreground">
                                            {db.storageEncrypted ? t("common.yes") : t("common.no")}
                                        </span>
                                    </span>
                                    <span>
                                        {t("rds.public")}{" "}
                                        <span className="text-foreground">
                                            {db.publiclyAccessible ? t("common.yes") : t("common.no")}
                                        </span>
                                    </span>
                                </div>
                                <RdsMetricsChart dbInstanceIdentifier={db.dbInstanceIdentifier} />
                            </div>
                        )}
                    </td>
                </tr>
            )}
        </>
    );
});
