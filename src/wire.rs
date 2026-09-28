//! Binary wire format shared with the frontend. All integers are big-endian.
//!
//! ```text
//! str    = len:u16 | utf8
//! record = id:[16] | release_year:i16 | listened:u8 | band:str | title:str | media:str
//!
//! list   = version:u8 | count:u32 | record*
//! sync   = version:u8 | count:u32 | op*
//! op     = 1 record              Add
//!        | 2 id:[16] listened:u8 SetListened
//!        | 3 id:[16]             Delete
//!        | 4 record              Edit
//! ```

use std::fmt;

use uuid::Uuid;

pub const VERSION: u8 = 1;
pub const MAX_STR_LEN: usize = 255;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Record {
    pub id: Uuid,
    pub band_name: String,
    pub cd_title: String,
    pub media: String,
    pub release_year: i16,
    pub has_been_listened_to: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    Add(Record),
    SetListened { id: Uuid, listened: bool },
    Delete(Uuid),
    Edit(Record),
}

#[derive(Debug, PartialEq, Eq)]
pub enum DecodeError {
    UnexpectedEof,
    TrailingBytes,
    BadVersion(u8),
    BadTag(u8),
    BadBool(u8),
    BadUtf8,
    EmptyString,
    StringTooLong(usize),
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnexpectedEof => write!(f, "unexpected end of body"),
            Self::TrailingBytes => write!(f, "trailing bytes after last op"),
            Self::BadVersion(v) => write!(f, "unsupported version {v}"),
            Self::BadTag(t) => write!(f, "unknown op tag {t}"),
            Self::BadBool(b) => write!(f, "invalid bool byte {b}"),
            Self::BadUtf8 => write!(f, "string is not valid UTF-8"),
            Self::EmptyString => write!(f, "string is empty"),
            Self::StringTooLong(n) => write!(f, "string is {n} bytes, max is {MAX_STR_LEN}"),
        }
    }
}

impl std::error::Error for DecodeError {}

pub fn decode_sync(body: &[u8]) -> Result<Vec<Op>, DecodeError> {
    let mut r = Reader(body);
    let version = r.u8()?;
    if version != VERSION {
        return Err(DecodeError::BadVersion(version));
    }
    let count = r.u32()?;
    // Deliberately not `with_capacity(count)`: `count` is untrusted and could
    // request a multi-GB allocation from a tiny body.
    let mut ops = Vec::new();
    for _ in 0..count {
        ops.push(r.op()?);
    }
    if !r.0.is_empty() {
        return Err(DecodeError::TrailingBytes);
    }
    Ok(ops)
}

pub fn encode_list(cds: &[Record]) -> Vec<u8> {
    let mut out = Vec::new();
    out.push(VERSION);
    let count = u32::try_from(cds.len()).expect("more than u32::MAX records");
    out.extend_from_slice(&count.to_be_bytes());
    for cd in cds {
        encode_record(&mut out, cd);
    }
    out
}

fn encode_record(out: &mut Vec<u8>, cd: &Record) {
    out.extend_from_slice(cd.id.as_bytes());
    out.extend_from_slice(&cd.release_year.to_be_bytes());
    out.push(u8::from(cd.has_been_listened_to));
    for s in [&cd.band_name, &cd.cd_title, &cd.media] {
        // The schema's CHECK constraints cap stored strings at 255 bytes.
        let len = u16::try_from(s.len()).expect("string longer than u16::MAX");
        out.extend_from_slice(&len.to_be_bytes());
        out.extend_from_slice(s.as_bytes());
    }
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], DecodeError> {
        let (head, tail) = self
            .0
            .split_at_checked(n)
            .ok_or(DecodeError::UnexpectedEof)?;
        self.0 = tail;
        Ok(head)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], DecodeError> {
        let (head, tail) = self
            .0
            .split_first_chunk::<N>()
            .ok_or(DecodeError::UnexpectedEof)?;
        self.0 = tail;
        Ok(*head)
    }

    fn u8(&mut self) -> Result<u8, DecodeError> {
        Ok(self.array::<1>()?[0])
    }

    fn u16(&mut self) -> Result<u16, DecodeError> {
        Ok(u16::from_be_bytes(self.array()?))
    }

    fn i16(&mut self) -> Result<i16, DecodeError> {
        Ok(i16::from_be_bytes(self.array()?))
    }

    fn u32(&mut self) -> Result<u32, DecodeError> {
        Ok(u32::from_be_bytes(self.array()?))
    }

    fn bool(&mut self) -> Result<bool, DecodeError> {
        match self.u8()? {
            0 => Ok(false),
            1 => Ok(true),
            b => Err(DecodeError::BadBool(b)),
        }
    }

    fn uuid(&mut self) -> Result<Uuid, DecodeError> {
        Ok(Uuid::from_bytes(self.array()?))
    }

    /// Length-prefixed UTF-8, trimmed; must be non-empty and at most `MAX_STR_LEN` bytes.
    fn string(&mut self) -> Result<String, DecodeError> {
        let len = usize::from(self.u16()?);
        let raw = std::str::from_utf8(self.take(len)?).map_err(|_| DecodeError::BadUtf8)?;
        let s = raw.trim();
        if s.is_empty() {
            return Err(DecodeError::EmptyString);
        }
        if s.len() > MAX_STR_LEN {
            return Err(DecodeError::StringTooLong(s.len()));
        }
        Ok(s.to_owned())
    }

    fn record(&mut self) -> Result<Record, DecodeError> {
        Ok(Record {
            id: self.uuid()?,
            release_year: self.i16()?,
            has_been_listened_to: self.bool()?,
            band_name: self.string()?,
            cd_title: self.string()?,
            media: self.string()?,
        })
    }

    fn op(&mut self) -> Result<Op, DecodeError> {
        match self.u8()? {
            1 => Ok(Op::Add(self.record()?)),
            2 => Ok(Op::SetListened {
                id: self.uuid()?,
                listened: self.bool()?,
            }),
            3 => Ok(Op::Delete(self.uuid()?)),
            4 => Ok(Op::Edit(self.record()?)),
            t => Err(DecodeError::BadTag(t)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record() -> Record {
        Record {
            id: Uuid::from_bytes([7; 16]),
            band_name: "Metallica".into(),
            cd_title: "Master of Puppets".into(),
            media: "CD".into(),
            release_year: 1986,
            has_been_listened_to: true,
        }
    }

    fn sync_body(ops: &[&[u8]]) -> Vec<u8> {
        let mut out = vec![VERSION];
        out.extend_from_slice(&u32::try_from(ops.len()).unwrap().to_be_bytes());
        for op in ops {
            out.extend_from_slice(op);
        }
        out
    }

    fn record_bytes(cd: &Record) -> Vec<u8> {
        let mut out = Vec::new();
        encode_record(&mut out, cd);
        out
    }

    #[test]
    fn list_layout() {
        let bytes = encode_list(&[record()]);
        assert_eq!(bytes[0], VERSION);
        assert_eq!(&bytes[1..5], &1u32.to_be_bytes());
        assert_eq!(&bytes[5..21], &[7; 16]);
        assert_eq!(&bytes[21..23], &1986i16.to_be_bytes());
        assert_eq!(bytes[23], 1);
        assert_eq!(&bytes[24..26], &9u16.to_be_bytes());
        assert_eq!(&bytes[26..35], b"Metallica");
    }

    #[test]
    fn all_ops_roundtrip() {
        let id = Uuid::from_bytes([9; 16]);
        let mut add = vec![1];
        add.extend(record_bytes(&record()));
        let mut set = vec![2];
        set.extend_from_slice(id.as_bytes());
        set.push(0);
        let mut del = vec![3];
        del.extend_from_slice(id.as_bytes());
        let mut edit = vec![4];
        edit.extend(record_bytes(&record()));

        let ops = decode_sync(&sync_body(&[&add, &set, &del, &edit])).unwrap();
        assert_eq!(
            ops,
            [
                Op::Add(record()),
                Op::SetListened {
                    id,
                    listened: false
                },
                Op::Delete(id),
                Op::Edit(record()),
            ]
        );
    }

    #[test]
    fn empty_sync() {
        assert_eq!(decode_sync(&sync_body(&[])).unwrap(), []);
    }

    #[test]
    fn strings_are_trimmed() {
        let mut c = record();
        c.band_name = "  Metallica \n".into();
        let mut add = vec![1];
        add.extend(record_bytes(&c));
        let ops = decode_sync(&sync_body(&[&add])).unwrap();
        assert_eq!(ops, [Op::Add(record())]);
    }

    #[test]
    fn rejects_malformed() {
        use DecodeError as E;
        let mut c = record();

        assert_eq!(decode_sync(&[]), Err(E::UnexpectedEof));
        assert_eq!(decode_sync(&[2, 0, 0, 0, 0]), Err(E::BadVersion(2)));
        assert_eq!(decode_sync(&sync_body(&[&[9]])), Err(E::BadTag(9)));
        assert_eq!(
            decode_sync(&sync_body(&[&[3, 1, 2]])),
            Err(E::UnexpectedEof)
        );

        let mut body = sync_body(&[]);
        body.push(0);
        assert_eq!(decode_sync(&body), Err(E::TrailingBytes));

        let mut set = vec![2];
        set.extend_from_slice(&[0; 16]);
        set.push(2);
        assert_eq!(decode_sync(&sync_body(&[&set])), Err(E::BadBool(2)));

        c.media = "   ".into();
        let mut add = vec![1];
        add.extend(record_bytes(&c));
        assert_eq!(decode_sync(&sync_body(&[&add])), Err(E::EmptyString));

        c.media = "x".repeat(256);
        let mut add = vec![1];
        add.extend(record_bytes(&c));
        assert_eq!(decode_sync(&sync_body(&[&add])), Err(E::StringTooLong(256)));

        let mut add = vec![1];
        add.extend(record_bytes(&record()));
        let bad = add.len() - 1;
        add[bad] = 0xFF;
        assert_eq!(decode_sync(&sync_body(&[&add])), Err(E::BadUtf8));
    }

    #[test]
    fn huge_count_does_not_preallocate() {
        let body = [VERSION, 0xFF, 0xFF, 0xFF, 0xFF];
        assert_eq!(decode_sync(&body), Err(DecodeError::UnexpectedEof));
    }
}
