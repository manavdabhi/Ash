//! Image helpers: thumbnails as data URLs, dominant colour for glow tinting,
//! and decoding Windows clipboard bitmaps.

use base64::Engine;
pub use image;
use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat, RgbaImage};

pub fn decode(bytes: &[u8]) -> Option<DynamicImage> {
    image::load_from_memory(bytes).ok()
}

/// Decode a `CF_DIB` / `CF_DIBV5` clipboard payload (a BMP without its file header).
pub fn decode_dib(dib: &[u8]) -> Option<DynamicImage> {
    if dib.len() < 40 {
        return None;
    }
    let header_size = u32::from_le_bytes(dib[0..4].try_into().ok()?) as usize;
    let bit_count = u16::from_le_bytes(dib[14..16].try_into().ok()?);
    let compression = u32::from_le_bytes(dib[16..20].try_into().ok()?);
    let clr_used = u32::from_le_bytes(dib[32..36].try_into().ok()?) as usize;
    // BI_BITFIELDS with a plain BITMAPINFOHEADER has 3 colour masks after it.
    let masks = if compression == 3 && header_size == 40 { 12 } else { 0 };
    let palette = if bit_count <= 8 { (if clr_used == 0 { 1 << bit_count } else { clr_used }) * 4 } else { 0 };
    let pixel_offset = 14 + header_size + masks + palette;
    let file_size = 14 + dib.len();
    let mut bmp = Vec::with_capacity(file_size);
    bmp.extend_from_slice(b"BM");
    bmp.extend_from_slice(&(file_size as u32).to_le_bytes());
    bmp.extend_from_slice(&[0, 0, 0, 0]);
    bmp.extend_from_slice(&(pixel_offset as u32).to_le_bytes());
    bmp.extend_from_slice(dib);
    let img = image::load_from_memory_with_format(&bmp, ImageFormat::Bmp).ok()?;
    // 32-bit DIBs often carry an all-zero alpha channel: treat as opaque.
    if bit_count == 32 {
        let mut rgba = img.to_rgba8();
        if rgba.pixels().all(|p| p[3] == 0) {
            rgba.pixels_mut().for_each(|p| p[3] = 255);
        }
        return Some(DynamicImage::ImageRgba8(rgba));
    }
    Some(img)
}

pub fn rgba_image(width: u32, height: u32, rgba: Vec<u8>) -> Option<DynamicImage> {
    RgbaImage::from_raw(width, height, rgba).map(DynamicImage::ImageRgba8)
}

pub fn encode_png(img: &DynamicImage) -> Option<Vec<u8>> {
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png).ok()?;
    Some(out.into_inner())
}

fn has_transparency(img: &DynamicImage) -> bool {
    img.color().has_alpha() && img.to_rgba8().pixels().any(|p| p[3] < 250)
}

/// Downscale to fit `max`×`max` and return a `data:` URL (JPEG when opaque,
/// PNG when the image has transparency).
pub fn thumbnail_data_url(img: &DynamicImage, max: u32) -> Option<String> {
    let (w, h) = img.dimensions();
    let thumb = if w > max || h > max { img.resize(max, max, FilterType::Triangle) } else { img.clone() };
    let mut out = std::io::Cursor::new(Vec::new());
    let mime = if has_transparency(&thumb) {
        thumb.write_to(&mut out, ImageFormat::Png).ok()?;
        "image/png"
    } else {
        let rgb = DynamicImage::ImageRgb8(thumb.to_rgb8());
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82);
        enc.encode_image(&rgb).ok()?;
        "image/jpeg"
    };
    Some(data_url(mime, &out.into_inner()))
}

pub fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// The picture in a data URL.
pub fn from_data_url(url: &str) -> Option<DynamicImage> {
    let (_, b64) = url.strip_prefix("data:image/")?.split_once(";base64,")?;
    decode(&base64::engine::general_purpose::STANDARD.decode(b64).ok()?)
}

/// A vivid representative colour of an image (for tinting the purple glow).
/// Picks the most common saturated hue bucket; falls back to the average.
pub fn dominant_color(img: &DynamicImage) -> Option<String> {
    let small = img.resize_exact(24, 24, FilterType::Triangle).to_rgb8();
    let mut buckets = [(0f32, 0f32, 0f32, 0f32); 24]; // r, g, b, weight per 15° hue
    let (mut ar, mut ag, mut ab, mut n) = (0f32, 0f32, 0f32, 0f32);
    for p in small.pixels() {
        let (r, g, b) = (p[0] as f32 / 255.0, p[1] as f32 / 255.0, p[2] as f32 / 255.0);
        ar += r;
        ag += g;
        ab += b;
        n += 1.0;
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        let sat = if max == 0.0 { 0.0 } else { (max - min) / max };
        if sat < 0.25 || max < 0.18 {
            continue;
        }
        let hue = rgb_hue(r, g, b);
        let idx = ((hue / 15.0) as usize).min(23);
        let w = sat * max;
        let bkt = &mut buckets[idx];
        bkt.0 += r * w;
        bkt.1 += g * w;
        bkt.2 += b * w;
        bkt.3 += w;
    }
    if n == 0.0 {
        return None;
    }
    let best = buckets.iter().max_by(|a, b| a.3.total_cmp(&b.3))?;
    let (r, g, b) = if best.3 > 1.5 {
        (best.0 / best.3, best.1 / best.3, best.2 / best.3)
    } else {
        (ar / n, ag / n, ab / n)
    };
    // Lift very dark colours so the glow stays visible on black glass.
    let max = r.max(g).max(b).max(1e-3);
    let lift = if max < 0.55 { 0.55 / max } else { 1.0 };
    let to = |v: f32| ((v * lift).clamp(0.0, 1.0) * 255.0).round() as u8;
    Some(format!("#{:02x}{:02x}{:02x}", to(r), to(g), to(b)))
}

fn rgb_hue(r: f32, g: f32, b: f32) -> f32 {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let d = max - min;
    if d == 0.0 {
        return 0.0;
    }
    let h = if max == r {
        ((g - b) / d).rem_euclid(6.0)
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    h * 60.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dominant_of_solid_purple_is_purple() {
        let img = DynamicImage::ImageRgb8(image::RgbImage::from_pixel(10, 10, image::Rgb([139, 92, 246])));
        let hex = dominant_color(&img).unwrap();
        assert_eq!(hex, "#8b5cf6");
    }

    #[test]
    fn thumbnail_is_data_url() {
        let img = DynamicImage::ImageRgb8(image::RgbImage::from_pixel(400, 200, image::Rgb([10, 20, 30])));
        let url = thumbnail_data_url(&img, 64).unwrap();
        assert!(url.starts_with("data:image/jpeg;base64,"));
        assert!(from_data_url(&url).is_some());
        assert!(from_data_url("https://x.y/a.png").is_none());
    }

    #[test]
    fn dib_roundtrip() {
        // 2×1, 32-bit BI_RGB, bottom-up, alpha all zero (typical clipboard DIB).
        let mut dib = vec![];
        dib.extend_from_slice(&40u32.to_le_bytes());
        dib.extend_from_slice(&2i32.to_le_bytes());
        dib.extend_from_slice(&1i32.to_le_bytes());
        dib.extend_from_slice(&1u16.to_le_bytes());
        dib.extend_from_slice(&32u16.to_le_bytes());
        dib.extend_from_slice(&0u32.to_le_bytes()); // BI_RGB
        dib.extend_from_slice(&8u32.to_le_bytes());
        dib.extend_from_slice(&[0; 16]);
        dib.extend_from_slice(&[255, 0, 0, 0, 0, 0, 255, 0]); // blue, red (BGRA)
        let img = decode_dib(&dib).unwrap().to_rgba8();
        assert_eq!(img.get_pixel(0, 0).0, [0, 0, 255, 255]);
        assert_eq!(img.get_pixel(1, 0).0, [255, 0, 0, 255]);
    }
}
