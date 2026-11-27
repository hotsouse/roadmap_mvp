import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const fixture = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const negative = { discovery: 'no', usability: 1, feature: 'none', intention: 'no', improvement: '=private response' }
const positive = { discovery: 'yes', usability: 5, feature: 'scholarship_search', intention: 'yes', improvement: '' }

test('SQL enforces eligibility, session limits, consent, reward uniqueness and admin isolation', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz,
        raw_user_meta_data jsonb, raw_app_meta_data jsonb, created_at timestamptz default now());
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    `)
    await db.exec(read('../supabase/schema.sql').replace('create extension if not exists pgcrypto;', ''))
    await db.exec(read('../supabase/migrations/202611270001_early_access_research.sql'))
    await db.exec(read('../supabase/migrations/202611270002_public_access_funnel.sql'))
    for (let n = 1; n <= 7; n++) {
      await db.query('insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,raw_app_meta_data) values ($1,$2,$3,$4,$5)', [
        fixture(n), `student${n}@college.edu`, n === 7 ? null : new Date().toISOString(),
        { full_name: 'Research Student', research_export: n !== 3, terms_version: 'account-v1', acquisition_visit: fixture(201) },
        { research_test_account: n === 5 },
      ])
    }
    await db.query("insert into public.admin_roles values ($1,'admin',now())", [fixture(6)])
    async function auth(n, role = 'authenticated') {
      await db.exec(`reset role; set role ${role}`)
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [n ? fixture(n) : ''])
    }
    async function value(query, parameters = []) {
      return (await db.query(query, parameters)).rows[0]?.result
    }
    async function activity(n, counts, seconds = 0, bottom = false) {
      return db.query("select public.research_activity($1,$2,$3,'kk',$4,'early-access-v1')", [fixture(n), counts, seconds, bottom])
    }
    const offer = (n, trigger) => value('select public.research_offer($1,$2) result', [fixture(n), trigger])
    const submit = (n, answers) => value("select public.research_submit($1,$2,'ru') result", [fixture(n), answers])

    await auth(7)
    await assert.rejects(db.query('select public.research_status()'), /verified account/)
    await auth(null, 'anon')
    await assert.rejects(db.query('select public.research_status()'), /permission denied/)
    await db.query('select public.research_guest_funnel($1,$2)', [fixture(201), ['visit','explore','attempt','modal','started']])
    await db.query('select public.research_guest_funnel($1,$2)', [fixture(201), ['visit']])
    await assert.rejects(db.query('select public.research_guest_funnel($1,$2)', [fixture(201), ['visit','completed']]), /Invalid public event/)
    await assert.rejects(db.query('select * from roadmap_research.public_visits'), /permission denied/)
    await assert.rejects(db.query('select public.research_link_funnel($1,true)', [fixture(201)]), /permission denied/)
    await auth(1)
    await db.query('select public.research_link_funnel($1,true)', [fixture(201)])
    await assert.rejects(db.query('select public.research_funnel_analytics()'), /Admin access/)
    const initial = await value('select public.research_status() result')
    assert.equal(initial.submitted, false)
    assert.equal(await offer(101, 'manual'), false)
    await assert.rejects(submit(101, negative), /unavailable/)
    await activity(101, { scholarship_search: 10, opportunity_requirements: 4 })
    assert.equal(await offer(101, 'distinct_modules'), false)
    await activity(101, { scholarship_search: 1 }, 0, true)
    assert.equal(await offer(101, 'page_bottom'), true)
    assert.equal(await offer(101, 'page_bottom'), false)
    await db.query('select public.research_shown($1)', [fixture(101)])
    const negativeReward = await submit(101, negative)
    assert.equal(negativeReward.status, 'pending_launch')
    assert.equal(negativeReward.reward_type, 'premium_trial_30_days')
    assert.deepEqual(await submit(101, positive), negativeReward)
    assert.equal((await value('select public.research_status() result')).submitted, true)
    assert.equal((await value('select public.redeem_early_access_reward() result')).status, 'pending_launch')
    await assert.rejects(db.query('select public.research_analytics()'), /Admin access/)
    await assert.rejects(db.query('select public.research_export_snapshot()'), /permission denied/)

    await auth(2)
    await assert.rejects(activity(101, { document_checklist: 1 }), /Invalid session/)
    assert.equal(await offer(101, 'manual'), false)
    await activity(102, { scholarship_search: 2, personalized_matching: 1, document_checklist: 1 })
    assert.equal(await offer(102, 'distinct_modules'), true)
    await db.query('select public.research_shown($1)', [fixture(102)])
    await db.query("select public.research_outcome($1,'postponed')", [fixture(102)])
    await activity(112, { scholarship_search: 1 }, 180)
    assert.equal(await offer(112, 'active_time'), false)
    await db.exec('reset role; update roadmap_research.sessions set offered_at = now() - interval \'2 days\' where id = \'00000000-0000-4000-8000-000000000102\'')
    await auth(2)
    assert.equal(await offer(112, 'active_time'), true)
    await activity(122, { scholarship_search: 1 }, 180)
    assert.equal(await offer(122, 'active_time'), false)
    const positiveReward = await submit(112, positive)
    assert.equal(positiveReward.status, negativeReward.status)
    assert.equal(positiveReward.reward_type, negativeReward.reward_type)

    await auth(3)
    await activity(103, { scholarship_search: 1 }, 179)
    assert.equal(await offer(103, 'active_time'), false)
    await activity(103, { scholarship_search: 1 }, 180)
    assert.equal(await offer(103, 'active_time'), true)
    await submit(103, negative)
    await auth(5)
    await activity(105, { scholarship_search: 1 }, 180)
    await offer(105, 'active_time')
    await submit(105, positive)

    await auth(6)
    const funnel = await value('select public.research_funnel_analytics() result')
    assert.deepEqual(funnel, { visited: 1, explored: 1, attempted: 1, modal: 1, started: 1, registered: 1, resumed: 1, meaningful: 1, survey: 1 })
    const analytics = await value('select public.research_analytics() result')
    assert.equal(analytics.registered, 4)
    assert.equal(analytics.tested, 3)
    assert.equal(analytics.completed, 3)
    assert.equal(analytics.postponed, 1)
    await auth(null, 'service_role')
    const exportedFunnel = await value('select public.research_funnel_export() result')
    assert.equal(exportedFunnel.length, 1)
    assert.equal(exportedFunnel[0][1], fixture(1))
    const snapshot = await value('select public.research_export_snapshot() result')
    assert.equal(snapshot.users.length, 3)
    assert.ok(snapshot.users.some(row => row[0] === fixture(4)), "consenting registrants with no feature use are exported")
    assert.equal(snapshot.feedback.length, 2)
    assert.equal(snapshot.feedback.find(row => row[0] === fixture(1))[3], 'no')
    assert.equal(snapshot.activity.find(row => row[0] === fixture(1))[5], 2)
    assert.equal(snapshot.activity.find(row => row[0] === fixture(1))[6], 1)
    assert.ok(snapshot.activity.every(row => !JSON.stringify(row).includes('@college.edu')))
    const lease = await value('select public.research_export_lease() result')
    assert.ok(lease)
    assert.equal(await value('select public.research_export_lease() result'), null)
    await db.query('select public.research_export_release($1)', [lease])
    assert.ok(await value('select public.research_export_lease() result'))

    await auth(1)
    await db.query('select public.research_set_export(false)')
    await auth(null, 'service_role')
    assert.ok((await value('select public.research_export_snapshot() result')).users.every(row => row[0] !== fixture(1)))
    assert.deepEqual(await value('select public.research_funnel_export() result'), [])
    await db.exec("reset role; update roadmap_research.settings set premium_launch_at = now() - interval '1 minute'")
    await auth(1)
    const active = await value('select public.redeem_early_access_reward() result')
    assert.equal(active.status, 'active')
    assert.equal(Date.parse(active.expires_at) - Date.parse(active.activated_at), 30 * 86_400_000)
    assert.deepEqual(await value('select public.redeem_early_access_reward() result'), active)
  } finally {
    await db.close()
  }
})
