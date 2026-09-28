mod api;
mod wire;

use axum::{
    Router,
    http::header,
    routing::{MethodRouter, get, post},
};
use sqlx::PgPool;
use tokio::signal::unix::{SignalKind, signal};

const INDEX_HTML: &[u8] = include_bytes!("../web/index.html");
const STYLE_CSS: &[u8] = include_bytes!("../web/style.css");
const APP_JS: &[u8] = include_bytes!("../web/app.js");
const SW_JS: &[u8] = include_bytes!("../web/sw.js");
const MANIFEST: &[u8] = include_bytes!("../web/manifest.json");

// Rendered from web/icon.svg by build.rs.
const ICON_192: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/icon-192.png"));
const ICON_512: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/icon-512.png"));
const APPLE_TOUCH_ICON: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/apple-touch-icon.png"));
const FAVICON: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/favicon.ico"));

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let database_url = std::env::var("DATABASE_URL")?;
    let port: u16 = std::env::var("SERVER_PORT")?.parse()?;
    let pool = PgPool::connect(&database_url).await?;
    sqlx::raw_sql(include_str!("../schema.sql"))
        .execute(&pool)
        .await?;

    let app = Router::new()
        .route("/", embedded("text/html; charset=utf-8", INDEX_HTML))
        .route("/style.css", embedded("text/css; charset=utf-8", STYLE_CSS))
        .route(
            "/app.js",
            embedded("text/javascript; charset=utf-8", APP_JS),
        )
        .route("/sw.js", embedded("text/javascript; charset=utf-8", SW_JS))
        .route(
            "/manifest.json",
            embedded("application/manifest+json", MANIFEST),
        )
        .route("/icon-192.png", embedded("image/png", ICON_192))
        .route("/icon-512.png", embedded("image/png", ICON_512))
        .route(
            "/apple-touch-icon.png",
            embedded("image/png", APPLE_TOUCH_ICON),
        )
        .route("/favicon.ico", embedded("image/x-icon", FAVICON))
        .route("/api/cds", get(api::list))
        .route("/api/sync", post(api::sync))
        .with_state(pool.clone());

    // Installed before serving so a failure surfaces at startup, not at shutdown.
    let mut sigterm = signal(SignalKind::terminate())?;
    let shutdown = async move {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = sigterm.recv() => {}
        }
        println!("shutting down");
    };

    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    println!("listening on http://{}", listener.local_addr()?);
    // Stops accepting on signal, then waits for in-flight requests to finish.
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown)
        .await?;
    pool.close().await;

    Ok(())
}

fn embedded<S>(content_type: &'static str, body: &'static [u8]) -> MethodRouter<S>
where
    S: Clone + Send + Sync + 'static,
{
    get(move || async move {
        (
            [
                (header::CONTENT_TYPE, content_type),
                (header::CACHE_CONTROL, "no-cache"),
            ],
            body,
        )
    })
}
