import { create } from "zustand";

export type ActiveTab = "services" | "tasks" | "scheduled" | "albnlb" | "nodes" | "ec2rds";

interface NavigationState {
    selectedCluster: string | null;
    selectedService: string | null;
    selectedTaskArn: string | null;
    activeTab: ActiveTab;
    sidebarCollapsed: boolean;
    settingsOpen: boolean;

    selectCluster: (clusterName: string) => void;
    selectService: (serviceName: string) => void;
    setActiveTab: (tab: ActiveTab) => void;
    toggleSidebar: () => void;
    setSettingsOpen: (open: boolean) => void;
    goBack: () => void;
}

export const useNavigationStore = create<NavigationState>((set) => ({
    selectedCluster: null,
    selectedService: null,
    selectedTaskArn: null,
    activeTab: "services",
    sidebarCollapsed: false,
    settingsOpen: false,

    selectCluster: (clusterName) =>
        set({ selectedCluster: clusterName, selectedService: null, selectedTaskArn: null, activeTab: "services" }),

    selectService: (serviceName) => set({ selectedService: serviceName, selectedTaskArn: null, activeTab: "tasks" }),

    setActiveTab: (tab) => set({ activeTab: tab }),

    toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

    setSettingsOpen: (open) => set({ settingsOpen: open }),

    goBack: () =>
        set((s) => {
            if (s.selectedTaskArn) return { selectedTaskArn: null, activeTab: "tasks" };
            if (s.selectedService) return { selectedService: null, activeTab: "services" };
            return {};
        }),
}));
