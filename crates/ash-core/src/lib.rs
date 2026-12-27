//! # ash-core
//!
//! Everything in Ash that does not need Windows: the settings model, the
//! SQLite storage layer, the mood rules, activity accounting, clipboard
//! classification, Claude Code sessions and lyrics.
//!
//! Keeping this crate platform-independent means it can be unit-tested on any
//! machine (`cargo test -p ash-core`) and the Windows-specific app crate stays
//! a thin layer of OS glue around it.
//!
//! The IPC payload types derive [`ts_rs::TS`]; running
//! `cargo test -p ash-core export_bindings` regenerates `src/bindings/*.ts`
//! so the React UI is typed against exactly what Rust sends.

pub mod approvals;
pub mod activity;
pub mod ashley;
pub mod bluetooth;
pub mod adblock;
pub mod claude;
pub mod clipboard;
pub mod db;
pub mod files;
pub mod imaging;
pub mod library;
pub mod lyrics;
pub mod mood;
pub mod notifications;
pub mod ollama;
pub mod qr;
pub mod playhead;
pub mod relay;
pub mod queue;
pub mod reminders;
pub mod rest;
pub mod settings;
pub mod sites;
pub mod sound;
pub mod time;
pub mod types;
pub mod wpn;

pub use settings::Settings;
