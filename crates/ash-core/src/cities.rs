//! Offline city search over a bundled GeoNames extract (~34,000 cities with
//! population ≥ 15,000; data © GeoNames, CC BY 4.0).
//!
//! The table is embedded in the binary and scanned directly on each query:
//! no index is kept in memory, and a full scan takes about a millisecond.

use crate::types::CityResult;

static CITIES: &str = include_str!("../data/cities.tsv");
static COUNTRIES: &str = include_str!("../data/countries.tsv");

pub fn country_name(code: &str) -> &'static str {
    COUNTRIES
        .lines()
        .find_map(|l| {
            let (cc, name) = l.split_once('\t')?;
            (cc == code).then_some(name)
        })
        .unwrap_or("")
}

/// Lowercase and strip common Latin diacritics from a query.
pub fn fold(s: &str) -> String {
    s.chars()
        .flat_map(|c| c.to_lowercase())
        // Drop combining marks (e.g. the dot left over from lowercasing 'İ').
        .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' | 'ā' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'ē' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'ī' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ō' | 'ø' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'ū' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            'ş' | 'ś' | 'š' => 's',
            'ğ' => 'g',
            'ı' => 'i',
            'ž' | 'ż' | 'ź' => 'z',
            'ł' => 'l',
            c => c,
        })
        .collect()
}

struct Row<'a> {
    name: &'a str,
    fold: &'a str,
    cc: &'a str,
    lat: &'a str,
    lon: &'a str,
    tz: &'a str,
    pop: &'a str,
}

fn parse(line: &str) -> Option<Row<'_>> {
    let mut it = line.split('\t');
    Some(Row {
        name: it.next()?,
        fold: it.next()?,
        cc: it.next()?,
        lat: it.next()?,
        lon: it.next()?,
        tz: it.next()?,
        pop: it.next()?,
    })
}

fn to_result(r: &Row) -> Option<CityResult> {
    Some(CityResult {
        name: r.name.to_string(),
        country: country_name(r.cc).to_string(),
        latitude: r.lat.parse().ok()?,
        longitude: r.lon.parse().ok()?,
        timezone: r.tz.to_string(),
        population: r.pop.parse().unwrap_or(0),
    })
}

/// Search by city name; optionally "city, country". Prefix matches rank above
/// substring matches; within each group, larger cities come first.
pub fn search(query: &str, limit: usize) -> Vec<CityResult> {
    let q = fold(query.trim());
    if q.chars().count() < 2 {
        return vec![];
    }
    let (city_q, country_q) = match q.split_once(',') {
        Some((a, b)) => (a.trim().to_string(), Some(b.trim().to_string())),
        None => (q.clone(), None),
    };
    let mut prefix = vec![];
    let mut contains = vec![];
    for line in CITIES.lines() {
        let Some(row) = parse(line) else { continue };
        let lower_name;
        let key = if row.fold.is_empty() {
            lower_name = row.name.to_lowercase();
            lower_name.as_str()
        } else {
            row.fold
        };
        let is_prefix = key.starts_with(&city_q);
        if !is_prefix && !key.contains(&city_q) {
            continue;
        }
        if let Some(cq) = &country_q {
            if !cq.is_empty() {
                let country = fold(country_name(row.cc));
                if !country.starts_with(cq.as_str()) && !row.cc.eq_ignore_ascii_case(cq) {
                    continue;
                }
            }
        }
        if is_prefix {
            if prefix.len() < limit {
                prefix.extend(to_result(&row));
            }
        } else if contains.len() < limit {
            contains.extend(to_result(&row));
        }
        if prefix.len() >= limit {
            break;
        }
    }
    prefix.extend(contains);
    prefix.truncate(limit);
    prefix
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_surat() {
        let r = search("sura", 5);
        assert_eq!(r[0].name, "Surat");
        assert_eq!(r[0].country, "India");
        assert_eq!(r[0].timezone, "Asia/Kolkata");
    }

    #[test]
    fn country_filter() {
        let r = search("london, canada", 5);
        assert!(!r.is_empty());
        assert!(r.iter().all(|c| c.country == "Canada"));
    }

    #[test]
    fn diacritics_fold() {
        let r = search("sao paulo", 3);
        assert!(r.iter().any(|c| c.name == "São Paulo"));
        let r = search("İstanbul", 3);
        assert!(r.iter().any(|c| c.name == "Istanbul"), "{r:?}");
    }

    #[test]
    fn short_query_is_empty() {
        assert!(search("a", 5).is_empty());
    }

    #[test]
    fn every_row_parses() {
        let mut n = 0;
        for line in CITIES.lines() {
            let r = parse(line).expect("7 columns");
            assert!(to_result(&r).is_some(), "{line}");
            assert!(r.tz.parse::<chrono_tz::Tz>().is_ok(), "unknown tz {}", r.tz);
            n += 1;
        }
        assert!(n > 30_000);
    }
}
