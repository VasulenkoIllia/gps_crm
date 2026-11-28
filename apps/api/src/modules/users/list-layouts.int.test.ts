import { LAYOUT_LISTS, LIST_COLUMNS } from "@gps_crm/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { createStatementLog, type DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase, testAppDatabaseUrl } from "../../core/db/test-database.js";
import { NO_JOBS, NO_MAIL, testConfig } from "../../core/test-app.js";
import { api, clearAuthData, createUser, signInWithSetup } from "../../test-auth.js";
import { saveListLayout } from "./users.repository.js";

const SUBSCRIBERS = "/me/list-layouts/subscribers";
const OBJECTS = "/me/list-layouts/objects";
const MOVED = ["status", "name", "createdAt", "code", "type", "tariff", "objects", "manager"];

// D93, К4 і О1: the order and the hidden columns of a list, each person their own
describe("list layouts", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let app: FastifyInstance;
  let admin: { id: string; email: string };
  let cookie: string;

  beforeEach(async () => {
    await clearAuthData(owner);
    app = await buildApp({
      db,
      config: testConfig(),
      mailer: NO_MAIL,
      jobs: NO_JOBS,
      checkReady: () => Promise.resolve(),
    });
    admin = await createUser(owner, { email: "admin@example.test", roleKey: "admin" });
    ({ cookie } = await signInWithSetup(app, owner, admin));
  });

  afterAll(async () => {
    await owner.$disconnect();
    await db.$disconnect();
  });

  it("gives the standard view, keeps the saved one, and goes back to the standard on reset", async () => {
    const standard = await api(app, "GET", SUBSCRIBERS, { cookie });
    expect(standard.json()).toEqual({ order: LIST_COLUMNS.subscribers, hidden: [] });

    const saved = await api(app, "PUT", SUBSCRIBERS, { cookie, payload: { order: MOVED, hidden: ["type", "code"] } });
    expect(saved.statusCode).toBe(204);
    expect((await api(app, "GET", SUBSCRIBERS, { cookie })).json()).toEqual({ order: MOVED, hidden: ["code", "type"] });
    // The other list keeps its own
    expect((await api(app, "GET", OBJECTS, { cookie })).json()).toEqual({ order: LIST_COLUMNS.objects, hidden: [] });

    const again = await api(app, "PUT", SUBSCRIBERS, { cookie, payload: { order: MOVED, hidden: [] } });
    expect(again.statusCode).toBe(204);
    expect((await api(app, "GET", SUBSCRIBERS, { cookie })).json()).toEqual({ order: MOVED, hidden: [] });

    const reset = await api(app, "DELETE", SUBSCRIBERS, { cookie });
    expect(reset.statusCode).toBe(204);
    expect((await api(app, "GET", SUBSCRIBERS, { cookie })).json()).toEqual({
      order: LIST_COLUMNS.subscribers,
      hidden: [],
    });
    expect(await owner.userListLayout.count()).toBe(0);
  });

  it("keeps the view of one person away from another", async () => {
    await api(app, "PUT", OBJECTS, { cookie, payload: { order: ["status", "name"], hidden: ["device"] } });
    const manager = await createUser(owner, { email: "manager@example.test" });
    const other = await signInWithSetup(app, owner, manager);

    expect((await api(app, "GET", OBJECTS, { cookie: other.cookie })).json()).toEqual({
      order: LIST_COLUMNS.objects,
      hidden: [],
    });
    expect((await api(app, "GET", OBJECTS, { cookie })).json()).toEqual({
      order: ["status", "name", "subscriber", "program", "tariff", "device", "connectedOn", "createdAt"],
      hidden: ["device"],
    });
  });

  it.each([
    ["a column the list does not have", { order: ["name", "phone"], hidden: [] }, "order.1"],
    ["a column twice", { order: ["name", "name"], hidden: [] }, "order"],
    ["the name hidden", { order: [], hidden: ["name"] }, "hidden"],
    ["a field the view does not have", { order: [], hidden: [], width: 3 }, ""],
  ])("refuses %s", async (_case, payload, field) => {
    const answer = await api(app, "PUT", SUBSCRIBERS, { cookie, payload });
    expect(answer.statusCode).toBe(400);
    expect(answer.json<{ fieldErrors: Record<string, string> }>().fieldErrors).toHaveProperty([field]);
    expect(await owner.userListLayout.count()).toBe(0);
  });

  it("reads a saved view against the columns of today: a lost one goes, a new one shows at the end", async () => {
    await owner.userListLayout.create({
      data: {
        userId: admin.id,
        list: "objects",
        columnOrder: ["gone", "status", "name"],
        hiddenColumns: ["gone", "name"],
      },
    });
    expect((await api(app, "GET", OBJECTS, { cookie })).json()).toEqual({
      order: ["status", "name", "subscriber", "program", "tariff", "device", "connectedOn", "createdAt"],
      hidden: [],
    });
  });

  it("opens the view of a list only to whoever sees that list", async () => {
    const technician = await createUser(owner, { email: "tech@example.test", roleKey: "technician" });
    const session = await signInWithSetup(app, owner, technician);
    const role = await owner.role.findUniqueOrThrow({ where: { key: "technician" } });
    await owner.rolePermission.delete({ where: { roleId_key: { roleId: role.id, key: "objects.read" } } });

    const read = await api(app, "GET", OBJECTS, { cookie: session.cookie });
    const saved = await api(app, "PUT", OBJECTS, { cookie: session.cookie, payload: { order: [], hidden: [] } });
    const subscribers = await api(app, "GET", SUBSCRIBERS, { cookie: session.cookie });

    await owner.rolePermission.create({ data: { roleId: role.id, key: "objects.read", scope: "all" } });
    expect(read.statusCode).toBe(403);
    expect(saved.statusCode).toBe(403);
    expect(subscribers.statusCode).toBe(200);
  });
  // Two first saves of one person at once (two tabs) must not meet on the key: one statement, the last one wins
  it("saves with one INSERT … ON CONFLICT, so two first saves at once both pass", async () => {
    const { db: counted, statements } = createStatementLog(testAppDatabaseUrl());
    try {
      await Promise.all([
        saveListLayout(counted, admin.id, "objects", { order: ["status"], hidden: [] }),
        saveListLayout(counted, admin.id, "objects", { order: ["device"], hidden: [] }),
      ]);
    } finally {
      await counted.$disconnect();
    }
    const writes = statements.filter((sql) => sql.includes("user_list_layouts"));
    expect(writes).toHaveLength(2);
    expect(writes.every((sql) => sql.includes("ON CONFLICT"))).toBe(true);
    expect(await owner.userListLayout.count()).toBe(1);
  });

  it("knows in the database every list the code arranges", async () => {
    const rows = await owner.$queryRaw<{ list: string }[]>`SELECT unnest(enum_range(NULL::layout_list))::text AS list`;
    expect(rows.map((row) => row.list).sort()).toEqual([...LAYOUT_LISTS].sort());
  });
});
