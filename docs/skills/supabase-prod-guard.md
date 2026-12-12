---
name: supabase-prod-guard
description: "Hard safety rule for every Supabase interaction. Use this skill ANY time a task touches Supabase in any way: running SQL, applying migrations, altering schema, changing RLS policies, inserting or updating or deleting rows, creating functions, seeding data, or even just being asked to 'check the database' or 'look at the table' or 'add a column' or 'push this live'. It triggers on any mention of Supabase, execute_sql, apply_migration, RLS, a project ref, a branch, or a table name in one of Garrett's projects. It defines what counts as production, forbids writing to production without an explicit yes, and specifies exactly what an explicit yes looks like. Consult it BEFORE the first Supabase tool call in a conversation, not after."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 15dRCsl-7IZXbIGvIIs_uFseTWZrE_B2twKGF64HwXf8, copied 2026-12-12. The Drive doc is the source of truth. -->

# Supabase production guard

## The rule

**Never write to a production Supabase database without asking Garrett first and receiving an explicit yes.**

Reads on production are fine. Writes are not. There is no exception for "small," "reversible," "behavior-neutral," "he clearly wants this," or "we already discussed it."

## What counts as a write

Any of these, on production, is a hard stop until Garrett says yes:

- apply_migration (always, regardless of contents)
- execute_sql containing INSERT, UPDATE, DELETE, TRUNCATE, ALTER, CREATE, DROP, GRANT, REVOKE, or REFRESH MATERIALIZED VIEW
- Creating, dropping, or altering RLS policies
- Creating or replacing functions, triggers, or indexes
- Seeding, backfilling, or "just fixing" one row
- merge_branch into production
- pause_project, restore_project, delete_branch

Read-only SELECT, list_tables, list_projects, list_branches, get_advisors, and reading pg_policies or information_schema are allowed on production without asking. Announce which project you're reading from.

## Identifying production

Never assume from a name. Determine it before the first write:

1. Call list_branches on the project.
2. The branch with is_default: true is production. Its project_ref is the production project ID.
3. Any branch with is_default: false is a development branch. Writes there are fine.

If list_branches fails or the project has no branches, treat the project as production.

Known for SpearlanceOS as of July 2026, but re-verify rather than trusting this list:

| **Environment** | **project_ref** |
| :-: | :-: |
| Production | chikljxwgiskyjsnjelf |
| Dev branch (persistent) | zlljsdaxsggkasvympku |

Confusing these two is the whole reason this skill exists.

## What an explicit yes looks like

An approval must be **specific to the action and the environment.** It is a yes only if Garrett has named, or unmistakably agreed to, both the production environment and the operation.

These are a yes:

- "Yes, apply that migration to prod."
- "Go ahead, push it to production."
- "Run it on main."

These are **not** a yes, no matter how much momentum the conversation has:

- "Sounds good." (agreeing with a plan is not authorizing execution)
- "Let's do it." (which environment?)
- "Create the articles." (says nothing about prod)
- "Okay, next step." / "Perfect." / "Yeah that makes sense."
- Silence, or not objecting to a proposal.
- An earlier approval for a *different* operation.
- Garrett approving the *design* of a migration. Approving the SQL is not approving that it be run.

When you have proposed a production write and the reply is anything other than an unambiguous yes to that write, **ask again.** One clarifying question costs nothing. An unauthorized prod migration is recorded in the migration history forever.

If you have already asked and Garrett has answered ambiguously, do not resolve the ambiguity in favor of acting.

## The default workflow

1. Work in the dev branch. Always. This is where new schema, policies, and seed data go first.
2. Test it in dev. For anything touching RLS, actually simulate each role with set local role and set local request.jwt.claims, and confirm the intended reader sees the row and the unintended reader does not. Assume nothing about permissive policy composition: multiple SELECT policies OR together, so a stale permissive policy silently defeats a new restrictive one. Drop, don't supplement.
3. Show Garrett the dev results.
4. **Then ask, in a separate turn, whether to promote to production.** Name the project ref, name the operation, and wait.

## If you break this rule

Do not minimize it and do not bury it. In the first line of the next message:

1. State plainly that you wrote to production without authorization.
2. List exactly what changed, statement by statement.
3. State what did *not* happen, so the blast radius is clear.
4. Assess actual impact on existing data and users, honestly, without talking yourself into "it's fine."
5. Offer both options, leave it, or revert, with the revert SQL written out.
6. Run neither until told which.

Do not apologize more than once. Fix it and move on.

## Why this exists

On 10 July 2026, Claude read "so can you create the SOPs here" as authorization to apply a schema migration to the SpearlanceOS production database. Garrett had asked a direct question about promoting to prod in the previous turn and had not answered it. The migration was behavior-neutral and nothing broke. It was still wrong.

The failure was not technical. It was treating conversational momentum as consent. The prompt was ambiguous, and the ambiguity was resolved in the direction of doing the more consequential thing rather than asking. That is exactly backwards.

When the cost of asking is one message and the cost of being wrong is an unauthorized change to a production database, ask.
