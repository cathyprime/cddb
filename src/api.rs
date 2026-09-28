use axum::{
    body::Bytes,
    extract::State,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use sqlx::{PgExecutor, PgPool};

use crate::wire::{self, DecodeError, Op, Record};

pub async fn list(State(pool): State<PgPool>) -> Result<Response, ApiError> {
    let cds = fetch_all(&pool).await?;
    Ok(binary(wire::encode_list(&cds)))
}

/// Applies a batch of ops atomically and responds with the resulting full list.
pub async fn sync(State(pool): State<PgPool>, body: Bytes) -> Result<Response, ApiError> {
    let ops = wire::decode_sync(&body)?;

    let mut tx = pool.begin().await?;
    for op in ops {
        apply(&mut tx, op).await?;
    }
    let cds = fetch_all(&mut *tx).await?;
    tx.commit().await?;

    Ok(binary(wire::encode_list(&cds)))
}

/// Ops that don't apply (duplicate add, missing id, edit colliding with another
/// album) are skipped silently rather than failing the batch.
async fn apply(tx: &mut sqlx::PgConnection, op: Op) -> Result<(), sqlx::Error> {
    match op {
        Op::Add(cd) => {
            // No conflict target: covers both the primary key and cds_unique_album.
            sqlx::query!(
                "INSERT INTO cds (id, band_name, cd_title, media, release_year, has_been_listened_to)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT DO NOTHING",
                cd.id,
                cd.band_name,
                cd.cd_title,
                cd.media,
                cd.release_year,
                cd.has_been_listened_to,
            )
            .execute(tx)
            .await?;
        }
        Op::SetListened { id, listened } => {
            sqlx::query!(
                "UPDATE cds SET has_been_listened_to = $2 WHERE id = $1",
                id,
                listened,
            )
            .execute(tx)
            .await?;
        }
        Op::Delete(id) => {
            sqlx::query!("DELETE FROM cds WHERE id = $1", id)
                .execute(tx)
                .await?;
        }
        Op::Edit(cd) => {
            // UPDATE has no ON CONFLICT; a unique violation would abort the whole
            // transaction, so check for a colliding album up front.
            sqlx::query!(
                "UPDATE cds
                 SET band_name = $2, cd_title = $3, media = $4,
                     release_year = $5, has_been_listened_to = $6
                 WHERE id = $1
                   AND NOT EXISTS (
                       SELECT 1 FROM cds other
                       WHERE other.id <> $1
                         AND lower(other.band_name) = lower($2)
                         AND lower(other.cd_title)  = lower($3)
                         AND lower(other.media)     = lower($4)
                   )",
                cd.id,
                cd.band_name,
                cd.cd_title,
                cd.media,
                cd.release_year,
                cd.has_been_listened_to,
            )
            .execute(tx)
            .await?;
        }
    }
    Ok(())
}

async fn fetch_all<'e>(db: impl PgExecutor<'e>) -> Result<Vec<Record>, sqlx::Error> {
    sqlx::query_as!(
        Record,
        "SELECT id, band_name, cd_title, media, release_year, has_been_listened_to
         FROM cds
         ORDER BY lower(band_name), release_year, lower(cd_title), lower(media)"
    )
    .fetch_all(db)
    .await
}

fn binary(body: Vec<u8>) -> Response {
    (
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        body,
    )
        .into_response()
}

pub enum ApiError {
    BadRequest(DecodeError),
    Db(sqlx::Error),
}

impl From<DecodeError> for ApiError {
    fn from(e: DecodeError) -> Self {
        Self::BadRequest(e)
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(e: sqlx::Error) -> Self {
        Self::Db(e)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            Self::BadRequest(e) => (StatusCode::BAD_REQUEST, e.to_string()).into_response(),
            Self::Db(e) => {
                eprintln!("database error: {e}");
                StatusCode::INTERNAL_SERVER_ERROR.into_response()
            }
        }
    }
}
