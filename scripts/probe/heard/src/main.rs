#[path = "../../../../src-tauri/src/win/loopback.rs"]
mod loopback;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::*;

/// The same again by hand, with everything Windows says about each packet.
unsafe fn raw(role: ERole) -> windows::core::Result<()> {
    let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let c: IAudioClient = e.GetDefaultAudioEndpoint(eRender, role)?.Activate(CLSCTX_ALL, None)?;
    let p = c.GetMixFormat()?;
    let f: WAVEFORMATEX = std::ptr::read_unaligned(p);
    let (tag, ch, bits, sub) = (f.wFormatTag, f.nChannels, f.wBitsPerSample, std::ptr::read_unaligned(p as *const WAVEFORMATEXTENSIBLE).SubFormat);
    c.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, p, None)?;
    let cap: IAudioCaptureClient = c.GetService()?;
    c.Start()?;
    let (mut n, mut silent, mut nonzero) = (0, 0, 0u64);
    let t = std::time::Instant::now();
    while t.elapsed().as_secs() < 3 {
        std::thread::sleep(std::time::Duration::from_millis(15));
        while cap.GetNextPacketSize()? > 0 {
            let (mut d, mut fr, mut fl) = (std::ptr::null_mut(), 0, 0);
            cap.GetBuffer(&mut d, &mut fr, &mut fl, None, None)?;
            n += 1;
            silent += (fl & 2 != 0) as u32;
            nonzero += std::slice::from_raw_parts(d, fr as usize * f.nBlockAlign as usize).iter().filter(|b| **b != 0).count() as u64;
            cap.ReleaseBuffer(fr)?;
        }
    }
    println!("  by hand (role {}): tag {tag:#x} channels {ch} bits {bits} sub {:#x}; {n} packets, {silent} marked silent, {nonzero} bytes not zero", role.0, sub.data1);
    Ok(())
}

fn main() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let l = loopback::Loopback::open().unwrap();
        let (mut all, mut top) = (Vec::new(), 0f32);
        for _ in 0..200 {
            std::thread::sleep(std::time::Duration::from_millis(15));
            l.read(&mut all).unwrap();
        }
        for s in &all { top = top.max(s.abs()); }
        println!("  Ash's code: {} samples at {} Hz, loudest {top:.3}", all.len(), l.rate);
        println!("  meter {:.3}", loopback::meter());
        match loopback::Loopback::open_apps() {
            Ok(l) => {
                let (mut all, mut top) = (Vec::new(), 0f32);
                for _ in 0..200 {
                    std::thread::sleep(std::time::Duration::from_millis(15));
                    if let Err(e) = l.read(&mut all) { println!("  apps: {e}"); break; }
                }
                for s in &all { top = top.max(s.abs()); }
                println!("  Ash's code, from the apps: {} samples, loudest {top:.3}", all.len());
            }
            Err(e) => println!("  apps: {e}"),
        }
        for role in [eConsole, eMultimedia] { if let Err(e) = raw(role) { println!("  by hand: {e}"); } }
    }
}
