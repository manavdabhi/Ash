# A well-known library's answer to the same question.
import numpy as np, pyaudiowpatch as pa
p = pa.PyAudio()
api = p.get_host_api_info_by_type(pa.paWASAPI)
def rec(d, what):
    try:
        ch, rate = d["maxInputChannels"], int(d["defaultSampleRate"])
        s = p.open(format=pa.paFloat32, channels=ch, rate=rate, input=True, input_device_index=d["index"], frames_per_buffer=1024)
        top = max(float(np.abs(np.frombuffer(s.read(1024, exception_on_overflow=False), np.float32)).max()) for _ in range(rate * 2 // 1024))
        s.close(); print(f"  {what} {d['name']}: loudest {top:.3f}", flush=True)
    except Exception as e: print(f"  {what} {d['name']}: {e}", flush=True)
rec(p.get_default_wasapi_loopback(), "library, speakers:")
for i in range(p.get_device_count()):
    d = p.get_device_info_by_index(i)
    if d["hostApi"] == api["index"] and d["maxInputChannels"] and not d.get("isLoopbackDevice"): rec(d, "library, other end:")
