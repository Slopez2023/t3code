import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

export const MISSION_CONTROL_STORAGE_KEY = "slate:mission-control-state:v1";
export const MISSION_CONTROL_STORAGE_VERSION = 1;

export const MISSION_VIEW_MODES = ["focus", "flow"] as const;
export type MissionViewMode = (typeof MISSION_VIEW_MODES)[number];

export const MISSION_WORK_ITEM_STATUSES = [
  "queued",
  "active",
  "review",
  "blocked",
  "done",
] as const;
export type MissionWorkItemStatus = (typeof MISSION_WORK_ITEM_STATUSES)[number];

export interface MissionWorkItem {
  readonly id: string;
  readonly title: string;
  readonly status: MissionWorkItemStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt: string | null;
}

export interface MissionProjectState {
  readonly goal: string;
  readonly viewMode: MissionViewMode;
  readonly workItems: ReadonlyArray<MissionWorkItem>;
}

export interface PersistedMissionControlState {
  readonly byProjectKey?: Readonly<Record<string, unknown>>;
}

export type MissionWorkItemMoveDirection = "up" | "down";
export type MissionTimestampInput = string | Date;

export interface CreateMissionWorkItemOptions {
  readonly id?: string;
  readonly now?: MissionTimestampInput;
}

export interface MissionControlStoreState {
  readonly byProjectKey: Record<string, MissionProjectState>;
  readonly setGoal: (projectKey: string, goal: string) => void;
  readonly setViewMode: (projectKey: string, viewMode: MissionViewMode) => void;
  readonly addWorkItem: (
    projectKey: string,
    title: string,
    options?: CreateMissionWorkItemOptions,
  ) => string | null;
  readonly renameWorkItem: (
    projectKey: string,
    workItemId: string,
    title: string,
    now?: MissionTimestampInput,
  ) => void;
  readonly setWorkItemStatus: (
    projectKey: string,
    workItemId: string,
    status: MissionWorkItemStatus,
    now?: MissionTimestampInput,
  ) => void;
  readonly removeWorkItem: (projectKey: string, workItemId: string) => void;
  readonly moveWorkItem: (
    projectKey: string,
    workItemId: string,
    direction: MissionWorkItemMoveDirection,
  ) => void;
}

const EMPTY_MISSION_PROJECT_STATE: MissionProjectState = Object.freeze({
  goal: "",
  viewMode: "focus",
  workItems: Object.freeze([]),
});

const VIEW_MODE_SET = new Set<string>(MISSION_VIEW_MODES);
const WORK_ITEM_STATUS_SET = new Set<string>(MISSION_WORK_ITEM_STATUSES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function normalizeGoal(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function mutationTimestamp(now: MissionTimestampInput | undefined): string | null {
  return normalizeIsoTimestamp(now ?? new Date());
}

function newMissionWorkItemId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createMissionWorkItem(
  title: string,
  options: CreateMissionWorkItemOptions = {},
): MissionWorkItem | null {
  const normalizedTitle = normalizeNonEmptyString(title);
  const id =
    options.id === undefined ? newMissionWorkItemId() : normalizeNonEmptyString(options.id);
  const now = mutationTimestamp(options.now);
  if (!normalizedTitle || !id || !now) return null;

  return {
    id,
    title: normalizedTitle,
    status: "queued",
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

export function renameMissionWorkItem(
  workItem: MissionWorkItem,
  title: string,
  now?: MissionTimestampInput,
): MissionWorkItem {
  const normalizedTitle = normalizeNonEmptyString(title);
  if (!normalizedTitle || normalizedTitle === workItem.title) return workItem;
  const updatedAt = mutationTimestamp(now);
  if (!updatedAt) return workItem;
  return { ...workItem, title: normalizedTitle, updatedAt };
}

export function transitionMissionWorkItem(
  workItem: MissionWorkItem,
  status: MissionWorkItemStatus,
  now?: MissionTimestampInput,
): MissionWorkItem {
  if (!WORK_ITEM_STATUS_SET.has(status) || status === workItem.status) return workItem;
  const updatedAt = mutationTimestamp(now);
  if (!updatedAt) return workItem;

  return {
    ...workItem,
    status,
    updatedAt,
    completedAt: status === "done" ? updatedAt : null,
  };
}

export function moveMissionWorkItem(
  workItems: ReadonlyArray<MissionWorkItem>,
  workItemId: string,
  direction: MissionWorkItemMoveDirection,
): ReadonlyArray<MissionWorkItem> {
  if (direction !== "up" && direction !== "down") return workItems;
  const currentIndex = workItems.findIndex((workItem) => workItem.id === workItemId);
  if (currentIndex < 0) return workItems;
  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= workItems.length) return workItems;

  const next = [...workItems];
  const current = next[currentIndex]!;
  next[currentIndex] = next[targetIndex]!;
  next[targetIndex] = current;
  return next;
}

function sanitizeMissionWorkItem(value: unknown): MissionWorkItem | null {
  if (!isRecord(value)) return null;
  const id = normalizeNonEmptyString(value.id);
  const title = normalizeNonEmptyString(value.title);
  const createdAt = normalizeIsoTimestamp(value.createdAt);
  if (!id || !title || !createdAt) return null;

  const status =
    typeof value.status === "string" && WORK_ITEM_STATUS_SET.has(value.status)
      ? (value.status as MissionWorkItemStatus)
      : "queued";
  const updatedAt = normalizeIsoTimestamp(value.updatedAt) ?? createdAt;
  const completedAt =
    status === "done" ? (normalizeIsoTimestamp(value.completedAt) ?? updatedAt) : null;

  return { id, title, status, createdAt, updatedAt, completedAt };
}

export function sanitizeMissionProjectState(value: unknown): MissionProjectState {
  if (!isRecord(value)) return EMPTY_MISSION_PROJECT_STATE;
  const viewMode =
    typeof value.viewMode === "string" && VIEW_MODE_SET.has(value.viewMode)
      ? (value.viewMode as MissionViewMode)
      : "focus";
  const seenIds = new Set<string>();
  const workItems = Array.isArray(value.workItems)
    ? value.workItems.flatMap((candidate) => {
        const workItem = sanitizeMissionWorkItem(candidate);
        if (!workItem || seenIds.has(workItem.id)) return [];
        seenIds.add(workItem.id);
        return [workItem];
      })
    : [];

  return {
    goal: normalizeGoal(value.goal),
    viewMode,
    workItems,
  };
}

export function migratePersistedMissionControlState(
  persistedState: unknown,
): Pick<MissionControlStoreState, "byProjectKey"> {
  if (!isRecord(persistedState) || !isRecord(persistedState.byProjectKey)) {
    return { byProjectKey: {} };
  }

  const byProjectKey: Record<string, MissionProjectState> = {};
  for (const [rawProjectKey, rawProjectState] of Object.entries(persistedState.byProjectKey)) {
    const projectKey = normalizeNonEmptyString(rawProjectKey);
    if (!projectKey || !isRecord(rawProjectState)) continue;
    byProjectKey[projectKey] = sanitizeMissionProjectState(rawProjectState);
  }
  return { byProjectKey };
}

function updateProject(
  byProjectKey: Record<string, MissionProjectState>,
  rawProjectKey: string,
  updater: (current: MissionProjectState) => MissionProjectState,
): Record<string, MissionProjectState> {
  const projectKey = normalizeNonEmptyString(rawProjectKey);
  if (!projectKey) return byProjectKey;
  const current = byProjectKey[projectKey] ?? EMPTY_MISSION_PROJECT_STATE;
  const next = updater(current);
  if (next === current) return byProjectKey;
  return { ...byProjectKey, [projectKey]: next };
}

function updateWorkItem(
  project: MissionProjectState,
  workItemId: string,
  updater: (workItem: MissionWorkItem) => MissionWorkItem,
): MissionProjectState {
  const index = project.workItems.findIndex((workItem) => workItem.id === workItemId);
  if (index < 0) return project;
  const current = project.workItems[index]!;
  const next = updater(current);
  if (next === current) return project;
  const workItems = [...project.workItems];
  workItems[index] = next;
  return { ...project, workItems };
}

export const useMissionControlStore = create<MissionControlStoreState>()(
  persist(
    (set) => ({
      byProjectKey: {},
      setGoal: (projectKey, goal) =>
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (current) => {
            return goal === current.goal ? current : { ...current, goal };
          }),
        })),
      setViewMode: (projectKey, viewMode) =>
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (current) =>
            VIEW_MODE_SET.has(viewMode) && viewMode !== current.viewMode
              ? { ...current, viewMode }
              : current,
          ),
        })),
      addWorkItem: (projectKey, title, options) => {
        const workItem = createMissionWorkItem(title, options);
        if (!workItem || !normalizeNonEmptyString(projectKey)) return null;
        let added = false;
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (current) => {
            if (current.workItems.some((candidate) => candidate.id === workItem.id)) return current;
            added = true;
            return { ...current, workItems: [...current.workItems, workItem] };
          }),
        }));
        return added ? workItem.id : null;
      },
      renameWorkItem: (projectKey, workItemId, title, now) =>
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (project) =>
            updateWorkItem(project, workItemId, (workItem) =>
              renameMissionWorkItem(workItem, title, now),
            ),
          ),
        })),
      setWorkItemStatus: (projectKey, workItemId, status, now) =>
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (project) =>
            updateWorkItem(project, workItemId, (workItem) =>
              transitionMissionWorkItem(workItem, status, now),
            ),
          ),
        })),
      removeWorkItem: (projectKey, workItemId) =>
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (project) => {
            const index = project.workItems.findIndex((workItem) => workItem.id === workItemId);
            if (index < 0) return project;
            const workItems = [...project.workItems];
            workItems.splice(index, 1);
            return { ...project, workItems };
          }),
        })),
      moveWorkItem: (projectKey, workItemId, direction) =>
        set((state) => ({
          byProjectKey: updateProject(state.byProjectKey, projectKey, (project) => {
            const workItems = moveMissionWorkItem(project.workItems, workItemId, direction);
            return workItems === project.workItems ? project : { ...project, workItems };
          }),
        })),
    }),
    {
      name: MISSION_CONTROL_STORAGE_KEY,
      version: MISSION_CONTROL_STORAGE_VERSION,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({ byProjectKey: state.byProjectKey }),
      migrate: migratePersistedMissionControlState,
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...migratePersistedMissionControlState(persistedState),
      }),
    },
  ),
);

export function selectMissionProjectState(
  byProjectKey: Readonly<Record<string, MissionProjectState>>,
  projectKey: string | null | undefined,
): MissionProjectState {
  if (!projectKey) return EMPTY_MISSION_PROJECT_STATE;
  return byProjectKey[projectKey] ?? EMPTY_MISSION_PROJECT_STATE;
}

export function selectMissionAttentionCount(project: MissionProjectState): number {
  return project.workItems.filter(
    (workItem) => workItem.status === "blocked" || workItem.status === "review",
  ).length;
}

function localDateKey(value: MissionTimestampInput): string | null {
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function selectMissionCompletedToday(
  project: MissionProjectState,
  now: MissionTimestampInput = new Date(),
): ReadonlyArray<MissionWorkItem> {
  const today = localDateKey(now);
  if (!today) return [];
  return project.workItems.filter(
    (workItem) =>
      workItem.status === "done" &&
      workItem.completedAt !== null &&
      localDateKey(workItem.completedAt) === today,
  );
}
