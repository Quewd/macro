use model::response::{EmptyResponse, ErrorResponse};
use utoipa::OpenApi;

use super::health;
use super::proxy::{self, ProxyParams};

#[derive(OpenApi)]
#[openapi(
    info(
        terms_of_service = "https://quewd.com/terms",
    ),
    paths(
        health::health_handler,
        proxy::proxy_request_handler,
        super::logos::logo_handler,
    ),
    components(
        schemas(
            EmptyResponse,
            ErrorResponse,
            ProxyParams,
        ),
    ),
    tags(
        (name = "quewd image proxy service", description = "Image Proxy Service")
    )
)]
pub struct ApiDoc;
