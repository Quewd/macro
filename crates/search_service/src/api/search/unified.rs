use super::SearchPaginationParams;
use crate::api::{
    context::{SearchAuthorizationService, SearchHandlerState},
    search::{
        crm_company::enrich_crm_companies,
        enrich::enrich_search_response,
        simple::{
            SearchError,
            simple_unified::{UnifiedSearchPage, perform_unified_search},
        },
    },
};
use axum::{
    extract::{self, State},
    response::Json,
};
use model::response::ErrorResponse;
use models_search::unified::{
    UnifiedSearchRequest, UnifiedSearchResponse, UnifiedSearchResponseItem,
};
use opensearch_client::search::unified::{
    SplitUnifiedSearchResponse, SplitUnifiedSearchResponseValues,
};
use quewd_authorization::{QuewdAuthorizationExtractor, UserOrInternal};
use std::cmp::Ordering;

/// Documents with matching images or video moments a search adds to its first page.
const MEDIA_RESULTS_IN_SEARCH: usize = 10;

/// Perform a search through all items
#[utoipa::path(
    post,
    path = "/search",
    operation_id = "unified_search",
    params(
            ("page_size" = i64, Query, description = "The page size. Defaults to 10."),
            ("cursor" = Option<String>, Query, description = "Base64 encoded cursor value.")
    ),
    responses(
            (status = 200, body=UnifiedSearchResponse),
            (status = 400, body=ErrorResponse),
            (status = 401, body=ErrorResponse),
            (status = 429, body=ErrorResponse, description = "The caller's other searches kept every slot of its lane busy for 20 seconds, or the account's user API keys used their shared search allowance (200 at once, then one a second); retry after `Retry-After` seconds."),
            (status = 500, body=ErrorResponse),
    )
)]
pub async fn handler(
    State(ctx): State<SearchHandlerState>,
    authorization: QuewdAuthorizationExtractor<SearchAuthorizationService, UserOrInternal>,
    extract::Query(query_params): extract::Query<SearchPaginationParams>,
    extract::Json(req): extract::Json<UnifiedSearchRequest>,
) -> Result<Json<UnifiedSearchResponse>, SearchError> {
    let user = &authorization.authorization.user;
    let user_context = &user.user_context;

    tracing::info!(
        search_on = ?req.search_on,
        include_crm = req.include_crm,
        "unified_search"
    );

    let document_name_term = match req.search_on {
        models_search::SearchOn::Name | models_search::SearchOn::NameContent => {
            let trimmed = req.query.trim();
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        }
        models_search::SearchOn::Content => None,
    };

    // What a picture shows is searched beside the words only on a first page of
    // plain words that no document filter narrows.
    let media_query = {
        use non_empty::IsEmpty as _;
        (query_params.cursor.is_none()
            && !matches!(req.search_on, models_search::SearchOn::Name)
            && req.filters.is_empty()
            && super::media::enabled()
            && crate::domain::media_search::present::is_plain_words(&req.query))
        .then(|| req.query.trim().to_string())
    };

    // Runs beside the text search, so the encoder's time is not added to it.
    let media_task = media_query.map(|query| {
        let ctx = ctx.clone();
        let user_id = user_context.user_id.clone();
        let caller = super::caller::search_caller(user);
        tokio::spawn(async move {
            super::media::media_items(&ctx, caller, &user_id, &query, MEDIA_RESULTS_IN_SEARCH).await
        })
    });

    let include_crm = req.include_crm;
    let UnifiedSearchPage {
        hits: results,
        next_cursor,
        crm_access,
        query_filters,
    } = perform_unified_search(&ctx, user, include_crm, query_params, req).await?;

    // Split the results by entity type
    let SplitUnifiedSearchResponseValues {
        agent_session,
        channel_message,
        chat,
        document,
        email,
        project,
        call_record,
        crm_company,
        calendar_event,
    } = results.into_iter().split_search_response();

    let (
        enriched_agent_session_results,
        enriched_document_results,
        enriched_chat_results,
        enriched_channel_results,
        enriched_project_results,
        enriched_email_results,
        enriched_call_record_results,
        enriched_crm_results,
        enriched_calendar_event_results,
    ) = tokio::try_join!(
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            agent_session,
            models_opensearch::SearchEntityType::AgentSessions,
            None,
        ),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            document,
            models_opensearch::SearchEntityType::Documents,
            document_name_term.as_deref(),
        ),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            chat,
            models_opensearch::SearchEntityType::Chats,
            None,
        ),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            channel_message,
            models_opensearch::SearchEntityType::Channels,
            None,
        ),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            project,
            models_opensearch::SearchEntityType::Projects,
            None,
        ),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            email,
            models_opensearch::SearchEntityType::Emails,
            None,
        ),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            call_record,
            models_opensearch::SearchEntityType::CallRecords,
            None,
        ),
        enrich_crm_companies(&ctx, crm_access.as_ref(), crm_company),
        enrich_search_response(
            &ctx,
            &user_context.user_id,
            calendar_event,
            models_opensearch::SearchEntityType::CalendarEvents,
            None,
        ),
    )
    .map_err(|e| SearchError::InternalError(anyhow::anyhow!("tokio error: {:?}", e)))?;

    let results = {
        let mut results = vec![];
        results.extend(enriched_agent_session_results);

        results.extend(enriched_document_results);
        results.extend(enriched_chat_results);
        results.extend(enriched_channel_results);
        results.extend(enriched_project_results);
        results.extend(enriched_email_results);
        results.extend(enriched_call_record_results);
        results.extend(enriched_crm_results);
        results.extend(enriched_calendar_event_results);

        sort_unified_search_results(results)
    };

    let results = match media_task {
        Some(task) => {
            // A failed or slow media search only means no media results.
            let media = crate::domain::media_search::guard::ready_within(
                task,
                crate::domain::media_search::guard::GRACE,
            )
            .await;
            let mut results = results;
            crate::domain::media_search::present::merge_media_into_results(&mut results, media);
            results
        }
        None => results,
    };

    Ok(Json(UnifiedSearchResponse {
        results,
        next_cursor,
        query_filters,
    }))
}

/// Sorts the unified results
/// This method is so we can more easily test sorting
fn sort_unified_search_results(
    mut results: Vec<UnifiedSearchResponseItem>,
) -> Vec<UnifiedSearchResponseItem> {
    // Sort the results by their updated_at
    results.sort_by(|a, b| {
        b.updated_at()
            .partial_cmp(&a.updated_at())
            .unwrap_or(Ordering::Equal)
    });

    results
}

#[cfg(test)]
mod test;
