//! The `mcp_overlays` table: catalog apps served by the vendor's own MCP
//! server through the native source.

use crate::domain::catalog::Overlays;
use crate::domain::discovery::{AppDirectory, AppTool, CatalogApp, CatalogPage};
use crate::domain::models::{ConnectorId, ServerUrl};
use crate::domain::ports::{DirectApps, OverlayCatalog};
use quewd_user_id::user_id::MacroUserIdStr;
use rootcause::Report;
use sqlx::PgPool;
use std::sync::Arc;
use std::time::{Duration, Instant};

#[cfg(test)]
mod test;

/// How long a read of the table is reused. Rows change only with a
/// migration, and every resolution reads them.
const OVERLAYS_TTL: Duration = Duration::from_secs(5 * 60);

/// Whether this process connects apps through Pipedream. Rows marked
/// `only_without_pipedream` overlay an app whose Pipedream grant backs an
/// importer: with Pipedream that app stays Pipedream's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Pipedream {
    /// Pipedream is configured.
    Configured,
    /// It is not: every overlay applies.
    Unset,
}

/// One read of the table: the overlays, and the apps listed by name.
#[derive(Clone, Default)]
struct Table {
    overlays: Overlays,
    /// Apps verified to connect directly, by name, in name order.
    named: Vec<(ConnectorId, String)>,
}

/// [`OverlayCatalog`] over `mcp_overlays`, cached.
pub(crate) struct PgOverlayCatalog {
    pool: PgPool,
    pipedream: Pipedream,
    cached: tokio::sync::Mutex<Option<(Instant, Table)>>,
}

impl PgOverlayCatalog {
    /// The overlay table in `pool`, as it applies with or without Pipedream.
    pub(crate) fn new(pool: PgPool, pipedream: Pipedream) -> Self {
        Self {
            pool,
            pipedream,
            cached: tokio::sync::Mutex::new(None),
        }
    }

    #[tracing::instrument(skip_all, err)]
    async fn read(&self) -> Result<Table, Report> {
        let every_row = self.pipedream == Pipedream::Unset;
        let rows = sqlx::query!(
            "SELECT app_slug, server_url, display_name FROM mcp_overlays \
             WHERE $1 OR NOT only_without_pipedream ORDER BY app_slug",
            every_row
        )
        .fetch_all(&self.pool)
        .await
        .map_err(Report::new)?;

        // The table's checks admit only valid slugs and https URLs; a row
        // that still fails to parse is skipped, not allowed to hide the rest.
        let mut entries = Vec::with_capacity(rows.len());
        let mut named = Vec::new();
        for row in rows {
            let Some(app) = ConnectorId::parse(&row.app_slug)
                .inspect_err(|error| tracing::warn!(error = ?error, "skipping an overlay"))
                .ok()
            else {
                continue;
            };
            let Some(url) = ServerUrl::parse(&row.server_url)
                .inspect_err(|error| tracing::warn!(error = ?error, "skipping an overlay"))
                .ok()
            else {
                continue;
            };
            if let Some(name) = row.display_name.filter(|name| !name.trim().is_empty()) {
                named.push((app.clone(), name));
            }
            entries.push((app, url));
        }
        named.sort_by(|(a_id, a), (b_id, b)| {
            a.to_lowercase()
                .cmp(&b.to_lowercase())
                .then_with(|| a_id.as_str().cmp(b_id.as_str()))
        });

        Ok(Table {
            overlays: Overlays::new(entries),
            named,
        })
    }

    async fn table(&self) -> Result<Table, Report> {
        // Held across the read so concurrent misses make one query.
        let mut cached = self.cached.lock().await;
        if let Some((read_at, table)) = cached.as_ref()
            && read_at.elapsed() < OVERLAYS_TTL
        {
            return Ok(table.clone());
        }

        let table = self.read().await?;
        *cached = Some((Instant::now(), table.clone()));
        Ok(table)
    }
}

impl OverlayCatalog for PgOverlayCatalog {
    async fn overlays(&self) -> Result<Overlays, Report> {
        Ok(self.table().await?.overlays)
    }
}

/// The catalog when Pipedream is not configured: the overlaid apps verified
/// to connect to their vendor's MCP server, listed by name.
pub(crate) struct DirectAppDirectory {
    table: Arc<PgOverlayCatalog>,
}

impl DirectAppDirectory {
    /// The named apps in `table`.
    pub(crate) fn new(table: impl Into<Arc<PgOverlayCatalog>>) -> Self {
        Self {
            table: table.into(),
        }
    }

    async fn named(&self) -> Result<Vec<(ConnectorId, String)>, Report> {
        Ok(self.table.table().await?.named)
    }
}

/// A direct app as the catalog lists it. No icon: the app shows its own by
/// slug.
fn catalog_app((id, name): (ConnectorId, String)) -> CatalogApp {
    CatalogApp {
        id,
        description: Some(format!("Let Q work in {name} for you.")),
        name,
        icon_url: None,
        categories: vec!["Agent tools".to_owned()],
    }
}

#[async_trait::async_trait]
impl AppDirectory for DirectAppDirectory {
    async fn search(
        &self,
        _user: &MacroUserIdStr<'static>,
        search: Option<&str>,
        cursor: Option<&str>,
        limit: u32,
    ) -> Result<CatalogPage, Report> {
        let search = search.map(str::to_lowercase);
        let matching: Vec<_> = self
            .named()
            .await?
            .into_iter()
            .filter(|(id, name)| {
                search.as_deref().is_none_or(|search| {
                    name.to_lowercase().contains(search) || id.as_str().contains(search)
                })
            })
            .collect();

        // The cursor is the offset of the next app; a cursor that is not one
        // starts over rather than failing the page.
        let start = cursor
            .and_then(|cursor| cursor.parse::<usize>().ok())
            .unwrap_or(0)
            .min(matching.len());
        let end = start.saturating_add(limit as usize).min(matching.len());
        let next_cursor = (end < matching.len()).then(|| end.to_string());

        Ok(CatalogPage {
            apps: matching[start..end]
                .iter()
                .cloned()
                .map(catalog_app)
                .collect(),
            next_cursor,
        })
    }

    async fn retrieve(
        &self,
        _user: &MacroUserIdStr<'static>,
        app: &ConnectorId,
    ) -> Result<Option<CatalogApp>, Report> {
        Ok(self
            .named()
            .await?
            .into_iter()
            .find(|(id, _)| id == app)
            .map(catalog_app))
    }

    /// A vendor's server lists its tools only to a signed-in user.
    async fn tools(
        &self,
        _user: &MacroUserIdStr<'static>,
        _app: &ConnectorId,
    ) -> Result<Vec<AppTool>, Report> {
        Ok(Vec::new())
    }
}

#[async_trait::async_trait]
impl DirectApps for DirectAppDirectory {
    async fn direct_apps(&self) -> Result<Vec<ConnectorId>, Report> {
        Ok(self.named().await?.into_iter().map(|(id, _)| id).collect())
    }
}
