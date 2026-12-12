use super::*;
use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use quewd_user_id::user_id::MacroUserIdStr;

/// The seeded table comes back as the domain's overlays: `sentry` is at its
/// vendor's server, any spelling of that URL finds it, and an app the table
/// does not list is not overlaid.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn reads_the_overlay_table(pool: PgPool) {
    let overlays = PgOverlayCatalog::new(pool, Pipedream::Configured)
        .overlays()
        .await
        .unwrap();

    let sentry = ConnectorId::parse("sentry").unwrap();
    assert!(overlays.is_overlaid(&sentry));
    assert!(!overlays.is_overlaid(&ConnectorId::parse("google_sheets").unwrap()));
    assert!(
        overlays
            .apps_at(&ServerUrl::parse("https://mcp.sentry.dev/mcp/").unwrap())
            .any(|app| *app == sentry)
    );
}

/// Apps whose vendor refuses Quewd's client (registration or metadata
/// document), checked 2026-11-22: they are served by Pipedream, not overlaid.
const REFUSE_MACRO: &[&str] = &[
    "air",
    "alegra",
    "alpha_vantage",
    "appcues",
    "appsflyer",
    "autom",
    "benzinga",
    "browser_use",
    "browserless",
    "callrail",
    "campaignhq",
    "canva",
    "canva_enterprise",
    "capturekit",
    "caspio",
    "checkout_com",
    "circleci",
    "contacts",
    "crowdstrike_falcon",
    "decodo",
    "dreamdata",
    "easyship",
    "engagebay",
    "enrow",
    "figma",
    "float",
    "foxy",
    "frame",
    "gamma",
    "gatherup",
    "gong",
    "instantly",
    "intercom",
    "kiyoh",
    "knocommerce",
    "leadfeeder",
    "linearb",
    "lusha",
    "nexudus",
    "octave",
    "olostep",
    "omnisend",
    "onfleet",
    "outseta",
    "partnerize",
    "piloterr",
    "pipefy",
    "printify",
    "prismic",
    "pumble",
    "qase",
    "radar",
    "relevance_ai",
    "returnless",
    "richpanel",
    "rudderstack",
    "runpod",
    "salesloft",
    "semrush",
    "sendcloud",
    "shipstation",
    "sign_plus",
    "simplero",
    "skyciv",
    "square",
    "survey_monkey",
    "tapfiliate",
    "trackvia",
    "voice",
    "weglot",
    "writesonic",
];

/// An app whose vendor refuses Quewd's client is not overlaid: an overlay row
/// made it unconnectable and hid its Pipedream connections. Figma's server
/// goes with it, so nothing at that URL is an app.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn apps_that_refuse_macro_are_not_overlaid(pool: PgPool) {
    let overlays = PgOverlayCatalog::new(pool, Pipedream::Configured)
        .overlays()
        .await
        .unwrap();

    for slug in REFUSE_MACRO {
        assert!(
            !overlays.is_overlaid(&ConnectorId::parse(slug).unwrap()),
            "{slug} is still overlaid"
        );
    }
    assert!(
        overlays
            .apps_at(&ServerUrl::parse("https://mcp.figma.com/mcp").unwrap())
            .next()
            .is_none()
    );
}

/// With Pipedream, ClickUp is served by Pipedream so its grant backs the
/// ClickUp importer's REST reads; nothing at ClickUp's MCP server is an app.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn clickup_is_handed_back_to_pipedream(pool: PgPool) {
    let overlays = PgOverlayCatalog::new(pool, Pipedream::Configured)
        .overlays()
        .await
        .unwrap();

    assert!(!overlays.is_overlaid(&ConnectorId::parse("clickup").unwrap()));
    assert!(
        overlays
            .apps_at(&ServerUrl::parse("https://mcp.clickup.com/mcp").unwrap())
            .next()
            .is_none()
    );
}

fn app(slug: &str) -> ConnectorId {
    ConnectorId::parse(slug).unwrap()
}

/// Without Pipedream, apps whose vendor accepts Quewd's client connect to
/// the vendor's MCP server directly, including those whose Pipedream grant
/// backs an importer (Linear, Notion, Jira): there is no grant to back it.
/// With Pipedream those stay Pipedream's, as the importers need.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn without_pipedream_importer_apps_connect_directly(pool: PgPool) {
    let without = PgOverlayCatalog::new(pool.clone(), Pipedream::Unset)
        .overlays()
        .await
        .unwrap();
    let with = PgOverlayCatalog::new(pool, Pipedream::Configured)
        .overlays()
        .await
        .unwrap();

    for (slug, server) in [
        ("linear", "https://mcp.linear.app/mcp"),
        ("notion", "https://mcp.notion.com/mcp"),
        ("jira", "https://mcp.atlassian.com/v1/mcp"),
        ("clickup", "https://mcp.clickup.com/mcp"),
    ] {
        assert_eq!(
            without.server_of(&app(slug)),
            Some(&ServerUrl::parse(server).unwrap()),
            "{slug}"
        );
        assert!(!with.is_overlaid(&app(slug)), "{slug} with Pipedream");
    }
    // Apps no importer reads are direct either way.
    for slug in ["stripe", "posthog", "zapier", "confluence"] {
        assert!(without.is_overlaid(&app(slug)), "{slug}");
        assert!(with.is_overlaid(&app(slug)), "{slug} with Pipedream");
    }
    // One Atlassian server is both Jira and Confluence.
    let atlassian = ServerUrl::parse("https://mcp.atlassian.com/v1/mcp").unwrap();
    assert_eq!(
        without.apps_at(&atlassian).cloned().collect::<Vec<_>>(),
        vec![app("confluence"), app("jira")]
    );
}

/// Without Pipedream the catalog is the apps verified to connect directly,
/// by name; seeded rows nobody checked recently are not listed.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn the_direct_directory_lists_named_apps(pool: PgPool) {
    let directory = DirectAppDirectory::new(PgOverlayCatalog::new(pool, Pipedream::Unset));
    let user = MacroUserIdStr::parse_from_str("macro|someone@example.com").unwrap();

    let all = directory.search(&user, None, None, 50).await.unwrap();
    let names: Vec<&str> = all.apps.iter().map(|app| app.name.as_str()).collect();
    assert!(names.contains(&"Linear") && names.contains(&"Notion") && names.contains(&"Zapier"));
    assert!(!all.apps.iter().any(|entry| entry.id == app("adhook")));
    let mut sorted = names.clone();
    sorted.sort_by_key(|name| name.to_lowercase());
    assert_eq!(names, sorted, "listed by name");

    let found = directory
        .search(&user, Some("LIN"), None, 50)
        .await
        .unwrap();
    assert_eq!(
        found
            .apps
            .iter()
            .map(|app| app.id.as_str())
            .collect::<Vec<_>>(),
        vec!["linear"]
    );

    let first = directory.search(&user, None, None, 2).await.unwrap();
    assert_eq!(first.apps.len(), 2);
    let next = directory
        .search(&user, None, first.next_cursor.as_deref(), 2)
        .await
        .unwrap();
    assert_eq!(
        next.apps.first().map(|app| &app.name),
        all.apps.get(2).map(|app| &app.name)
    );

    let linear = directory.retrieve(&user, &app("linear")).await.unwrap();
    assert_eq!(linear.map(|app| app.name), Some("Linear".to_owned()));
    assert!(
        directory
            .retrieve(&user, &app("adhook"))
            .await
            .unwrap()
            .is_none()
    );

    let direct = directory.direct_apps().await.unwrap();
    assert!(direct.contains(&app("linear")) && !direct.contains(&app("adhook")));
}
