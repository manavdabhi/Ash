//! Ask the local model the way Ash does: `cargo run -p ash-core --example ask -- <model> <question>`.
use std::io::Write;
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let o = ash_core::ollama::Ollama::new(11434);
    println!("models: {:?}", o.models());
    let t = Instant::now();
    let mut first = None;
    let r = o.chat(&ash_core::ollama::full_name(&a[1]), &[], &a[2..].join(" "), |s| {
        first.get_or_insert(t.elapsed());
        print!("{s}");
        std::io::stdout().flush().is_ok()
    });
    println!("\n{r:?}; first word after {:?}, all after {:?}", first.unwrap_or_default(), t.elapsed());
}
