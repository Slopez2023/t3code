import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  MISSION_CONTROL_STORAGE_KEY,
  createMissionWorkItem,
  migratePersistedMissionControlState,
  moveMissionWorkItem,
  renameMissionWorkItem,
  selectMissionAttentionCount,
  selectMissionCompletedToday,
  selectMissionProjectState,
  transitionMissionWorkItem,
  useMissionControlStore,
} from "./missionControlStore";

const PROJECT_A = "environment-a:project-1";
const PROJECT_B = "environment-b:project-1";
const CREATED_AT = "2026-07-15T13:00:00.000Z";

function item(id: string, title = id, createdAt = CREATED_AT) {
  const workItem = createMissionWorkItem(title, { id, now: createdAt });
  if (!workItem) throw new Error("Expected a valid mission work item.");
  return workItem;
}

beforeEach(async () => {
  useMissionControlStore.setState({ byProjectKey: {} });
  await useMissionControlStore.persist.clearStorage();
});

afterEach(() => {
  useMissionControlStore.setState({ byProjectKey: {} });
});

describe("missionControlStore project state", () => {
  it("isolates projects even when their raw project ids match", () => {
    const store = useMissionControlStore.getState();
    store.setGoal(PROJECT_A, "Ship Mission Control");
    store.setViewMode(PROJECT_A, "flow");
    store.addWorkItem(PROJECT_A, "Build the panel", { id: "task-a", now: CREATED_AT });
    store.setGoal(PROJECT_B, "Inspect AutoShop");
    store.addWorkItem(PROJECT_B, "Map the repo", { id: "task-b", now: CREATED_AT });

    expect(
      selectMissionProjectState(useMissionControlStore.getState().byProjectKey, PROJECT_A),
    ).toMatchObject({
      goal: "Ship Mission Control",
      viewMode: "flow",
      workItems: [{ id: "task-a", title: "Build the panel" }],
    });
    expect(
      selectMissionProjectState(useMissionControlStore.getState().byProjectKey, PROJECT_B),
    ).toMatchObject({
      goal: "Inspect AutoShop",
      viewMode: "focus",
      workItems: [{ id: "task-b", title: "Map the repo" }],
    });
  });

  it("preserves spaces while Stephen is typing the project goal", () => {
    const store = useMissionControlStore.getState();
    store.setGoal(PROJECT_A, "Make daily work ");

    expect(
      selectMissionProjectState(useMissionControlStore.getState().byProjectKey, PROJECT_A).goal,
    ).toBe("Make daily work ");
  });

  it("saves only durable project data, including focus and flow modes", async () => {
    const store = useMissionControlStore.getState();
    store.setViewMode(PROJECT_A, "flow");
    store.setViewMode(PROJECT_B, "focus");
    store.addWorkItem(PROJECT_A, "Persist me", { id: "persisted", now: CREATED_AT });
    store.addWorkItem(PROJECT_B, "Keep focus", { id: "focused", now: CREATED_AT });

    const storage = useMissionControlStore.persist.getOptions().storage;
    const persisted = await storage?.getItem(MISSION_CONTROL_STORAGE_KEY);

    expect(persisted).toMatchObject({
      state: {
        byProjectKey: {
          [PROJECT_A]: {
            viewMode: "flow",
            workItems: [{ id: "persisted" }],
          },
          [PROJECT_B]: {
            viewMode: "focus",
            workItems: [{ id: "focused" }],
          },
        },
      },
    });
    expect(JSON.stringify(persisted)).not.toContain("setGoal");
  });

  it("does not create state for blank project keys, blank titles, or invalid ids", () => {
    const store = useMissionControlStore.getState();
    expect(store.addWorkItem(PROJECT_A, "   ", { id: "task", now: CREATED_AT })).toBeNull();
    expect(store.addWorkItem("   ", "Task", { id: "task", now: CREATED_AT })).toBeNull();
    expect(store.addWorkItem(PROJECT_A, "Task", { id: "   ", now: CREATED_AT })).toBeNull();
    store.setGoal(" ", "Goal");
    store.setViewMode(" ", "flow");

    expect(useMissionControlStore.getState().byProjectKey).toEqual({});
  });
});

describe("mission work item transitions", () => {
  it("trims titles and updates completion timestamps across status changes", () => {
    const queued = createMissionWorkItem("  Build task engine  ", {
      id: " task-1 ",
      now: CREATED_AT,
    });
    expect(queued).toEqual({
      id: "task-1",
      title: "Build task engine",
      status: "queued",
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      completedAt: null,
    });

    const active = transitionMissionWorkItem(queued!, "active", "2026-07-15T14:00:00.000Z");
    const done = transitionMissionWorkItem(active, "done", "2026-07-15T15:00:00.000Z");
    const reopened = transitionMissionWorkItem(done, "review", "2026-07-15T16:00:00.000Z");

    expect(active).toMatchObject({
      status: "active",
      updatedAt: "2026-07-15T14:00:00.000Z",
      completedAt: null,
    });
    expect(done).toMatchObject({
      status: "done",
      updatedAt: "2026-07-15T15:00:00.000Z",
      completedAt: "2026-07-15T15:00:00.000Z",
    });
    expect(reopened).toMatchObject({
      status: "review",
      updatedAt: "2026-07-15T16:00:00.000Z",
      completedAt: null,
    });
    expect(transitionMissionWorkItem(reopened, "review", "2026-07-15T17:00:00.000Z")).toBe(
      reopened,
    );
  });

  it("renames valid items but ignores blank or unchanged titles", () => {
    const original = item("task-1", "Original");
    const renamed = renameMissionWorkItem(original, "  Better title ", "2026-07-15T14:00:00Z");

    expect(renamed).toMatchObject({
      title: "Better title",
      updatedAt: "2026-07-15T14:00:00.000Z",
    });
    expect(renameMissionWorkItem(renamed, "   ", "2026-07-15T15:00:00Z")).toBe(renamed);
    expect(renameMissionWorkItem(renamed, "Better title", "2026-07-15T15:00:00Z")).toBe(renamed);
  });

  it("allows more than one active item and ignores unknown ids", () => {
    const store = useMissionControlStore.getState();
    store.addWorkItem(PROJECT_A, "First", { id: "first", now: CREATED_AT });
    store.addWorkItem(PROJECT_A, "Second", { id: "second", now: CREATED_AT });
    store.setWorkItemStatus(PROJECT_A, "first", "active", "2026-07-15T14:00:00Z");
    store.setWorkItemStatus(PROJECT_A, "second", "active", "2026-07-15T14:01:00Z");
    const beforeUnknownChanges = useMissionControlStore.getState().byProjectKey;
    store.setWorkItemStatus(PROJECT_A, "missing", "done", "2026-07-15T14:02:00Z");
    store.renameWorkItem(PROJECT_A, "missing", "Nothing", "2026-07-15T14:02:00Z");

    expect(
      selectMissionProjectState(useMissionControlStore.getState().byProjectKey, PROJECT_A)
        .workItems,
    ).toMatchObject([
      { id: "first", status: "active" },
      { id: "second", status: "active" },
    ]);
    expect(useMissionControlStore.getState().byProjectKey).toBe(beforeUnknownChanges);
  });
});

describe("mission work item ordering", () => {
  it("moves work items up and down without removing history", () => {
    const workItems = [item("one"), item("two"), item("three")];
    const movedUp = moveMissionWorkItem(workItems, "three", "up");
    const movedDown = moveMissionWorkItem(movedUp, "one", "down");

    expect(movedUp.map(({ id }) => id)).toEqual(["one", "three", "two"]);
    expect(movedDown.map(({ id }) => id)).toEqual(["three", "one", "two"]);
    expect(movedDown).toHaveLength(3);
    expect(moveMissionWorkItem(movedDown, "three", "up")).toBe(movedDown);
    expect(moveMissionWorkItem(movedDown, "missing", "down")).toBe(movedDown);
  });
});

describe("mission work item removal", () => {
  it("removes only the selected project item while preserving other history", async () => {
    const store = useMissionControlStore.getState();
    store.addWorkItem(PROJECT_A, "Remove me", { id: "remove", now: CREATED_AT });
    store.addWorkItem(PROJECT_A, "Keep completed", { id: "keep", now: CREATED_AT });
    store.setWorkItemStatus(PROJECT_A, "keep", "done", "2026-07-15T15:00:00Z");
    store.addWorkItem(PROJECT_B, "Other project", { id: "other", now: CREATED_AT });

    const keptItem = selectMissionProjectState(
      useMissionControlStore.getState().byProjectKey,
      PROJECT_A,
    ).workItems[1];
    const otherProject = selectMissionProjectState(
      useMissionControlStore.getState().byProjectKey,
      PROJECT_B,
    );

    store.removeWorkItem(PROJECT_A, "remove");

    const state = useMissionControlStore.getState();
    expect(selectMissionProjectState(state.byProjectKey, PROJECT_A).workItems).toEqual([keptItem]);
    expect(selectMissionProjectState(state.byProjectKey, PROJECT_B)).toBe(otherProject);

    const storage = useMissionControlStore.persist.getOptions().storage;
    const persisted = await storage?.getItem(MISSION_CONTROL_STORAGE_KEY);
    expect(persisted).toMatchObject({
      state: {
        byProjectKey: {
          [PROJECT_A]: {
            workItems: [
              {
                id: "keep",
                status: "done",
                completedAt: "2026-07-15T15:00:00.000Z",
              },
            ],
          },
          [PROJECT_B]: { workItems: [{ id: "other" }] },
        },
      },
    });
  });

  it("ignores unknown work item ids without creating or changing project state", () => {
    const store = useMissionControlStore.getState();
    store.addWorkItem(PROJECT_A, "Keep me", { id: "keep", now: CREATED_AT });
    const before = useMissionControlStore.getState().byProjectKey;

    store.removeWorkItem(PROJECT_A, "missing");
    store.removeWorkItem("missing-project", "missing");

    expect(useMissionControlStore.getState().byProjectKey).toBe(before);
  });
});

describe("mission persistence migration", () => {
  it("sanitizes malformed projects and items while preserving valid history and order", () => {
    const migrated = migratePersistedMissionControlState({
      byProjectKey: {
        [PROJECT_A]: {
          goal: "  Ship it  ",
          viewMode: "invalid",
          workItems: [
            {
              id: " one ",
              title: " First ",
              status: "done",
              createdAt: CREATED_AT,
              updatedAt: "bad-date",
              completedAt: null,
            },
            {
              id: "two",
              title: "Second",
              status: "unknown",
              createdAt: "2026-07-15T13:05:00Z",
              updatedAt: "2026-07-15T13:06:00Z",
              completedAt: "2026-07-15T13:07:00Z",
            },
            { id: "two", title: "Duplicate", createdAt: CREATED_AT },
            { id: "missing-title", createdAt: CREATED_AT },
            "not-an-item",
          ],
        },
        [PROJECT_B]: "not-a-project",
        " ": { goal: "ignored" },
      },
    });

    expect(migrated).toEqual({
      byProjectKey: {
        [PROJECT_A]: {
          goal: "Ship it",
          viewMode: "focus",
          workItems: [
            {
              id: "one",
              title: "First",
              status: "done",
              createdAt: CREATED_AT,
              updatedAt: CREATED_AT,
              completedAt: CREATED_AT,
            },
            {
              id: "two",
              title: "Second",
              status: "queued",
              createdAt: "2026-07-15T13:05:00.000Z",
              updatedAt: "2026-07-15T13:06:00.000Z",
              completedAt: null,
            },
          ],
        },
      },
    });
    expect(migratePersistedMissionControlState(null)).toEqual({ byProjectKey: {} });
    expect(migratePersistedMissionControlState({ byProjectKey: [] })).toEqual({
      byProjectKey: {},
    });
  });
});

describe("mission selectors", () => {
  it("counts review and blocked attention and returns only work completed today", () => {
    const review = transitionMissionWorkItem(item("review"), "review", "2026-07-15T13:10:00Z");
    const blocked = transitionMissionWorkItem(item("blocked"), "blocked", "2026-07-15T13:20:00Z");
    const doneToday = transitionMissionWorkItem(item("today"), "done", "2026-07-15T14:00:00Z");
    const doneYesterday = transitionMissionWorkItem(
      item("yesterday", "yesterday", "2026-07-14T13:00:00Z"),
      "done",
      "2026-07-14T14:00:00Z",
    );
    const project = {
      goal: "Goal",
      viewMode: "focus" as const,
      workItems: [review, blocked, doneToday, doneYesterday],
    };

    expect(selectMissionAttentionCount(project)).toBe(2);
    expect(
      selectMissionCompletedToday(project, "2026-07-15T18:00:00Z").map(({ id }) => id),
    ).toEqual(["today"]);
    expect(selectMissionCompletedToday(project, "not-a-date")).toEqual([]);
  });
});
