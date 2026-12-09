import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("winter school planners SQL migration enforces upsert and strict academy RLS isolation", async () => {
  const db = new PGlite();
  const userA = "10000000-0000-4000-8000-000000000001";
  const userB = "10000000-0000-4000-8000-000000000002";
  const acadA = "20000000-0000-4000-8000-000000000001";
  const acadB = "20000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY, email text);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      CREATE TABLE public.cosmath_academies(id uuid PRIMARY KEY, name text);
      CREATE TABLE public.cosmath_academy_members(user_id uuid PRIMARY KEY, academy_id uuid, role text);
      CREATE TABLE public.cosmath_students(
        id text NOT NULL,
        academy_id uuid NOT NULL,
        name text NOT NULL,
        PRIMARY KEY (id),
        UNIQUE (id, academy_id)
      );
      CREATE FUNCTION public.cosmath_current_academy_id() RETURNS uuid
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
        SELECT academy_id FROM cosmath_academy_members WHERE user_id=auth.uid()
      $$;
      INSERT INTO auth.users VALUES ('${userA}','a@test.com'),('${userB}','b@test.com');
      INSERT INTO public.cosmath_academies VALUES ('${acadA}','A학원'),('${acadB}','B학원');
      INSERT INTO public.cosmath_academy_members VALUES ('${userA}','${acadA}','owner'),('${userB}','${acadB}','owner');
      INSERT INTO public.cosmath_students VALUES ('stu-a1','${acadA}','김민수'),('stu-b1','${acadB}','이서연');
    `);

    await db.exec(
      readFileSync(
        new URL("../supabase/migrations/202612090001_winter_school_planners.sql", import.meta.url),
        "utf8"
      )
    );

    // Academy A inserts & upserts planner for stu-a1
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [userA]);
    await db.exec("SET ROLE authenticated");
    await db.exec(`
      INSERT INTO public.cosmath_winter_planners(student_id, record_date, payload)
      VALUES ('stu-a1', '2026-12-09', '{"attendance":"출석","goalText":"수학 완주","feedback":"집중 우수"}'::jsonb)
      ON CONFLICT (student_id, record_date) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now();
    `);
    await db.exec(`
      INSERT INTO public.cosmath_winter_planners(student_id, record_date, payload)
      VALUES ('stu-a1', '2026-12-09', '{"attendance":"출석","goalText":"수학+영어 완주","feedback":"업데이트됨"}'::jsonb)
      ON CONFLICT (student_id, record_date) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now();
    `);
    const rowsA = await db.query(
      "SELECT student_id, record_date::text AS d, payload FROM public.cosmath_winter_planners"
    );
    assert.equal(rowsA.rows.length, 1);
    assert.equal(rowsA.rows[0].student_id, "stu-a1");
    assert.equal(rowsA.rows[0].d, "2026-12-09");
    assert.equal(rowsA.rows[0].payload.feedback, "업데이트됨");

    // Academy B cannot read Academy A's planner or write for Academy A's student
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [userB]);
    await db.exec("SET ROLE authenticated");
    const rowsB = await db.query("SELECT id FROM public.cosmath_winter_planners");
    assert.equal(rowsB.rows.length, 0);

    await assert.rejects(
      db.exec(`
        INSERT INTO public.cosmath_winter_planners(student_id, record_date, payload)
        VALUES ('stu-a1', '2026-12-10', '{"feedback":"침입 시도"}'::jsonb);
      `)
    );

    // anon cannot read
    await db.exec("RESET ROLE");
    await db.exec("SET ROLE anon");
    await assert.rejects(db.query("SELECT id FROM public.cosmath_winter_planners"));
  } finally {
    await db.close();
  }
});
