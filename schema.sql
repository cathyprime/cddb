CREATE TABLE IF NOT EXISTS cds (
    id                   UUID     PRIMARY KEY,
    band_name            TEXT     NOT NULL CHECK (octet_length(band_name) BETWEEN 1 AND 255),
    cd_title             TEXT     NOT NULL CHECK (octet_length(cd_title)  BETWEEN 1 AND 255),
    media                TEXT     NOT NULL CHECK (octet_length(media)     BETWEEN 1 AND 255),
    release_year         SMALLINT NOT NULL,
    has_been_listened_to BOOLEAN  NOT NULL DEFAULT false
);

-- Same album on different media is allowed; the same one twice (ignoring case) is not.
CREATE UNIQUE INDEX IF NOT EXISTS cds_unique_album
    ON cds (lower(band_name), lower(cd_title), lower(media));
