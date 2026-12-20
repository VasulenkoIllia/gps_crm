import { MONEY_MAX_KOP, todayKyiv } from "@gps_crm/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { APP_ROLE_NAME } from "./app-role.repository.js";
import type { DbClient } from "./client.js";
import { connectTestDatabase } from "./test-database.js";

// Every object Prisma cannot describe is registered here, so a migration that loses one fails the build
const REQUIRED_EXTENSIONS = ["btree_gist", "pg_stat_statements", "pg_trgm"];
// A date no test reaches: a price from it is planned, so a trigger lets it be deleted (D87)
const PLANNED_DATE = new Date("2999-01-01");
// pgboss comes from the setup step and not from a migration
const REQUIRED_SCHEMAS = ["part", "pgboss"];
const REQUIRED_CHECKS = [
  "users_email_lowercase",
  "subscriber_id_series_range",
  "subscriber_id_series_next_number",
  "subscriber_id_series_prefix_format",
  "subscribers_code_format",
  "subscribers_code_sort_rule",
  "subscribers_name_length",
  "subscribers_tax_id_format",
  "subscribers_tax_id_required",
  "subscribers_crm_url_format",
  "subscribers_grace_days_range",
  "subscribers_discount_kop_range",
  "subscribers_object_counts",
  "subscribers_objects_repair_count",
  "subscribers_archived_in_package",
  "contacts_archived_in_package",
  "payers_archived_in_package",
  "contracts_archived_in_package",
  "subscriber_tariff_periods_dates",
  "contacts_phone_format",
  "contacts_phone2_format",
  "payers_tax_id_format",
  "payers_method_fields",
  "contracts_valid_until_after_signing",
  "contracts_terminated_after_signing",
  "tariffs_price_kop_range",
  "addon_prices_price_kop_range",
  "cost_prices_cost_kop_range",
  "programs_inactive_in_package",
  "monitoring_servers_inactive_in_package",
  "tariffs_inactive_in_package",
  "addons_inactive_in_package",
  "tracker_models_inactive_in_package",
  "sim_operators_inactive_in_package",
  "sim_plans_inactive_in_package",
  "contractors_inactive_in_package",
  "disconnect_reasons_inactive_in_package",
  "devices_imei_format",
  "sims_iccid_format",
  "sims_msisdn_format",
  "sims_plan_with_operator",
  "sensors_serial_no_length",
  "objects_name_length",
  "objects_disconnected_on_with_status",
  "objects_reason_only_when_disconnected",
  "objects_working_with_tracker",
  // О6 of D96: the number of a SIM of the client only with the flag, and its digits backwards with it
  "objects_client_sim_msisdn",
  "devices_archived_in_package",
  "sims_archived_in_package",
  "sensors_archived_in_package",
  "objects_archived_in_package",
  "object_status_periods_dates",
  "object_service_terms_dates",
  "object_addon_periods_dates",
  "device_installations_dates",
  "sim_installations_dates",
  "sensor_installations_dates",
  "export_jobs_done_has_file",
];
// The migrations' own: activity.partitions adds months after these, so the list is a floor
const REQUIRED_PARTITIONS = [
  "activity_events_2026_11",
  "activity_events_2026_12",
  "activity_events_2027_01",
  "activity_events_default",
];
const MIN_SERVER_VERSION = 180000;

describe("schema invariants", () => {
  const db: DbClient = connectTestDatabase();

  afterAll(() => db.$disconnect());

  it.each(REQUIRED_EXTENSIONS)("has extension %s", async (extension) => {
    const rows = await db.$queryRaw<unknown[]>`SELECT 1 FROM pg_extension WHERE extname = ${extension}`;
    expect(rows).toHaveLength(1);
  });

  it.each(REQUIRED_SCHEMAS)("has schema %s", async (schema) => {
    const rows = await db.$queryRaw<unknown[]>`SELECT 1 FROM pg_namespace WHERE nspname = ${schema}`;
    expect(rows).toHaveLength(1);
  });

  // Validated as well: a check that came NOT VALID (О3) and lost its validating migration binds only new rows
  it.each(REQUIRED_CHECKS)("has check constraint %s", async (name) => {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM pg_constraint WHERE conname = ${name} AND contype = 'c' AND convalidated
    `;
    expect(rows).toHaveLength(1);
  });

  it("keeps the journal partitioned, with its partitions in schema part", async () => {
    const rows = await db.$queryRaw<{ name: string; schema: string }[]>`
      SELECT child.relname AS name, child.relnamespace::regnamespace::text AS schema
      FROM pg_inherits
      JOIN pg_class child ON child.oid = pg_inherits.inhrelid
      WHERE pg_inherits.inhparent = 'public.activity_events'::regclass
      ORDER BY child.relname
    `;
    expect(rows.map((row) => row.name)).toEqual(expect.arrayContaining(REQUIRED_PARTITIONS));
    expect(new Set(rows.map((row) => row.schema))).toEqual(new Set(["part"]));
  });

  it("makes partitions through a function that runs as the owner, and only the runtime role may call it", async () => {
    const rows = await db.$queryRaw<{ isDefiner: boolean; callers: string[]; config: string[] }[]>`
      SELECT p.prosecdef AS "isDefiner",
        ARRAY(
          SELECT grantee::regrole::text FROM aclexplode(p.proacl) WHERE privilege_type = 'EXECUTE' AND grantee <> p.proowner
        ) AS callers,
        p.proconfig AS config
      FROM pg_proc p WHERE p.oid = 'public.ensure_activity_partitions(integer)'::regprocedure
    `;
    expect(rows[0]?.isDefiner).toBe(true);
    expect(rows[0]?.callers).toEqual([APP_ROLE_NAME]);
    expect(rows[0]?.config).toEqual(
      expect.arrayContaining(["search_path=pg_catalog, pg_temp", "TimeZone=UTC", "lock_timeout=5s"]),
    );
  });

  it.each([
    "subscriber_id_series_no_overlap",
    "subscriber_tariff_periods_no_overlap",
    "object_status_periods_no_overlap",
    "object_service_terms_no_overlap",
    "object_addon_periods_no_overlap",
    "device_installations_object_no_overlap",
    "device_installations_device_no_overlap",
    "sim_installations_device_no_overlap",
    "sim_installations_sim_no_overlap",
    "sensor_installations_sensor_no_overlap",
  ])("has exclusion constraint %s", async (name) => {
    const rows = await db.$queryRaw<unknown[]>`SELECT 1 FROM pg_constraint WHERE conname = ${name} AND contype = 'x'`;
    expect(rows).toHaveLength(1);
  });

  // Prisma does not describe these, so nothing but this list would notice one gone. Each one carries a promise of its own:
  // a page of a list, a search by how a number ends, one primary contact, a number free again after the archive.
  it.each([
    ["subscribers_name_norm_id_idx", "WHERE (archived_at IS NULL)"],
    ["subscribers_objects_active_id_idx", "WHERE (archived_at IS NULL)"],
    ["subscribers_manager_id_name_norm_id_idx", "WHERE (archived_at IS NULL)"],
    ["subscribers_tariff_id_live_idx", "WHERE (archived_at IS NULL)"],
    ["subscribers_status_type_idx", "WHERE (archived_at IS NULL)"],
    ["subscribers_archived_name_norm_id_idx", "WHERE (archived_at IS NOT NULL)"],
    ["subscribers_name_norm_trgm_idx", "gin_trgm_ops"],
    ["subscribers_code_trgm_idx", "WHERE (archived_at IS NULL)"],
    ["subscribers_archived_code_trgm_idx", "WHERE (archived_at IS NOT NULL)"],
    ["subscribers_tax_id_idx", "text_pattern_ops"],
    ["subscribers_crm_url_idx", "WHERE (crm_url IS NOT NULL)"],
    ["contacts_one_primary_idx", "WHERE (is_primary AND (archived_at IS NULL))"],
    ["contacts_phone_rev_idx", "text_pattern_ops"],
    ["contacts_phone2_rev_idx", "text_pattern_ops"],
    ["contacts_email_idx", "WHERE (archived_at IS NULL)"],
    ["contacts_full_name_norm_trgm_idx", "gin_trgm_ops"],
    ["payers_tax_id_idx", "text_pattern_ops"],
    ["payers_name_norm_trgm_idx", "gin_trgm_ops"],
    ["contracts_payer_id_number_norm_idx", "WHERE (archived_at IS NULL)"],
    ["contracts_number_norm_idx", "WHERE (archived_at IS NULL)"],
    ["contracts_signed_on_id_idx", "WHERE (archived_at IS NULL)"],
    ["contracts_valid_until_id_idx", "WHERE (archived_at IS NULL)"],
    ["contracts_number_norm_trgm_idx", "gin_trgm_ops"],
    ["devices_imei_pattern_idx", "text_pattern_ops"],
    ["devices_imei_rev_idx", "text_pattern_ops"],
    ["sims_iccid_pattern_idx", "text_pattern_ops"],
    ["sims_iccid_rev_idx", "text_pattern_ops"],
    ["sims_msisdn_rev_idx", "text_pattern_ops"],
    ["objects_client_sim_msisdn_rev_idx", "text_pattern_ops"],
    ["objects_client_sim_msisdn_rev_idx", "WHERE (client_sim_msisdn_rev IS NOT NULL)"],
    ["sensors_serial_no_norm_trgm_idx", "gin_trgm_ops"],
    ["devices_status_id_idx", "WHERE (archived_at IS NULL)"],
    ["sims_status_id_idx", "WHERE (archived_at IS NULL)"],
    ["device_installations_open_idx", "WHERE (valid_to IS NULL)"],
    ["sim_installations_open_idx", "WHERE (valid_to IS NULL)"],
    ["sensor_installations_open_idx", "WHERE (valid_to IS NULL)"],
    ["object_addon_periods_open_idx", "WHERE (valid_to IS NULL)"],
    ["objects_name_norm_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_connected_on_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_subscriber_id_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_subscriber_id_name_norm_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_status_program_id_model_id_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_payer_id_status_idx", "WHERE (archived_at IS NULL)"],
    ["objects_archived_name_norm_id_idx", "WHERE (archived_at IS NOT NULL)"],
    ["objects_name_norm_trgm_idx", "gin_trgm_ops"],
    ["subscribers_archived_name_norm_trgm_idx", "gin_trgm_ops"],
    ["objects_archived_name_norm_trgm_idx", "gin_trgm_ops"],
    ["contacts_archived_full_name_norm_trgm_idx", "gin_trgm_ops"],
    ["contacts_archived_phone_rev_idx", "text_pattern_ops"],
    ["contacts_archived_phone2_rev_idx", "text_pattern_ops"],
    ["devices_archived_imei_idx", "text_pattern_ops"],
    ["devices_archived_imei_rev_idx", "text_pattern_ops"],
    ["sims_archived_iccid_idx", "text_pattern_ops"],
    ["sims_archived_iccid_rev_idx", "text_pattern_ops"],
    ["sims_archived_msisdn_rev_idx", "text_pattern_ops"],
    ["objects_model_id_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_manager_id_status_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_manager_id_id_idx", "WHERE (archived_at IS NULL)"],
    ["objects_manager_id_name_norm_id_idx", "WHERE (archived_at IS NULL)"],
  ])("has index %s with %s", async (name, part) => {
    const rows = await db.$queryRaw<{ definition: string }[]>`
      SELECT indexdef AS definition FROM pg_indexes WHERE indexname = ${name}
    `;
    expect(rows[0]?.definition).toContain(part);
  });

  // The searches ask for live records, so a full index here would grow with the archive for nothing
  it.each([
    "subscribers_name_norm_trgm_idx",
    "contacts_phone_rev_idx",
    "contacts_phone2_rev_idx",
    "contacts_full_name_norm_trgm_idx",
    "payers_tax_id_idx",
    "payers_name_norm_trgm_idx",
    "contracts_number_norm_trgm_idx",
  ])("keeps only live records in %s", async (name) => {
    const rows = await db.$queryRaw<{ definition: string }[]>`
      SELECT indexdef AS definition FROM pg_indexes WHERE indexname = ${name}
    `;
    expect(rows[0]?.definition).toContain("WHERE (archived_at IS NULL)");
  });

  // D84: a search in the archive has indexes of its own, as small as the archive, and the live ones stay without it
  it.each([
    "subscribers_archived_name_norm_trgm_idx",
    "objects_archived_name_norm_trgm_idx",
    "contacts_archived_full_name_norm_trgm_idx",
    "contacts_archived_phone_rev_idx",
    "contacts_archived_phone2_rev_idx",
    "devices_archived_imei_idx",
    "devices_archived_imei_rev_idx",
    "sims_archived_iccid_idx",
    "sims_archived_iccid_rev_idx",
    "sims_archived_msisdn_rev_idx",
  ])("keeps only archived records in %s", async (name) => {
    const rows = await db.$queryRaw<{ definition: string }[]>`
      SELECT indexdef AS definition FROM pg_indexes WHERE indexname = ${name}
    `;
    expect(rows[0]?.definition).toContain("WHERE (archived_at IS NOT NULL)");
  });

  it.each(["contacts_one_primary_idx", "contracts_payer_id_number_norm_idx"])("%s is unique", async (name) => {
    const rows = await db.$queryRaw<{ definition: string }[]>`
      SELECT indexdef AS definition FROM pg_indexes WHERE indexname = ${name}
    `;
    expect(rows[0]?.definition).toContain("CREATE UNIQUE INDEX");
  });

  it("indexes the journal by client only where there is a client", async () => {
    const rows = await db.$queryRaw<{ definition: string }[]>`
      SELECT indexdef AS definition FROM pg_indexes WHERE indexname = 'activity_events_subscriber_id_occurred_at_id_idx'
    `;
    expect(rows[0]?.definition).toContain("WHERE (subscriber_id IS NOT NULL)");
  });

  // D85: the copies of the tracker's model and the client's manager on an object live only as long as these do
  it.each([
    ["objects", "objects_copy_filters"],
    ["devices", "devices_copy_model"],
    ["subscribers", "subscribers_copy_manager"],
  ])("keeps the copies on objects by a trigger on %s", async (table, name) => {
    const rows = await db.$queryRaw<{ name: string }[]>`
      SELECT t.tgname AS name FROM pg_trigger t
      WHERE t.tgrelid = ${`public.${table}`}::regclass AND t.tgname = ${name} AND t.tgenabled = 'O'
    `;
    expect(rows).toHaveLength(1);
  });

  it.each([
    ["addon_prices", "addon_prices_keep_started"],
    ["cost_prices", "cost_prices_keep_started"],
  ])("keeps the prices in force of %s by a trigger", async (table, name) => {
    const rows = await db.$queryRaw<{ name: string }[]>`
      SELECT t.tgname AS name FROM pg_trigger t
      WHERE t.tgrelid = ${`public.${table}`}::regclass AND t.tgname = ${name} AND t.tgenabled = 'O'
    `;
    expect(rows).toHaveLength(1);
  });

  it("knows which combinations of the filters of objects exist", async () => {
    const rows = await db.$queryRaw<{ name: string }[]>`
      SELECT stxname AS name FROM pg_statistic_ext WHERE stxname = 'objects_filters_stats'
    `;
    expect(rows).toHaveLength(1);
  });

  // D86: a value of a filter by an enum is a constant at planning, so the statistics above see it
  it.each(["subscriber_status", "subscriber_type", "object_status", "device_status", "sim_status"])(
    "reads text into %s through an immutable cast",
    async (type) => {
      const rows = await db.$queryRaw<{ volatility: string }[]>`
        SELECT p.provolatile::text AS volatility FROM pg_cast c JOIN pg_proc p ON p.oid = c.castfunc
        WHERE c.castsource = 'text'::regtype AND c.casttarget = ${`public.${type}`}::regtype
      `;
      expect(rows).toEqual([{ volatility: "i" }]);
    },
  );

  // D93, К10: Prisma writes a list as nullable and does not compare NOT NULL, the migration sets it by hand
  it("keeps the channels of a contact a list that is never null, empty by default", async () => {
    const rows = await db.$queryRaw<{ isNullable: string; type: string; byDefault: string | null }[]>`
      SELECT is_nullable AS "isNullable", udt_name AS type, column_default AS "byDefault"
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'channels'
    `;
    expect(rows).toEqual([{ isNullable: "NO", type: "_contact_channel", byDefault: "ARRAY[]::contact_channel[]" }]);
  });

  it("refuses an email that is not lower-case, whoever writes it", async () => {
    const role = await db.role.findUniqueOrThrow({ where: { key: "manager" } });
    const attempt = db.user.create({ data: { email: "Mixed@Example.test", fullName: "Тест", roleId: role.id } });
    await expect(attempt).rejects.toThrow(/users_email_lowercase/);
  });

  // О4 of D96: the SN of the client's register or an ICCID, and nothing between, the same as iccidSchema
  it("keeps the number of a SIM an SN of 12-13 digits or an ICCID of 19-20, whoever writes it", async () => {
    const lengths = Array.from({ length: 11 }, (_, index) => index + 11);
    const numberOf = (length: number) => "999".padEnd(length, "0");
    const taken = [12, 13, 19, 20].map(numberOf);
    const refused = lengths.map(numberOf).filter((iccid) => !taken.includes(iccid));
    const insert = (iccid: string) => db.sim.create({ data: { iccid, iccidRev: [...iccid].reverse().join("") } });
    // At the start as well: a run that failed halfway leaves its rows behind
    const clear = () => db.sim.deleteMany({ where: { iccid: { in: taken } } });
    await clear();
    for (const iccid of [...refused, "99900000000a", `${numberOf(12)}\n`]) {
      await expect(insert(iccid)).rejects.toThrow(/sims_iccid_format/);
    }

    try {
      for (const iccid of taken) await insert(iccid);
    } finally {
      await clear();
    }
  });

  describe("the references, whoever writes the row", () => {
    const NAME_PREFIX = "invariants";

    async function clearRows(): Promise<void> {
      const names = { startsWith: NAME_PREFIX };
      await db.tariff.deleteMany({ where: { nameNorm: names } });
      await db.monitoringServer.deleteMany({ where: { nameNorm: names } });
      await db.addon.deleteMany({ where: { nameNorm: names } });
      await db.program.deleteMany({ where: { nameNorm: names } });
    }

    // At the start as well: a test that failed halfway leaves its unique names behind
    beforeEach(clearRows);
    afterEach(clearRows);

    async function createServer() {
      const [program, other] = await Promise.all([
        db.program.create({ data: { name: "Перша", nameNorm: `${NAME_PREFIX} перша` } }),
        db.program.create({ data: { name: "Друга", nameNorm: `${NAME_PREFIX} друга` } }),
      ]);
      const server = await db.monitoringServer.create({
        data: { programId: program.id, name: "Сервер", nameNorm: `${NAME_PREFIX} сервер` },
      });
      const tariff = {
        name: "Тариф",
        nameNorm: `${NAME_PREFIX} тариф`,
        billingModel: "month",
        priceKop: 1n,
      } as const;
      return { program, other, server, tariff };
    }

    // D96, Д6: a tariff of a program, whatever server; an object holds its tariff and its server to its program
    it("holds a name and a period once per program, and an object's tariff and server to the object's program", async () => {
      const { program, other, server, tariff } = await createServer();

      await db.tariff.create({ data: { ...tariff, programId: program.id } });
      await db.tariff.create({ data: { ...tariff, programId: other.id } });
      const again = db.tariff.create({ data: { ...tariff, name: "ТАРИФ", programId: program.id } });
      await expect(again).rejects.toThrow(/Unique constraint|tariffs_program_id_name_norm_billing_model_key/);
      // Nothing points at the server and its program but objects, and this test has none
      await db.monitoringServer.update({ where: { id: server.id }, data: { programId: other.id } });

      const keys = await db.$queryRaw<{ name: string; columns: string }[]>`
        SELECT conname AS name, pg_get_constraintdef(oid) AS columns FROM pg_constraint
        WHERE conrelid = 'objects'::regclass AND contype = 'f' AND convalidated
          AND conname IN ('objects_tariff_id_program_id_fkey', 'objects_server_id_program_id_fkey')
        ORDER BY conname`;
      expect(keys.map(({ columns }) => columns)).toEqual([
        expect.stringMatching(
          /^FOREIGN KEY \(server_id, program_id\) REFERENCES monitoring_servers\(id, program_id\) ON UPDATE RESTRICT ON DELETE RESTRICT/,
        ),
        expect.stringMatching(
          /^FOREIGN KEY \(tariff_id, program_id\) REFERENCES tariffs\(id, program_id\) ON UPDATE RESTRICT ON DELETE RESTRICT/,
        ),
      ]);
    });

    // Д1 of D96: 0 is a sum (a free program, a free tariff), a negative one is not
    it("keeps every sum from zero and inside what the API can carry", async () => {
      const { program, tariff } = await createServer();
      const addon = await db.addon.create({ data: { name: "Послуга", nameNorm: `${NAME_PREFIX} послуга` } });
      const addonPrice = { addonId: addon.id, validFrom: new Date("2026-01-01") };
      const cost = { subjectType: "addon", subjectId: addon.id, validFrom: new Date("2026-01-01") } as const;

      for (const kop of [-1n, BigInt(MONEY_MAX_KOP) + 1n]) {
        await expect(db.tariff.create({ data: { ...tariff, programId: program.id, priceKop: kop } })).rejects.toThrow(
          /tariffs_price_kop_range/,
        );
        await expect(db.addonPrice.create({ data: { ...addonPrice, priceKop: kop } })).rejects.toThrow(
          /addon_prices_price_kop_range/,
        );
        await expect(db.costPrice.create({ data: { ...cost, costKop: kop } })).rejects.toThrow(
          /cost_prices_cost_kop_range/,
        );
      }

      // The same limit as the API's: what it accepts must not end as a 500 here. Planned, so it may be deleted (D87).
      const largest = await db.addonPrice.create({
        data: { ...addonPrice, validFrom: PLANNED_DATE, priceKop: BigInt(MONEY_MAX_KOP) },
      });
      await db.addonPrice.delete({ where: { id: largest.id } });
      const free = await db.tariff.create({ data: { ...tariff, programId: program.id, priceKop: 0n } });
      const freePrice = await db.addonPrice.create({ data: { ...addonPrice, validFrom: PLANNED_DATE, priceKop: 0n } });
      const freeCost = await db.costPrice.create({ data: { ...cost, validFrom: PLANNED_DATE, costKop: 0n } });
      expect([free.priceKop, freePrice.priceKop, freeCost.costKop]).toEqual([0n, 0n, 0n]);
      await db.addonPrice.delete({ where: { id: freePrice.id } });
      await db.costPrice.delete({ where: { id: freeCost.id } });
    });

    // D87: a planned price may go, one in force stays, even for the owner of the tables
    it("keeps a price in force in its history, and lets a planned one go", async () => {
      const addon = await db.addon.create({ data: { name: "Послуга", nameNorm: `${NAME_PREFIX} послуга` } });
      const startedToday = { addonId: addon.id, priceKop: 100n, validFrom: new Date(`${todayKyiv()}T00:00:00Z`) };
      const removeStarted = db.$transaction(async (tx) => {
        const started = await tx.addonPrice.create({ data: startedToday });
        await tx.addonPrice.delete({ where: { id: started.id } });
      });
      await expect(removeStarted).rejects.toThrow(/prices_keep_started/);

      const cost = { subjectType: "addon", subjectId: addon.id, costKop: 100n, validFrom: PLANNED_DATE } as const;
      const planned = await db.costPrice.create({ data: cost });
      await db.costPrice.delete({ where: { id: planned.id } });
      expect(await db.costPrice.count({ where: { subjectId: addon.id } })).toBe(0);
    });

    it("keeps a deactivated record in a package of the archive, the only way back", async () => {
      const lost = db.program.create({
        data: { name: "Без пакета", nameNorm: `${NAME_PREFIX} без пакета`, isActive: false },
      });
      await expect(lost).rejects.toThrow(/programs_inactive_in_package/);
    });
  });

  it("runs on PostgreSQL 18 or newer, which uuidv7() needs", async () => {
    const rows = await db.$queryRaw<{ version: number }[]>`
      SELECT current_setting('server_version_num')::int AS version
    `;
    expect(rows[0]?.version).toBeGreaterThanOrEqual(MIN_SERVER_VERSION);
  });
});
