//! Try Ash's side of the Claude Code link without Windows.
//! `-- settings <exe>` prints the settings Ash writes; `--claude-hook` is the
//! messenger itself (with `ASH_DIR` as Ash's data folder).
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.get(1).is_some_and(|f| f == ash_core::claude::HOOK_FLAG) {
        return ash_core::relay::run(std::path::Path::new(&std::env::var("ASH_DIR").expect("ASH_DIR")));
    }
    let mut s = serde_json::Value::Null;
    ash_core::claude::add_hooks(&mut s, &a[2]).expect("fresh settings");
    println!("{s:#}");
}
