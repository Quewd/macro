// `run()`'s future type is deep enough to need the library's recursion limit
// wherever it is awaited.
#![recursion_limit = "256"]

use quewd_entrypoint::QuewdEntrypoint;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    QuewdEntrypoint::default().init();
    authentication_service::run().await
}
