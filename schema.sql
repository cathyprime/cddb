CREATE TABLE IF NOT EXISTS cds (
    id                   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    band_name            TEXT     NOT NULL,
    cd_title             TEXT     NOT NULL,
    media                TEXT     NOT NULL,
    release_year         SMALLINT NOT NULL,
    has_been_listened_to BOOLEAN  NOT NULL DEFAULT false
);
