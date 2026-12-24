//! QR codes as a compact SVG path (one unit per module).

/// Returns the path and the grid size (without a quiet zone).
pub fn svg_path(data: &str) -> Option<(String, u32)> {
    let code = qrcode::QrCode::with_error_correction_level(data, qrcode::EcLevel::M).ok()?;
    let w = code.width();
    let cells = code.to_colors();
    let mut path = String::new();
    for y in 0..w {
        let mut x = 0;
        while x < w {
            if cells[y * w + x] == qrcode::Color::Dark {
                let start = x;
                while x < w && cells[y * w + x] == qrcode::Color::Dark {
                    x += 1;
                }
                path.push_str(&format!("M{start} {y}h{}v1h-{}z", x - start, x - start));
            } else {
                x += 1;
            }
        }
    }
    Some((path, w as u32))
}

#[cfg(test)]
mod tests {
    #[test]
    fn draws_a_code() {
        let (path, size) = super::svg_path("http://192.168.1.20:50123/abc").unwrap();
        assert!(size >= 21);
        // The top-left finder pattern starts with seven dark modules.
        assert!(path.starts_with("M0 0h7v1h-7z"));
    }
}
