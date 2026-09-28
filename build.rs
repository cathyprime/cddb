use std::{env, fs, path::Path};

use resvg::{
    tiny_skia::{Color, Pixmap, Transform},
    usvg::{Options, Tree},
};

const ICON_SVG: &str = "web/icon.svg";
const FAVICON_SVG: &str = "web/favicon.svg";

fn main() {
    println!("cargo::rerun-if-changed={ICON_SVG}");
    println!("cargo::rerun-if-changed={FAVICON_SVG}");

    if env::var("PROFILE").as_deref() == Ok("release") {
        println!("cargo::rustc-env=SQLX_OFFLINE=true");
    }

    let out_dir = env::var("OUT_DIR").expect("OUT_DIR is set by cargo");
    let out = Path::new(&out_dir);

    let icon = load(ICON_SVG);
    write(out, "icon-192.png", &render(&icon, 192, Some(Color::WHITE)));
    write(out, "icon-512.png", &render(&icon, 512, Some(Color::WHITE)));
    write(
        out,
        "apple-touch-icon.png",
        &render(&icon, 180, Some(Color::WHITE)),
    );

    let favicon = load(FAVICON_SVG);
    write(out, "favicon.ico", &ico(&render(&favicon, 32, None), 32));
}

fn load(path: &str) -> Tree {
    let data = fs::read(path).unwrap_or_else(|e| panic!("read {path}: {e}"));
    Tree::from_data(&data, &Options::default()).unwrap_or_else(|e| panic!("parse {path}: {e}"))
}

fn render(tree: &Tree, size: u32, background: Option<Color>) -> Vec<u8> {
    let mut pixmap = Pixmap::new(size, size).expect("non-zero size");
    if let Some(color) = background {
        pixmap.fill(color);
    }

    #[allow(clippy::cast_precision_loss)]
    let scale = size as f32;
    let svg_size = tree.size();
    let transform = Transform::from_scale(scale / svg_size.width(), scale / svg_size.height());
    resvg::render(tree, transform, &mut pixmap.as_mut());

    pixmap.encode_png().expect("encode PNG")
}

/// Single PNG in an ICO container: ICONDIR + one ICONDIRENTRY + PNG.
fn ico(png: &[u8], size: u8) -> Vec<u8> {
    const HEADER_LEN: u32 = 6 + 16;
    let png_len = u32::try_from(png.len()).expect("PNG fits in u32");

    let mut out = Vec::with_capacity(HEADER_LEN as usize + png.len());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&[size, size, 0, 0]);
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(&png_len.to_le_bytes());
    out.extend_from_slice(&HEADER_LEN.to_le_bytes());
    out.extend_from_slice(png);
    out
}

fn write(dir: &Path, name: &str, bytes: &[u8]) {
    fs::write(dir.join(name), bytes).unwrap_or_else(|e| panic!("write {name}: {e}"));
}
