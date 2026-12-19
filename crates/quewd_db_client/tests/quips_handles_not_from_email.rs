#![expect(
    clippy::disallowed_methods,
    reason = "the test builds its own schema, so its queries cannot be checked at compile time"
)]

use sqlx::{Pool, Postgres};

/// CI clones every test database from a `template1` that already holds the macrodb
/// schema (`just setup_test_template`). This test builds its own schema, so it
/// starts from an empty `public` schema.
const EMPTY_PUBLIC_SCHEMA: &str = "DROP SCHEMA public CASCADE; CREATE SCHEMA public;";

const MIGRATION: &str =
    include_str!("../migrations/20261219030552_quips_handles_not_from_email.sql");

#[sqlx::test(migrations = false)]
async fn migration_renames_only_handles_made_from_an_email(
    pool: Pool<Postgres>,
) -> anyhow::Result<()> {
    sqlx::raw_sql(EMPTY_PUBLIC_SCHEMA).execute(&pool).await?;
    sqlx::raw_sql(
        r#"
        CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT NOT NULL, macro_user_id UUID);
        CREATE TABLE macro_user_info (macro_user_id UUID NOT NULL, first_name TEXT, last_name TEXT);
        CREATE TABLE quip_profile (
            id UUID PRIMARY KEY,
            user_id TEXT NOT NULL UNIQUE REFERENCES "User" (id),
            handle TEXT NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,20}$')
        );

        INSERT INTO "User" (id, email, macro_user_id) VALUES
            ('u-odd', 'odd@example.com', '00000000-0000-0000-0000-0000000000a1'),
            ('u-long', 'verylongaddress@example.com', '00000000-0000-0000-0000-0000000000a2'),
            ('u-named-mail', 'other@example.org', '00000000-0000-0000-0000-0000000000a3'),
            ('u-real', 'real.person@example.net', '00000000-0000-0000-0000-0000000000a4'),
            ('u-short', 'ana@example.edu', '00000000-0000-0000-0000-0000000000a5'),
            ('u-holder', 'holder@example.com', '00000000-0000-0000-0000-0000000000a6');
        INSERT INTO macro_user_info (macro_user_id, first_name, last_name) VALUES
            ('00000000-0000-0000-0000-0000000000a3', 'name@mail.test', ''),
            ('00000000-0000-0000-0000-0000000000a4', 'Real', 'Person');
        INSERT INTO quip_profile (id, user_id, handle) VALUES
            -- The whole stripped email.
            ('00000000-0000-0000-0000-000000000001', 'u-odd', 'oddexamplecom'),
            -- The clash form: 13 characters, "_" and 6 hex.
            ('00000000-0000-0000-0000-000000000002', 'u-long', 'verylongaddre_0a1b2c'),
            -- A name that is an email.
            ('00000000-0000-0000-0000-000000000003', 'u-named-mail', 'namemailtest'),
            -- Made from a real name: stays.
            ('00000000-0000-0000-0000-000000000004', 'u-real', 'realperson'),
            -- Shorter than the email, chosen or not: stays.
            ('00000000-0000-0000-0000-000000000005', 'u-short', 'ana'),
            -- Holds the handle u-odd would get first: u-odd must pick another.
            ('00000000-0000-0000-0000-000000000006', 'u-holder',
             'member_' || left(md5('u-odd'), 6));
        "#,
    )
    .execute(&pool)
    .await?;

    sqlx::raw_sql(MIGRATION).execute(&pool).await?;

    let handles: Vec<(String, String)> =
        sqlx::query_as("SELECT user_id, handle FROM quip_profile ORDER BY user_id")
            .fetch_all(&pool)
            .await?;
    let handle = |user: &str| {
        handles
            .iter()
            .find(|(u, _)| u == user)
            .map(|(_, h)| h.clone())
            .unwrap()
    };
    let md5: std::collections::HashMap<String, String> =
        sqlx::query_as::<_, (String, String)>("SELECT id, md5(id) FROM \"User\"")
            .fetch_all(&pool)
            .await?
            .into_iter()
            .collect();
    let md5 = |user: &str| md5[user].clone();

    assert_eq!(handle("u-odd"), format!("member_{}", &md5("u-odd")[..7]));
    assert_eq!(handle("u-long"), format!("member_{}", &md5("u-long")[..6]));
    assert_eq!(
        handle("u-named-mail"),
        format!("member_{}", &md5("u-named-mail")[..6])
    );
    assert_eq!(handle("u-real"), "realperson");
    assert_eq!(handle("u-short"), "ana");
    assert_eq!(handle("u-holder"), format!("member_{}", &md5("u-odd")[..6]));
    for (_, h) in &handles {
        for leak in ["odd", "verylong", "mail", "example"] {
            assert!(!h.contains(leak), "{h} still shows {leak}");
        }
    }

    // Running it again changes nothing.
    sqlx::raw_sql(MIGRATION).execute(&pool).await?;
    let again: Vec<(String, String)> =
        sqlx::query_as("SELECT user_id, handle FROM quip_profile ORDER BY user_id")
            .fetch_all(&pool)
            .await?;
    assert_eq!(again, handles);
    Ok(())
}
