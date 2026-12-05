import { describe, expect, it } from "vitest";
import { BrowserSettingsStore } from "../src/adapters/storage/browser-settings-store";

describe("BrowserSettingsStore", () => {
  it("returns null for missing connection and selection data", async () => {
    const store = new BrowserSettingsStore();
    expect(await store.getConnection()).toBeNull();
    expect(await store.getLastSelection()).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it.each(["connection", "last-selection"])("removes corrupt %s data without changing other settings", async (name) => {
    const namespace = "tempough:v1:corrupt:user";
    const store = new BrowserSettingsStore(namespace);
    const connection = { apiRoot: "https://example.test/api/v1", token: "token" };
    const selection = { projectId: 1, taskId: 2 };
    await store.setConnection(connection);
    await store.setLastSelection(selection);
    window.localStorage.setItem(`${namespace}:${name}`, "{broken json");

    if (name === "connection") {
      expect(await store.getConnection()).toBeNull();
      expect(await store.getLastSelection()).toEqual(selection);
    } else {
      expect(await store.getLastSelection()).toBeNull();
      expect(await store.getConnection()).toEqual(connection);
    }
    expect(window.localStorage.getItem(`${namespace}:${name}`)).toBeNull();
  });

  it("isolates settings by namespace", async () => {
    const first = new BrowserSettingsStore("tempough:v1:one:user");
    const second = new BrowserSettingsStore("tempough:v1:two:user");
    await first.setConnection({ apiRoot: "https://one.test/api/v1", token: "one" });
    await second.setConnection({ apiRoot: "https://two.test/api/v1", token: "two" });
    expect(await first.getConnection()).toEqual({ apiRoot: "https://one.test/api/v1", token: "one" });
    expect(await second.getConnection()).toEqual({ apiRoot: "https://two.test/api/v1", token: "two" });
  });

  it("clears connection without clearing the last selection", async () => {
    const store = new BrowserSettingsStore();
    await store.setConnection({ apiRoot: "https://example.test/api/v1", token: "token" });
    await store.setLastSelection({ projectId: 1, taskId: 2 });
    await store.clearConnection();
    expect(await store.getConnection()).toBeNull();
    expect(await store.getLastSelection()).toEqual({ projectId: 1, taskId: 2 });
  });

  it("clears all settings only in its namespace and can be repeated", async () => {
    const store = new BrowserSettingsStore("tempough:v1:one:user");
    const other = new BrowserSettingsStore("tempough:v1:two:user");
    const connection = { apiRoot: "https://example.test/api/v1", token: "token" };
    const selection = { projectId: 1, taskId: 2 };
    await store.setConnection(connection);
    await store.setLastSelection(selection);
    await other.setConnection(connection);
    await other.setLastSelection(selection);
    await store.clearAll();
    await store.clearAll();

    expect(await store.getConnection()).toBeNull();
    expect(await store.getLastSelection()).toBeNull();
    expect(await other.getConnection()).toEqual(connection);
    expect(await other.getLastSelection()).toEqual(selection);
  });
});
