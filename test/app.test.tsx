import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { TempoughApiError } from "../src/adapters/tempough/fetch-tempough-client";
import type { SettingsStore } from "../src/ports/settings-store";
import type { TempoughClient } from "../src/ports/tempough-client";
import type { WorkItemHost } from "../src/ports/work-item-host";

const host: WorkItemHost = {
  getCurrentWorkItem: async () => ({
    id: 1234,
    title: "Fix health checks",
    type: "Task",
    url: "https://dev.azure.com/example/project/_workitems/edit/1234",
  }),
};

function setup(overrides: {
  store?: Partial<SettingsStore>;
  client?: Partial<TempoughClient>;
  host?: WorkItemHost;
} = {}) {
  const store: SettingsStore = {
    getConnection: async () => ({ apiRoot: "https://example.test/api/v1", token: "secret" }),
    setConnection: vi.fn(),
    getLastSelection: async () => null,
    setLastSelection: vi.fn(),
    clearConnection: vi.fn(),
    clearAll: vi.fn(),
    ...overrides.store,
  };
  const client: TempoughClient = {
    listProjects: vi.fn(async () => [{ id: 10, name: "Platform", code: "PLAT", status: "active" }]),
    listProjectTasks: vi.fn(async () => [{ id: 20, taskId: 30, taskName: "Development", taskBillableDefault: true, phaseId: null, phaseName: null }]),
    createTimeEntry: vi.fn(async (connection, request) => ({ id: 1, ...request })),
    ...overrides.client,
  };
  render(<App host={overrides.host ?? host} store={store} client={client} />);
  return { store, client };
}

async function chooseProjectAndTask() {
  const project = await screen.findByRole("combobox", { name: "Project" });
  await waitFor(() => expect(project).not.toBeDisabled());
  fireEvent.focus(project);
  fireEvent.click(screen.getByRole("option", { name: "PLAT - Platform" }));
  const task = screen.getByRole("combobox", { name: "Task" });
  await waitFor(() => expect(task).not.toBeDisabled());
  fireEvent.focus(task);
  fireEvent.click(screen.getByRole("option", { name: "Development" }));
}

function submitEntry() {
  fireEvent.submit(screen.getByRole("button", { name: "Add entry" }).closest("form")!);
}

describe("App", () => {
  it("shows validated connections as a compact indicator", async () => {
    setup();

    expect(await screen.findByLabelText("Connection validated")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("tests connection fields without saving them", async () => {
    const { client, store } = setup();
    const testButton = await screen.findByRole("button", { name: "Test" });
    await waitFor(() => expect(testButton).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("API root"), { target: { value: "https://new.example.test/api/v1/" } });
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "new-secret" } });
    fireEvent.click(testButton);

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Connection test succeeded"));
    expect(screen.getByRole("status").closest("form")).toHaveClass("settings-grid");
    expect(client.listProjects).toHaveBeenLastCalledWith({
      apiRoot: "https://new.example.test/api/v1",
      token: "new-secret",
    });
    expect(store.setConnection).not.toHaveBeenCalled();
  });

  it("submits an enriched time entry and retains selections", async () => {
    const { client, store } = setup();
    const project = await screen.findByRole("combobox", { name: "Project" });
    await waitFor(() => expect(project).not.toBeDisabled());
    fireEvent.focus(project);
    fireEvent.click(screen.getByRole("option", { name: "PLAT - Platform" }));
    const task = await screen.findByRole("combobox", { name: "Task" });
    await waitFor(() => expect(task).not.toBeDisabled());
    fireEvent.focus(task);
    fireEvent.click(screen.getByRole("option", { name: "Development" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours" }), { target: { value: "1.5" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Reviewed rollout." } });
    fireEvent.click(screen.getByRole("button", { name: "Add entry" }));

    await waitFor(() => expect(client.createTimeEntry).toHaveBeenCalled());
    expect(client.createTimeEntry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        projectId: 10,
        taskId: 30,
        hours: "1.5",
        billable: true,
        notes: "[PLAT #1234 - Fix health checks] Reviewed rollout.",
      }),
    );
    expect(store.setLastSelection).toHaveBeenCalledWith({ projectId: 10, taskId: 30 });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Time entry created"));
    expect(screen.getByRole("combobox", { name: "Project" })).toHaveValue("PLAT - Platform");
    expect(screen.getByRole("combobox", { name: "Task" })).toHaveValue("Development");
    expect(screen.getByRole("spinbutton", { name: "Hours" })).toHaveValue(null);
  });

  it("saves normalized connection fields and validates the saved connection", async () => {
    const { store, client } = setup({ store: { getConnection: async () => null } });
    const save = screen.getByRole("button", { name: "Save" });
    fireEvent.change(screen.getByLabelText("API root"), { target: { value: "https://new.example.test/api/v1///" } });
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: " new-token " } });
    fireEvent.click(save);

    expect(await screen.findByRole("status")).toHaveTextContent("Connection saved");
    expect(await screen.findByLabelText("Connection validated")).toBeInTheDocument();
    const connection = { apiRoot: "https://new.example.test/api/v1", token: "new-token" };
    expect(store.setConnection).toHaveBeenCalledWith(connection);
    expect(client.listProjects).toHaveBeenCalledWith(connection);
  });

  it("reports connection persistence failure without replacing the saved connection", async () => {
    const { store, client } = setup({
      store: { setConnection: vi.fn().mockRejectedValue(new Error("Settings unavailable")) },
    });
    await screen.findByLabelText("Connection validated");
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "replacement" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Settings unavailable");
    expect(store.setConnection).toHaveBeenCalledTimes(1);
    expect(client.listProjects).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each([
    ["https://example.test", "token", "API root must end with /api/v1."],
    ["https://example.test/api/v1", "   ", "API token is required."],
  ])("rejects invalid connection fields (%s)", async (root, token, error) => {
    const { store } = setup();
    await screen.findByLabelText("Connection validated");
    fireEvent.change(screen.getByLabelText("API root"), { target: { value: root } });
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: token } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(error);
    expect(store.setConnection).not.toHaveBeenCalled();
  });

  it("reports failed connection tests and removes the validation indicator", async () => {
    const listProjects = vi.fn()
      .mockResolvedValueOnce([{ id: 10, name: "Platform", code: "PLAT", status: "active" }])
      .mockRejectedValueOnce(new TempoughApiError("Forbidden", 403, "Token expired"));
    const { store } = setup({ client: { listProjects } });
    await screen.findByLabelText("Connection validated");
    fireEvent.click(screen.getByRole("button", { name: "Test" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden Token expired");
    expect(screen.queryByLabelText("Connection validated")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Test" })).not.toBeDisabled();
    expect(store.setConnection).not.toHaveBeenCalled();
  });

  it("fades and clears a successful connection-test message", async () => {
    setup();
    await screen.findByLabelText("Connection validated");
    vi.useFakeTimers();
    try {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Test" })));
      expect(screen.getByRole("status")).toHaveTextContent("Connection test succeeded");
      act(() => vi.advanceTimersByTime(3_000));
      expect(screen.getByRole("status")).toHaveClass("connection-message-fading");
      act(() => vi.advanceTimersByTime(500));
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the connection and disables entry controls without clearing remembered selections", async () => {
    const { store } = setup();
    await chooseProjectAndTask();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Connection cleared");
    expect(store.clearConnection).toHaveBeenCalledTimes(1);
    expect(store.clearAll).not.toHaveBeenCalled();
    expect(screen.getByLabelText("API token")).toHaveValue("");
    expect(screen.queryByLabelText("Connection validated")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Project" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Project" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Task" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Add entry" })).toBeDisabled();
  });

  it("reports project loading errors and releases the busy state", async () => {
    setup({ client: { listProjects: vi.fn().mockRejectedValue(new Error("Projects unavailable")) } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Projects unavailable");
    await waitFor(() => expect(screen.getByRole("button", { name: "Test" })).not.toBeDisabled());
    expect(screen.queryByLabelText("Connection validated")).not.toBeInTheDocument();
    fireEvent.focus(screen.getByRole("combobox", { name: "Project" }));
    expect(screen.getByText("No matches")).toBeInTheDocument();
  });

  it("reports task loading errors without allowing an incomplete entry", async () => {
    const { client } = setup({
      client: { listProjectTasks: vi.fn().mockRejectedValue(new Error("Tasks unavailable")) },
    });
    await screen.findByLabelText("Connection validated");
    fireEvent.focus(screen.getByRole("combobox", { name: "Project" }));
    fireEvent.click(screen.getByRole("option", { name: "PLAT - Platform" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tasks unavailable");
    await waitFor(() => expect(screen.getByRole("button", { name: "Add entry" })).not.toBeDisabled());
    submitEntry();
    expect(screen.getByRole("alert")).toHaveTextContent("Select a project and task");
    expect(client.createTimeEntry).not.toHaveBeenCalled();
  });

  it("restores valid selections using task IDs rather than project-task IDs", async () => {
    const { client } = setup({ store: { getLastSelection: async () => ({ projectId: 10, taskId: 30 }) } });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Task" })).toHaveValue("Development"));
    expect(screen.getByRole("combobox", { name: "Project" })).toHaveValue("PLAT - Platform");
    expect(client.listProjectTasks).toHaveBeenCalledWith(expect.anything(), 10);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours" }), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-01" } });
    submitEntry();
    await waitFor(() => expect(client.createTimeEntry).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({ projectId: 10, taskId: 30, date: "2026-12-01" }),
    ));
  });

  it.each([
    [999, 30, "", true],
    [10, 999, "PLAT - Platform", false],
  ])("discards stale saved selections (%s, %s)", async (projectId, taskId, projectLabel, taskDisabled) => {
    const { client } = setup({ store: { getLastSelection: async () => ({ projectId, taskId }) } });
    await screen.findByLabelText("Connection validated");
    await waitFor(() => expect(screen.getByRole("button", { name: "Add entry" })).not.toBeDisabled());
    expect(screen.getByRole("combobox", { name: "Project" })).toHaveValue(projectLabel);
    expect(screen.getByRole("combobox", { name: "Task" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Task" }).hasAttribute("disabled")).toBe(taskDisabled);
    submitEntry();
    expect(screen.getByRole("alert")).toHaveTextContent("Select a project and task");
    expect(client.createTimeEntry).not.toHaveBeenCalled();
  });

  it.each(["", "0", "-1", "24.01", "1.234", "1e1"])("rejects invalid hours %s", async (hours) => {
    const { client, store } = setup();
    await chooseProjectAndTask();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours" }), { target: { value: hours } });
    submitEntry();

    expect(screen.getByRole("alert")).toHaveTextContent("Hours must be greater than zero, at most 24, and use no more than two decimal places");
    expect(client.createTimeEntry).not.toHaveBeenCalled();
    expect(store.setLastSelection).not.toHaveBeenCalled();
  });

  it("retains input after a failed submission and allows a retry", async () => {
    const createTimeEntry = vi.fn()
      .mockRejectedValueOnce(new TempoughApiError("Service unavailable", 503, "Try again"))
      .mockResolvedValueOnce({ id: 1 });
    const { store } = setup({ client: { createTimeEntry } });
    await chooseProjectAndTask();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours" }), { target: { value: "24" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Keep these notes" } });
    submitEntry();

    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable Try again");
    expect(screen.getByRole("spinbutton", { name: "Hours" })).toHaveValue(24);
    expect(screen.getByLabelText("Notes")).toHaveValue("Keep these notes");
    expect(screen.getByRole("combobox", { name: "Task" })).toHaveValue("Development");
    expect(store.setLastSelection).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add entry" })).not.toBeDisabled());
    submitEntry();
    expect(await screen.findByRole("status")).toHaveTextContent("Time entry created");
    expect(createTimeEntry).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports initial host failures", async () => {
    setup({ host: { getCurrentWorkItem: vi.fn().mockRejectedValue(new Error("Host unavailable")) } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Host unavailable");
    expect(screen.getByRole("button", { name: "Add entry" })).toBeDisabled();
  });

  it("requires a connection before logging time", async () => {
    const { client } = setup({ store: { getConnection: async () => null } });
    submitEntry();
    expect(screen.getByRole("alert")).toHaveTextContent("Configure a Tempough connection first");
    expect(client.createTimeEntry).not.toHaveBeenCalled();
  });

  it("requires an unsaved work item to be saved", async () => {
    const { client } = setup({
      host: { getCurrentWorkItem: async () => ({ id: null, title: "Unsaved", type: "Task", url: "" }) },
    });
    await screen.findByLabelText("Connection validated");
    expect(screen.getByText("Save the work item before logging time.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add entry" })).toBeDisabled();
    submitEntry();
    expect(screen.getByRole("alert")).toHaveTextContent("Save the work item before logging time");
    expect(client.createTimeEntry).not.toHaveBeenCalled();
  });
});
