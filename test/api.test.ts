import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FetchTempoughClient,
  formatApiError,
  normalizeApiRoot,
  TempoughApiError,
} from "../src/adapters/tempough/fetch-tempough-client";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const connection = { apiRoot: "https://example.test/api/v1", token: "token" };

describe("Tempough API", () => {
  it("requires an API v1 root", () => {
    expect(normalizeApiRoot("https://example.test/api/v1/")).toBe("https://example.test/api/v1");
    expect(() => normalizeApiRoot("https://example.test")).toThrow("must end with /api/v1");
  });

  it("filters inactive projects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify([
      { id: 1, name: "Active", code: "A", status: "active" },
      { id: 2, name: "Old", code: "O", status: "archived" },
    ]), { status: 200 })));
    const client = new FetchTempoughClient();
    await expect(client.listProjects({ apiRoot: "https://example.test/api/v1", token: "token" }))
      .resolves.toEqual([{ id: 1, name: "Active", code: "A", status: "active" }]);
  });

  it("uses a same-origin transport root without changing connection validation", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = new FetchTempoughClient("http://localhost:5173/__tempough");
    await client.listProjects({ apiRoot: "https://api.example.test/api/v1", token: "token" });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:5173/__tempough/projects/",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer token" }),
      }),
    );
  });

  it("preserves an API error response body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"detail":"No access"}', {
      status: 403,
      statusText: "Forbidden",
    })));
    const client = new FetchTempoughClient();
    await expect(client.listProjects({ apiRoot: "https://example.test/api/v1", token: "token" }))
      .rejects.toEqual(expect.objectContaining<Partial<TempoughApiError>>({
        status: 403,
        responseBody: '{"detail":"No access"}',
      }));
  });

  it("fetches tasks for the requested project without filtering their metadata", async () => {
    const tasks = [{
      id: 20, taskId: 30, taskName: "Development", taskBillableDefault: false,
      phaseId: 40, phaseName: "Delivery",
    }];
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(tasks)));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new FetchTempoughClient().listProjectTasks(connection, 10)).resolves.toEqual(tasks);
    expect(fetchMock).toHaveBeenCalledWith(
      `${connection.apiRoot}/projects/10/tasks/`,
      expect.objectContaining({
        headers: {
          Accept: "application/json",
          Authorization: ["Bearer", connection.token].join(" "),
        },
      }),
    );
  });

  it("posts all time entry fields as JSON with authorization and content headers", async () => {
    const entry = {
      projectId: 10, taskId: 30, date: "2026-12-01", hours: "1.25",
      notes: "Work item notes", billable: false,
    };
    const result = { id: 99, ...entry };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(result), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(new FetchTempoughClient().createTimeEntry(connection, entry)).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(`${connection.apiRoot}/time-entries/`, {
      method: "POST",
      body: JSON.stringify(entry),
      headers: {
        Accept: "application/json",
        Authorization: ["Bearer", connection.token].join(" "),
        "Content-Type": "application/json",
      },
    });
  });

  it("accepts successful empty responses without trying to parse JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(new FetchTempoughClient().createTimeEntry(connection, {
      projectId: 1, taskId: 2, date: "2026-12-01", hours: "1", notes: "", billable: true,
    })).resolves.toBeUndefined();
  });

  it("preserves empty error bodies and propagates malformed JSON and network errors", async () => {
    const networkError = new TypeError("Network unavailable");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 500, statusText: "Server Error" }))
      .mockResolvedValueOnce(new Response("not json"))
      .mockRejectedValueOnce(networkError));
    const client = new FetchTempoughClient();
    await expect(client.listProjectTasks(connection, 1)).rejects.toEqual(
      new TempoughApiError("Tempough returned 500 Server Error.", 500, ""),
    );
    await expect(client.listProjectTasks(connection, 1)).rejects.toBeInstanceOf(SyntaxError);
    await expect(client.listProjectTasks(connection, 1)).rejects.toBe(networkError);
  });

  it.each([
    [new TempoughApiError("Forbidden", 403, '{"detail":"Denied"}'), 'Forbidden\n{"detail":"Denied"}'],
    [new TempoughApiError("Server error", 500, ""), "Server error"],
    [new Error("Network unavailable"), "Network unavailable"],
    ["Unexpected response", "Unexpected response"],
    [null, "null"],
    [undefined, "undefined"],
    [42, "42"],
  ])("formats errors without losing details (%s)", (error, expected) => {
    expect(formatApiError(error)).toBe(expected);
  });
});
